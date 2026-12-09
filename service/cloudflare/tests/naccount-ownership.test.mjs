import assert from "node:assert/strict";
import { test } from "node:test";
import { CLIENT_ID, ISSUER, naccountFixture } from "./naccount-auth-fixture.mjs";
import { newKey, PASSWORD, seedMailbox } from "./runtime-harness.mjs";

test("only a consenting session can bind its own mailbox; existing password, session and key survive", async () => {
  const f = await naccountFixture();
  const config = { enabled: true, issuer: ISSUER, clientId: CLIENT_ID };
  const localMode = () => f.h.restart({ NACCOUNT_CONFIG: JSON.stringify({ enabled: false }) });
  try {
    await localMode();
    const owner = await f.h.register("legacy-owner");
    const other = await f.h.register("other-owner");
    const box = await seedMailbox(f.h, owner.id, "legacy-owner@example.invalid");
    const key = await newKey(f.h, owner.cookie);
    const original = await f.h.db.prepare("SELECT * FROM users WHERE id=?").bind(owner.id).first();
    await f.h.restart({ NACCOUNT_CONFIG: JSON.stringify(config) });
    const identity = { sub: "synthetic-owner-sub", preferredUsername: "legacy-owner", roles: [] };
    const attempt = (profile, extra = {}, opts = {}) => f.complete({ ...f.issueCode(profile), ...extra }, opts);
    for (const profile of [identity, { sub: "unknown-profile", email: "unused@example.invalid", roles: [] }]) {
      const denied = await attempt(profile, {}, { cookie: owner.cookie });
      assert.equal(denied.status, 403);
      assert.equal(denied.body.error.code, "naccount_binding_required");
      assert.equal(denied.cookie, undefined);
    }
    const link = { bindToUserId: owner.id, consent: true };
    for (const [payload, options] of [[link, {}], [link, { token: key.token }],
      [link, { cookie: other.cookie }], [{ ...link, consent: false }, { cookie: owner.cookie }]]) {
      assert.ok([400, 401, 403].includes((await attempt(identity, payload, options)).status));
    }
    const login = () => f.h.request("/api/v1/auth/login", { method: "POST", body: { username: owner.username, password: PASSWORD } });
    assert.equal((await login()).status, 200);
    const outcomes = await Promise.all([identity, { ...identity, sub: "different-owner-sub" }].map(
      (profile) => attempt(profile, link, { cookie: owner.cookie })));
    assert.deepEqual(outcomes.map(r => r.status).sort(), [200, 403]);
    const winner = outcomes[0].status === 200 ? identity : { ...identity, sub: "different-owner-sub" };
    assert.equal((await attempt(winner, { ...link, bindToUserId: other.id }, { cookie: other.cookie })).status, 403);
    const signedIn = await attempt(winner);
    assert.equal(signedIn.body.user.id, owner.id);
    assert.equal((await login()).status, 401, "bound accounts cannot use the migration login");
    assert.equal((await f.h.request("/api/v1/me", { cookie: owner.cookie })).body.user.id, owner.id);
    assert.deepEqual((await f.h.request("/api/v1/mailboxes", { token: key.token, origin: null })).body.items.map(b => b.id), [box]);
    assert.deepEqual(await f.h.db.prepare("SELECT * FROM users WHERE id=?").bind(owner.id).first(), original);
    await localMode();
    assert.equal((await login()).body.user.id, owner.id);
  } finally { await f.close(); }
});
