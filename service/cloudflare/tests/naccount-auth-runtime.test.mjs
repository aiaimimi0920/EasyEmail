import assert from "node:assert/strict";
import { createHash, scryptSync } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { createHarness, INVITE, newKey, PASSWORD, seedMailbox } from "./runtime-harness.mjs";
import { CLIENT_ID, naccountFixture } from "./naccount-auth-fixture.mjs";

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

async function insertLocalUser(db, username, password = PASSWORD) {
  const id = crypto.randomUUID();
  const salt = "0123456789abcdef0123456789abcdef";
  const derived = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 5, maxmem: 33554432 }).toString("hex");
  const hash = `scrypt$16384$8$5$${salt}$${derived}`;
  await db.prepare("INSERT INTO users(id, username, password_hash, status, created_at) VALUES (?, ?, ?, 'active', unixepoch())")
    .bind(id, username, hash).run();
  return id;
}

test("auth config reports built-in NAccount settings on mail.aiaimimi.com and local mode on unconfigured origins", async () => {
  const localHarness = await createHarness();
  try {
    const localCfg = await localHarness.request("/api/v1/auth/config");
    assert.equal(localCfg.status, 200);
    assert.deepEqual(localCfg.body, { auth: { mode: "local" } });
  } finally {
    await localHarness.close();
  }

  const prodHarness = await createHarness({ APP_ORIGIN: "https://mail.aiaimimi.com" });
  const productionIssuer = "https://auth.aiaimimi.com";
  try {
    const prodCfg = await prodHarness.request("/api/v1/auth/config", { origin: "https://mail.aiaimimi.com" });
    assert.equal(prodCfg.status, 200);
    assert.deepEqual(prodCfg.body, {
      auth: {
        mode: "naccount",
        issuer: productionIssuer,
        clientId: CLIENT_ID,
        redirectUri: "https://mail.aiaimimi.com/auth/callback",
        accountUrl: `${productionIssuer}/account`,
        logoutUrl: `${productionIssuer}/oauth2/v1/logout`,
        postLogoutRedirectUri: "https://mail.aiaimimi.com",
      },
    });
  } finally {
    await prodHarness.close();
  }
});

