import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness } from "./runtime-harness.mjs";
import { normalSyncFixture } from "./normal-sync-fixture.mjs";

const account = "/api/v1/account/data-request", queue = "/api/v1/admin/data-requests";
const submit = { scope: "google_mail" };
const acting = user => ({ cookie: user.cookie, headers: { "x-expected-user": user.id } });
const post = (h, user, body, path = queue) => h.request(path, { ...acting(user), method: "POST", body });
async function staff(h, name) {
  const user = await h.register(name);
  await h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(user.id).run();
  return user;
}

test("0066 preserves old cells and queue order, never invents a legacy reviewer", async () => {
  const h = await createHarness({}, false, "0065_normal_recent_checkpoint.sql");
  try {
    const a = await h.register("legacy-one"), b = await h.register("legacy-two"), admin = await staff(h, "legacy-staff");
    const ids = [crypto.randomUUID(), crypto.randomUUID()].sort().reverse();
    for (const [i, user] of [a, b].entries())
      await h.db.prepare("INSERT INTO mail_data_requests VALUES (?,?, 'google_mail', ?, ?)")
        .bind(ids[i], user.id, 100 + i, i ? 110 : null).run();
    const snapshot = async () => (await h.db.prepare("SELECT id,user_id,scope,requested_at,reviewed_at FROM mail_data_requests ORDER BY id").all()).results;
    const before = await snapshot();
    await h.migrate("0066_mail_data_decisions.sql");
    assert.deepEqual(await snapshot(), before);
    const first = (await h.request(queue + "?limit=1", acting(admin))).body;
    assert.equal(first.nextCursor, ids[0]);
    assert.equal(first.items[0].state, "pending");
    // The active queue must not lose the remainder if the cursor row is renewed.
    await post(h, a, { id: ids[0], action: "withdraw" }, account);
    await post(h, a, { ...submit, previousId: ids[0] }, account);
    const second = (await h.request(queue + "?cursor=" + first.nextCursor, acting(admin))).body;
    assert.equal(second.items[0].state, "reviewing");
    assert.equal(second.items[0].reviewedBy, null);
    assert.equal(second.items[0].reviewedAt, 110);
    assert.equal((await post(h, admin, { id: ids[1], action: "needs_contact" })).body.request.state, "needs_contact");
    assert.equal((await h.request(account, acting(b))).body.request.state, "needs_contact");
    assert.equal((await post(h, admin, { id: ids[1] })).status, 409);
  } finally { await h.close(); }
});

test("renewal limits apply per owner, retain all evidence and do not bypass the actor check", async () => {
  const h = await createHarness();
  try {
    const user = await h.register("privacy-renew"), other = await h.register("privacy-other");
    const send = body => post(h, user, body, account);
    let response = await send(submit);
    for (let count = 1; count <= 5; count++) {
      const { id } = response.body.request;
      assert.equal((await send({ id, action: "withdraw" })).status, 200);
      response = await send({ ...submit, previousId: id });
      assert.equal(response.status, count < 5 ? 202 : 429);
    }
    const ids = [];
    let cursor = "";
    do {
      const page = (await h.request(account + "?history=1&limit=2&cursor=" + cursor, acting(user))).body;
      ids.push(...page.items.map(row => row.id));
      cursor = page.nextCursor;
    } while (cursor && ids.length <= 5);
    assert.equal(new Set(ids).size, 5);
    assert.equal(ids.length, 5);
    assert.equal((await post(h, other, submit, account)).status, 202);
    await h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(user.id).run();
    const renewed = { ...submit, previousId: (await h.request(account, acting(user))).body.request.id };
    await h.db.prepare("UPDATE mail_data_decisions SET closed_at=closed_at-86401 WHERE id=?").bind(ids[0]).run();
    const next = await send(renewed);
    assert.equal(next.status, 202);
    assert.equal((await post(h, user, { id: next.body.request.id })).status, 409);
  } finally { await h.close(); }
});

