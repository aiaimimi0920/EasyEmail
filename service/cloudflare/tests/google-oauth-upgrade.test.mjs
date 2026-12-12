import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { googleFixture, googleImap, EMAIL } from "./google-oauth-fixture.mjs";
import { seedLegacyNormalAccount } from "./normal-legacy-fixture.mjs";
import { newKey } from "./runtime-harness.mjs";

const legacy = { ...googleImap, authentication: "password", id: "gmail" };
const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const client = { expectedRevision: 0, clientId: "google-mail-test.apps.googleusercontent.com", clientSecret: "GOCSPX-test-client-123456789" };
const settings = "/api/v1/admin/google-mail";
const grantAdmin = f => f.h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(f.alice.id).run();
const save = (f, body = client, extra = {}) => f.h.request(settings, { cookie: f.alice.cookie, method: "PUT", body, ...extra });
const getState = async f => {
  const started = await f.start(); assert.equal(started.status, 200, started.text);
  return new URL(started.body.authorizationUrl).searchParams.get("state");
};

test("Google client is admin/session-only, encrypted, revision guarded, origin bound and never echoed", async () => {
  const f = await googleFixture(false, true, { adminClient: true });
  try {
    const read = () => f.h.request(settings, { cookie: f.alice.cookie });
    const servers = async () => (await f.h.request("/api/v1/normal-accounts/endpoints", { cookie: f.alice.cookie })).body.items;
    assert.deepEqual(await servers(), []);
    assert.equal((await read()).status, 403); assert.equal((await save(f)).status, 403);
    await grantAdmin(f);
    assert.equal((await read()).body.configured, false);
    const key = await newKey(f.h, f.alice.cookie, { scopes: ["mail-accounts:write"] });
    assert.equal((await save(f, client, { token: key.token, cookie: undefined })).status, 403);
    assert.equal((await save(f, client, { origin: "https://evil.invalid" })).status, 403);
    for (const change of [{ scope: "drive" }, { clientId: "localhost" }, { clientSecret: "not a secret" }])
      assert.equal((await save(f, { ...client, ...change })).status, 400);
    const first = await save(f); assert.equal(first.status, 200, first.text);
    assert.equal((await save(f)).status, 409);
    await f.h.restart();
    const after = await read(); assert.equal(after.body.configured, true); assert.equal(after.body.revision, 1);
    assert.deepEqual(await servers(), [googleImap]);
    const stored = await f.h.db.prepare("SELECT * FROM google_mail_client").all();
    const audit = await f.h.db.prepare("SELECT * FROM admin_audit").all(); assert.equal(audit.results.length, 1);
    for (const value of [client.clientId, client.clientSecret])
      assert.equal(JSON.stringify([first.body, after.body, stored, audit]).includes(value), false);
    assert.equal((await f.put()).status, 201);
    const state = await getState(f);
    assert.equal((await save(f, { ...client, expectedRevision: 1, clientSecret: client.clientSecret + "-new" })).status, 200);
    assert.equal((await f.complete(state)).status, 409); assert.equal(f.calls.length, 0);
    assert.equal((await f.complete(await getState(f))).status, 200);
    assert.equal(f.calls[0].body.client_secret, client.clientSecret + "-new");
    const test = await f.h.request(f.path + "/test", { method: "POST", cookie: f.alice.cookie, body: { expectedRevision: 2 } });
    assert.equal(test.status, 200, test.text);
    assert.equal((await save(f, { ...client, expectedRevision: 2 })).status, 200);
    const status = await f.h.request(f.path + "/oauth/google/status", { cookie: f.alice.cookie });
    assert.equal(status.body.state, "reauthorize");
    const blocked = await f.h.request(f.path + "/test", { method: "POST", cookie: f.alice.cookie, body: { expectedRevision: 2 } });
    assert.equal(blocked.body.error.code, "google_oauth_reauthorization_required");
    assert.equal(f.opens.length, 1);
  } finally { await f.close(); }
});