test("approved issuer/subject signs into the bound mailbox with normal cookie and role handling", async () => {
  const legacyId = await f.seedBound("e7b183d6-a81f-485a-9c89-32750b1346d0", "vmjcv666");
  const mailboxId = await seedMailbox(f.h, legacyId, "vmjcv666@aiaimimi.com");
  const issued = f.issueCode({
    sub: "e7b183d6-a81f-485a-9c89-32750b1346d0",
    email: "vmjcv666@gmail.com",
    roles: ["super_admin"],
  });
  const login = await f.complete(issued);
  assert.equal(login.status, 200, login.text);
  assert.deepEqual(login.body.user, { id: legacyId, username: "vmjcv666" });
  const cookieHeader = login.headers.get("set-cookie") ?? "";
  for (const attr of ["__Host-ee_session=", "HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) {
    assert.ok(cookieHeader.includes(attr), attr);
  }

  const me = await f.h.request("/api/v1/me", { cookie: login.cookie });
  assert.equal(me.status, 200);
  assert.deepEqual(me.body.user, { id: legacyId, username: "vmjcv666", isAdmin: true });

  const key = await newKey(f.h, login.cookie);
  const boxes = await f.h.request("/api/v1/mailboxes", { token: key.token, origin: null });
  assert.equal(boxes.status, 200);
  assert.deepEqual(boxes.body.items.map((item) => item.id), [mailboxId]);

  const row = await f.h.db.prepare("SELECT password_hash FROM users WHERE id = ?").bind(legacyId).first();
  assert.equal(row.password_hash, "naccount$managed");
});

test("first NAccount login creates an isolated account and concurrent repeat logins reuse it", async () => {
  const before = await f.h.db.prepare("SELECT count(*) AS n FROM users").first();
  const profile = { sub: "new-naccount-user", email: "new@example.invalid", roles: [] };
  const logins = await Promise.all(Array.from({ length: 4 }, () => f.complete(f.issueCode(profile))));
  for (const login of logins) assert.equal(login.status, 200, login.text);
  const user = logins[0].body.user;
  assert.match(user.username, /^na_[a-f0-9]{32}$/);
  for (const login of logins) {
    assert.deepEqual(login.body.user, user);
    const me = await f.h.request("/api/v1/me", { cookie: login.cookie });
    assert.deepEqual(me.body.user, { ...user, isAdmin: false });
    assert.deepEqual((await f.h.request("/api/v1/mailboxes", { cookie: login.cookie })).body.items, []);
  }
  assert.equal((await f.h.db.prepare("SELECT count(*) AS n FROM users").first()).n, before.n + 1);
  assert.equal((await f.h.db.prepare("SELECT count(*) AS n FROM naccount_owner_bindings WHERE user_id=?").bind(user.id).first()).n, 1);
  assert.equal((await f.h.db.prepare("SELECT password_hash FROM users WHERE id=?").bind(user.id).first()).password_hash, "naccount$managed");
  const passwordLogin = await f.h.request("/api/v1/auth/login", {
    method: "POST", body: { username: user.username, password: PASSWORD },
  });
  assert.equal(passwordLogin.status, 403);
  assert.equal(passwordLogin.body.error.code, "naccount_login_required");
  assert.equal(passwordLogin.cookie, undefined);
});

test("failed first-login session creation rolls back the new account and binding", async () => {
  const counts = () => f.h.db.prepare(`SELECT
    (SELECT count(*) FROM users) AS users,
    (SELECT count(*) FROM naccount_owner_bindings) AS bindings,
    (SELECT count(*) FROM sessions) AS sessions`).first();
  const before = await counts();
  await f.h.db.prepare(`CREATE TRIGGER reject_test_session BEFORE INSERT ON sessions
    BEGIN SELECT RAISE(ABORT, 'synthetic session write failure'); END`).run();
  try {
    const failed = await f.complete(f.issueCode({ sub: "rollback-new-account", roles: [] }));
    assert.equal(failed.status, 500);
    assert.equal(failed.cookie, undefined);
    assert.deepEqual(await counts(), before);
  } finally {
    await f.h.db.prepare("DROP TRIGGER reject_test_session").run();
  }
  const retry = await f.complete(f.issueCode({ sub: "rollback-new-account", roles: [] }));
  assert.equal(retry.status, 200, retry.text);
});

test("unrelated subjects get independent accounts instead of inheriting a same-name user's binding", async () => {
  await f.seedBound("308008d6-2fad-4585-950a-b9861530cc22", "vmjcv111");
  const first = f.issueCode({
    sub: "308008d6-2fad-4585-950a-b9861530cc22",
    email: "vmjcv111@gmail.com",
    roles: [],
  });
  const firstLogin = await f.complete(first);
  assert.equal(firstLogin.status, 200, firstLogin.text);
  assert.equal(firstLogin.body.user.username, "vmjcv111");
  const firstMe = await f.h.request("/api/v1/me", { cookie: firstLogin.cookie });
  assert.equal(firstMe.body.user.isAdmin, false);

  const colliding = f.issueCode({
    sub: "99999999-2fad-4585-950a-b9861530cc99",
    email: "vmjcv111@example.org",
    nickname: "vmjcv111",
    preferredUsername: "vmjcv111",
    roles: [],
  });
  const secondLogin = await f.complete(colliding);
  assert.equal(secondLogin.status, 200, secondLogin.text);
  assert.notEqual(secondLogin.body.user.id, firstLogin.body.user.id);
  assert.match(secondLogin.body.user.username, /^na_[a-f0-9]{32}$/);
  assert.equal((await f.h.db.prepare("SELECT count(*) AS n FROM users WHERE username LIKE 'vmjcv111%'").first()).n, 1);
});

test("password login requires both the bootstrap username and platform admin role; registration and password changes stay blocked", async () => {
  const login = (username, password = PASSWORD) => f.h.request("/api/v1/auth/login", {
    method: "POST", body: { username, password },
  });
  const adminId = await insertLocalUser(f.h.db, "admin");
  const noRole = await login("admin");
  assert.equal(noRole.status, 401);
  assert.equal(noRole.cookie, undefined);
  await f.h.db.prepare("INSERT INTO platform_admins(user_id, created_at) VALUES (?, unixepoch())").bind(adminId).run();
  assert.equal((await login("admin", "incorrect")).status, 401);
  const otherAdmin = await insertLocalUser(f.h.db, "another-admin");
  await f.h.db.prepare("INSERT INTO platform_admins(user_id, created_at) VALUES (?, unixepoch())").bind(otherAdmin).run();

  const imposter = f.issueCode({
    sub: "4629b8f3-1be5-43fc-af45-aea89a40e90b",
    email: "admin@aiaimimi.com",
    nickname: "admin",
    roles: [],
  });
  const imposterLogin = await f.complete(imposter);
  assert.equal(imposterLogin.status, 200, imposterLogin.text);
  assert.notEqual(imposterLogin.body.user.id, adminId);
  assert.notEqual(imposterLogin.body.user.username, "admin");
  assert.equal((await f.h.request("/api/v1/me", { cookie: imposterLogin.cookie })).body.user.isAdmin, false);

  const sbaAdmin = await login("admin");
  assert.equal(sbaAdmin.status, 200, sbaAdmin.text);
  assert.equal(sbaAdmin.body.user.id, adminId);

  const blockedReg = await f.h.request("/api/v1/auth/register", {
    method: "POST",
    body: { username: "local-new", password: PASSWORD, invite: INVITE },
  });
  assert.equal(blockedReg.status, 403);
  assert.equal(blockedReg.body.error.code, "naccount_login_required");

  for (const username of ["vmjcv666", "another-admin", "unknown-user"]) {
    const blockedLogin = await login(username);
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.body.error.code, "naccount_login_required");
    assert.equal(blockedLogin.cookie, undefined);
  }

  const blockedPw = await f.h.request("/api/v1/account/password", {
    method: "POST",
    cookie: sbaAdmin.cookie,
    body: { currentPassword: PASSWORD, newPassword: "Updated-password-1234567" },
  });
  assert.equal(blockedPw.status, 403);
  assert.equal(blockedPw.body.error.code, "naccount_account_managed");
});