test("withdraw and renew use one current request; stale or foreign actions cannot change it", async () => {
  const h = await createHarness();
  try {
    const a = await h.register("withdraw-one"), b = await h.register("withdraw-two"), admin = await staff(h, "withdraw-staff");
    const send = body => post(h, a, body, account);
    const switched = { ...acting(a), cookie: b.cookie };
    assert.equal((await h.request(account, switched)).status, 409);
    assert.equal((await h.request(account, { ...switched, method: "POST", body: submit })).status, 409);
    const [one, two] = await Promise.all([send(submit), send(submit)]);
    assert.equal(one.status, 202);
    assert.deepEqual(one.body.request, two.body.request);
    const id = one.body.request.id, withdraw = { id, action: "withdraw" };
    assert.equal((await post(h, b, withdraw, account)).status, 409);
    assert.equal((await send({ ...withdraw, text: "not allowed" })).status, 400);
    const race = await Promise.all([send(withdraw), send(withdraw)]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    assert.equal((await send(submit)).body.request.state, "withdrawn");
    assert.equal((await post(h, admin, { id })).status, 409);
    const renew = { ...submit, previousId: id };
    const renewed = await Promise.all([send(renew), send(renew)]);
    const next = renewed[0].body.request;
    assert.equal(next.state, "pending");
    assert.notEqual(next.id, id);
    assert.deepEqual(renewed[1].body.request, next);
    assert.equal((await send(withdraw)).status, 409);
    assert.equal((await send(submit)).status, 409);
    assert.deepEqual((await h.request(account + "?history=1", acting(b))).body.items, []);
    assert.deepEqual((await h.request(account + "?history=1", acting(a))).body.items.map(x => x.id), [id]);
    const clash = await Promise.all([send({ ...withdraw, id: next.id }), post(h, admin, { id: next.id })]);
    assert.deepEqual(clash.map(r => r.status).sort(), [200, 409]);
    assert.equal((await h.request(account, acting(a))).body.request.state, clash[0].status === 200 ? "withdrawn" : "reviewing");
  } finally { await h.close(); }
});

test("independent decision audit survives renewals; no mail, credential or object is deleted", async () => {
  const t = await normalSyncFixture();
  const { h, alice } = t;
  try {
    assert.equal((await t.sync()).status, 200);
    const bucket = await h.bucket("INBOX");
    const snapshot = async () => Promise.all([
      ...["normal_accounts", "normal_inbox_messages"].map(async table => (await h.db.prepare("SELECT * FROM " + table).all()).results),
      bucket.list().then(list => list.objects.map(x => [x.key, x.etag])),
    ]);
    const before = await snapshot();
    assert.ok(before.every(rows => rows.length > 0));
    const a = await staff(h, "privacy-executor"), b = await staff(h, "privacy-verifier");
    const send = body => post(h, alice, body, account);
    let { id } = (await send(submit)).body.request;
    for (const [result, decision, state] of [["processed", "verify", "verified"], ["no_copy", "dispute", "disputed"]]) {
      const record = { id, action: result }, verify = { id, action: decision, result };
      assert.equal((await post(h, a, record)).status, 409);
      assert.equal((await post(h, a, { id })).body.request.reviewedBy, a.id);
      assert.equal((await send({ id, action: "withdraw" })).status, 409);
      assert.equal((await post(h, a, { ...record, note: "secret" })).status, 400);
      const attempts = await Promise.all([post(h, a, record), post(h, a, record)]);
      assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
      assert.equal((await post(h, a, verify)).status, 409);
      assert.equal((await post(h, b, { ...verify, result: result === "processed" ? "no_copy" : "processed" })).status, 409);
      assert.equal((await send({ ...submit, previousId: id })).status, 409);
      const current = await h.request(account, acting(alice));
      assert.equal(current.body.request.state, "verifying");
      assert.ok(!current.text.includes(a.id) && !current.text.includes(result));
      const closed = (await post(h, b, verify)).body.request;
      assert.equal(closed.state, state);
      assert.equal(closed.recordedBy, a.id);
      assert.equal(closed.checkedBy, b.id);
      assert.equal((await post(h, b, verify)).status, 409);
      assert.deepEqual((await h.request(queue, acting(b))).body.items, []);
      const prior = id;
      id = (await send({ ...submit, previousId: id })).body.request.id;
      assert.notEqual(id, prior);
      assert.equal((await post(h, b, { id: prior })).status, 409);
    }
    const history = await h.request(account + "?history=1", acting(alice));
    assert.deepEqual(history.body.items.map(x => x.state).sort(), ["disputed", "verified"]);
    assert.ok(!history.text.includes(a.id) && !history.text.includes(b.id) && !history.text.includes("no_copy"));
    const audit = (await h.request(queue + "?history=1", acting(b))).body.items;
    assert.equal(audit.length, 2);
    assert.ok(audit.every(row => row.checkedBy === b.id && row.recordedBy === a.id && row.closedAt && row.reviewedAt));
    await h.db.prepare("DELETE FROM platform_admins WHERE user_id=?").bind(b.id).run();
    assert.equal((await post(h, b, { id })).status, 403);
    await h.db.prepare("UPDATE sessions SET revoked_at=unixepoch() WHERE user_id=?").bind(a.id).run();
    assert.equal((await post(h, a, { id })).status, 401);
    assert.deepEqual(await snapshot(), before);
  } finally { await t.close(); }
});
