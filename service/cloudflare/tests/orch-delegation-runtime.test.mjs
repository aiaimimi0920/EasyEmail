import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { naccountFixture } from "./naccount-auth-fixture.mjs";
import { seedMailbox } from "./runtime-harness.mjs";

let f;

before(async () => {
  f = await naccountFixture();
});

beforeEach(async () => {
  f.setMode("normal");
  await f.h.resetLimits();
});

after(async () => {
  if (f) await f.close();
});

test("Orchestrator delegation JWT accesses only the matching NAccount subject mailboxes and messages", async () => {
  const userA = await f.seedBound("orch-owner-a", "na_owner_a");
  const userB = await f.seedBound("orch-owner-b", "na_owner_b");
  const boxA = await seedMailbox(f.h, userA, "owner-a@aiaimimi.com");
  const boxB = await seedMailbox(f.h, userB, "owner-b@aiaimimi.com");
  const msgA = crypto.randomUUID();
  await f.h.db.prepare(
    `INSERT INTO messages(id, user_id, mailbox_id, remote_id, fingerprint, sender, recipient, subject, text_body, html_body, attachments, received_at, observed_at)
     VALUES (?, ?, ?, 'r1', 'fp1', 'alice@example.test', 'owner-a@aiaimimi.com', 'Orch 测试邮件', '正文验证通过', '', '[]', unixepoch(), unixepoch())`,
  ).bind(msgA, userA, boxA).run();

  const tokenA = f.issueDelegationToken({ sub: "orch-owner-a" });
  const tokenUnbound = f.issueDelegationToken({ sub: "orch-never-opened" });

  // Unprovisioned NAccount subject gets clean connected=false on status, 404 on messages.
  const unboundStatus = await f.h.request("/api/v1/orch/status", { token: tokenUnbound, origin: null });
  assert.equal(unboundStatus.status, 200);
  assert.deepEqual(unboundStatus.body, { connected: false, sub: "orch-never-opened", mailboxes: [] });
  assert.equal((await f.h.request("/api/v1/orch/messages", { token: tokenUnbound, origin: null })).status, 404);

  // Subject A lists only Subject A's mailbox, never Subject B's.
  const statusA = await f.h.request("/api/v1/orch/mailboxes", { token: tokenA, origin: null });
  assert.equal(statusA.status, 200, statusA.text);
  assert.equal(statusA.body.connected, true);
  assert.deepEqual(statusA.body.mailboxes.map((m) => m.id), [boxA]);
  assert.equal(statusA.body.mailboxes.some((m) => m.id === boxB), false);

  // Subject A searches & reads full message detail via /api/v1/orch/messages.
  const listRes = await f.h.request("/api/v1/orch/messages?q=Orch", { token: tokenA, origin: null });
  assert.equal(listRes.status, 200, listRes.text);
  assert.equal(listRes.body.items.length, 1);
  assert.equal(listRes.body.items[0].id, msgA);

  const detailRes = await f.h.request(`/api/v1/orch/messages/temporary/${boxA}/${msgA}`, { token: tokenA, origin: null });
  assert.equal(detailRes.status, 200, detailRes.text);
  assert.equal(detailRes.body.message.subject, "Orch 测试邮件");
  assert.equal(detailRes.body.message.textBody, "正文验证通过");

  // Cross-tenant read of Subject B's mailbox fails with 404.
  assert.equal((await f.h.request(`/api/v1/orch/messages/temporary/${boxB}/${msgA}`, { token: tokenA, origin: null })).status, 404);
});

test("Orchestrator delegation enforces typ, aud, iss, signature, expiry, and scope boundaries", async () => {
  await f.seedBound("orch-guard-user", "na_guard_user");
  for (const bad of [
    f.issueDelegationToken({ sub: "orch-guard-user", typ: "JWT" }),
    f.issueDelegationToken({ sub: "orch-guard-user", tokenType: "user" }),
    f.issueDelegationToken({ sub: "orch-guard-user", aud: "https://other.aiaimimi.com" }),
    f.issueDelegationToken({ sub: "orch-guard-user", iss: "https://evil.example.test" }),
    f.issueDelegationToken({ sub: "orch-guard-user", expOffset: -60 }),
    f.issueDelegationToken({ sub: "orch-guard-user", wrongSig: true }),
  ]) {
    const res = await f.h.request("/api/v1/orch/status", { token: bad, origin: null });
    assert.equal(res.status, 401);
  }

  // Narrow scope without messages:send cannot invoke /api/v1/orch/send.
  const readOnly = f.issueDelegationToken({
    sub: "orch-guard-user",
    scope: "mailboxes:read mail-accounts:read messages:read",
  });
  await seedMailbox(f.h, (await f.h.db.prepare("SELECT user_id FROM naccount_owner_bindings WHERE subject='orch-guard-user'").first()).user_id, "guard@aiaimimi.com");
  const deniedSend = await f.h.request("/api/v1/orch/send", {
    method: "POST",
    token: readOnly,
    origin: null,
    body: { to: ["dest@example.test"], subject: "Hello", text: "Denied without send scope" },
  });
  assert.equal(deniedSend.status, 403);
});