test("self-service revoke-credentials revokes all sessions and API keys and records account audit", async () => {
  await f.seedBound("19f2676c-3bb8-460e-a76a-9ddad8ff6c73", "revoke-check");
  const issued = f.issueCode({
    sub: "19f2676c-3bb8-460e-a76a-9ddad8ff6c73",
    email: "revoke-check@aiaimimi.com",
    roles: [],
  });
  const login = await f.complete(issued);
  assert.equal(login.status, 200);
  const key = await newKey(f.h, login.cookie);
  const tokenHash = createHash("sha256").update(key.token).digest("hex");
  assert.ok(await f.h.db.prepare("SELECT id FROM api_keys WHERE token_hash = ? AND revoked_at IS NULL").bind(tokenHash).first());

  const revoked = await f.h.request("/api/v1/account/revoke-credentials", {
    method: "POST",
    cookie: login.cookie,
    body: {},
  });
  assert.equal(revoked.status, 200, revoked.text);
  assert.ok((revoked.headers.get("set-cookie") ?? "").includes("Max-Age=0"));
  assert.equal((await f.h.request("/api/v1/me", { cookie: login.cookie })).status, 401);
  assert.equal((await f.h.request("/api/v1/me", { token: key.token, origin: null })).status, 401);

  const audit = await f.h.db.prepare("SELECT actor_id, user_id, action, revision FROM account_audit WHERE user_id = ?")
    .bind(login.body.user.id).first();
  assert.deepEqual(audit, {
    actor_id: login.body.user.id,
    user_id: login.body.user.id,
    action: "revoke-credentials",
    revision: 1,
  });
});
