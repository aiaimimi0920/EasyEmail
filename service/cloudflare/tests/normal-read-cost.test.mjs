import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { normalConversationFixture } from "./normal-conversations-fixture.mjs";

// Count D1 round trips and returned rows, not SQL spellings or fixture setup.
async function readProbe(t) {
  const { db, directory } = t.h, outfile = path.join(directory, "normal-read.mjs");
  await build({ stdin: { contents: `
    export { normalSearchContexts, assertNormalSearchCurrent } from "./normal-search-index";
    export { normalInboxContext } from "./normal-inbox-access";
    export { listNormalMessages, getNormalMessage } from "./normal-message-queries";
    export { unifiedConversations } from "./unified-conversations";`,
    resolveDir: fileURLToPath(new URL("../src/", import.meta.url)) }, outfile, bundle: true, format: "esm", platform: "node" });
  const api = await import(pathToFileURL(outfile).href);
  const credentialId = await db.prepare("SELECT token_hash FROM sessions WHERE user_id=?").bind(t.alice.id).first("token_hash");
  const identity = { userId: t.alice.id, credentialId, kind: "session" };
  const reads = [];
  function measured(statement) {
    return {
      bind: (...args) => measured(statement.bind(...args)),
      async first(...args) {
        const row = await statement.first(...args);
        reads.push(row === null ? 0 : 1);
        return row;
      },
      async all() {
        const result = await statement.all();
        reads.push(result.results.length);
        return result;
      },
    };
  }
  const env = { DB: { prepare: sql => measured(db.prepare(sql)) }, INBOX: await t.h.bucket("INBOX") };
  return { api, env, identity, take: () => reads.splice(0) };
}

test("account selection and folder schema discovery share a D1 call, including across migration", async () => {
  const t = await normalConversationFixture({ through: "0054_normal_server_folders.sql" });
  try {
    await t.receiveAll();
    const other = await t.save({ emailAddress: "other@example.test", username: "other" }, 0, t.alice.cookie, crypto.randomUUID());
    assert.equal(other.status, 201);
    const { api, env, identity, take } = await readProbe(t);
    const legacy = await api.normalSearchContexts(env, identity, t.id);
    assert.deepEqual(legacy.map(row => row.id), [t.id]);
    assert.equal(legacy[0].folderSchema, undefined);
    const cost = { legacy: take() };

    await t.h.migrate();
    const current = await api.normalSearchContexts(env, identity, t.id);
    assert.deepEqual(current, [{ ...legacy[0], folderSchema: true }]);
    cost.selected = take();
    assert.deepEqual(await api.normalSearchContexts(env, identity), current);
    cost.all = take();
    assert.deepEqual(await api.normalSearchContexts(env, identity, t.id, "inbox"), current);
    cost.inbox = take();
    const page = await api.unifiedConversations(new Request(`https://example.test/api/v1/conversations?sources=normal&accountId=${t.id}&folder=all`), env, identity);
    assert.equal(page.items.length, 2);
    cost.conversations = take().length;

    const stranger = { ...identity, userId: crypto.randomUUID() };
    await assert.rejects(api.normalSearchContexts(env, stranger, t.id), { status: 404 });
    assert.deepEqual(await api.normalSearchContexts(env, stranger), []);
    await assert.rejects(api.assertNormalSearchCurrent(env, stranger, current, t.id), { status: 401 });
    await assert.rejects(api.assertNormalSearchCurrent(env, identity, legacy, t.id), { status: 409 });
    assert.deepEqual(cost, { legacy: [1], selected: [1, 0], all: [2, 0], inbox: [1], conversations: 8 });
  } finally { await t.close(); }
});

test("ordinary inbox list and detail each read one account snapshot before and after content", async () => {
  const t = await normalConversationFixture();
  try {
    const { api, env, identity, take } = await readProbe(t);
    const list = () => api.listNormalMessages(new Request(`https://example.test${t.base}/messages`), env, identity, t.id);
    assert.deepEqual(await list(), { items: [], nextCursor: null, epochId: null, accountRevision: 1, sourceReady: false });
    const cost = { empty: take().length };
    await t.receiveAll();
    const page = await list();
    assert.deepEqual(page.items.map(message => message.uid), [3, 2, 1]);
    cost.list = take().length;
    const detail = () => api.getNormalMessage(env, identity, t.id, page.items[0].id);
    assert.equal((await detail()).message.textBody.trim(), "Content Other");
    cost.detail = take().length;

    const { db } = t.h, bucket = env.INBOX;
    env.INBOX = { async get(key) {
      const value = await bucket.get(key);
      await db.prepare("UPDATE normal_inbox_state SET cache_generation=cache_generation+1 WHERE account_id=?").bind(t.id).run();
      return value;
    } };
    await assert.rejects(detail(), { status: 409, code: "normal_account_changed" });
    const generation = (await t.state()).cache_generation;
    assert.ok(generation > 0);
    assert.equal((await t.save({ username: "changed" }, 1)).status, 200);
    const { account, ...state } = await api.normalInboxContext(env, identity, t.id);
    const stored = await db.prepare("SELECT * FROM normal_accounts WHERE id=?").bind(t.id).first();
    assert.deepEqual(Object.keys(account).sort(), Object.keys(stored).sort());
    assert.deepEqual(state, { epochId: null, afterUid: 0, cacheGeneration: generation });
    await assert.rejects(api.normalInboxContext(env, { ...identity, userId: crypto.randomUUID() }, t.id), { status: 404 });
    assert.deepEqual(cost, { empty: 2, list: 3, detail: 3 });
  } finally { await t.close(); }
});