test("Gmail password only for explicit same-address setup or abandoned first consent, never a downgrade", async () => {
  const f = await googleFixture(false, false, { imap: [legacy, googleImap] });
  try {
    const password = { ...f.input, endpointId: legacy.id, password: "abcdefghijklmnop", enabled: true, gmailAppPassword: true };
    assert.equal((await f.put({ ...password, username: "other@example.test" })).status, 409);
    assert.equal((await f.put({ ...password, gmailAppPassword: undefined })).status, 409);
    assert.equal((await f.put({ ...password, password: "not-an-app-password" })).status, 400);
    assert.equal((await f.put()).status, 201);
    const state = await getState(f);
    assert.equal((await f.put({ ...password, expectedRevision: 1 })).status, 200);
    assert.ok((await f.complete(state)).status >= 400);
    assert.equal(await f.h.db.prepare("SELECT authentication FROM normal_accounts").first("authentication"), "password");
  } finally { await f.close(); }
});

test("only verified Gmail authorization replaces a live password, preserving account, cache and UID progress", async () => {
  const f = await googleFixture(false, true, { imap: [legacy, googleImap] });
  try {
    const db = f.h.db, password = { ...f.input, endpointId: legacy.id, password: "legacy-password", enabled: true };
    const current = () => db.prepare("SELECT * FROM normal_accounts WHERE id=?").bind(f.id).first();
    assert.equal((await f.put(password)).body.error.code, "gmail_oauth_required");
    const cipher = await seedLegacyNormalAccount(f.h, f.alice.id, f.id, password);
    const endpoint = hash(["imap-tls-v1", legacy.hostname, 993]);
    await db.prepare("UPDATE normal_accounts SET endpoint_hash=? WHERE id=?").bind(endpoint, f.id).run();
    const epoch = crypto.randomUUID(), source = hash(["normal-inbox-v1", endpoint, EMAIL, EMAIL, "INBOX"]);
    await db.prepare("INSERT INTO normal_inbox_state(account_id,source_hash,epoch_id,uid_validity,after_uid,version) VALUES (?,?,?,'1',19,2)")
      .bind(f.id, source, epoch).run();
    assert.equal((await f.put({ ...f.input, expectedRevision: 1 })).body.error.code, "gmail_oauth_required");
    for (const mode of ["denied", "wrong-email", "extra-scope"]) {
      f.mode(mode); const state = await getState(f);
      const failed = mode === "denied" ? await f.complete(state, undefined, { body: { state, denied: true } }) : await f.complete(state);
      assert.ok(failed.status >= 400, failed.text);
      const row = await current(); assert.equal(row.credential_cipher, cipher); assert.equal(row.enabled, 1);
      assert.equal(row.revision, 1); assert.equal(row.authentication, "password");
    }
    f.mode("normal"); const state = await getState(f), result = await f.complete(state);
    assert.equal(result.status, 200, result.text); assert.equal(result.body.account.id, f.id);
    const row = await current(); assert.equal(row.endpoint_id, googleImap.id); assert.equal(row.authentication, "google-oauth2");
    assert.notEqual(row.credential_cipher, cipher); assert.equal(row.revision, 2); assert.equal(row.enabled, 1);
    assert.equal((await f.complete(state)).body.replayed, true);
    assert.equal((await f.put({ ...password, expectedRevision: 2, password: "abcdefghijklmnop", gmailAppPassword: true })).status, 409);
    const cache = await f.h.request(f.path + "/messages", { cookie: f.alice.cookie });
    assert.equal(cache.body.epochId, epoch, cache.text);
    assert.equal(await db.prepare("SELECT after_uid FROM normal_inbox_state").first("after_uid"), 19);
    assert.equal(f.opens.length, 0);
    assert.equal((await f.h.request(f.path + "/test", { method: "POST", cookie: f.alice.cookie, body: { expectedRevision: 2 } })).status, 200);
    assert.equal(f.opens.length, 1);
  } finally { await f.close(); }
});
