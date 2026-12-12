import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness, newKey } from "./runtime-harness.mjs";

test("NeuroMail has script-free public information and exact read-only routes", async () => {
  const h = await createHarness();
  try {
    for (const [path, title] of [["/", "NeuroMail"], ["/app", "NeuroMail"], ["/about", "聚合收件箱"], ["/privacy", "Limited Use"], ["/terms", "服务条款"]]) {
      const url = new URL(path, h.baseUrl);
      const res = await fetch(url);
      assert.equal(res.status, 200);
      assert.equal(res.headers.has("set-cookie"), false);
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
      const body = await res.text();
      assert.ok(body.includes(title), path);
      assert.match(body, /href="\/privacy"/);
      if (!["/", "/app"].includes(path)) {
        assert.doesNotMatch(body, /<script|token=|\/api\/v1\//);
        assert.ok(body.includes('href="mailto:support@aiaimimi.com"'));
        assert.ok(body.includes('href="mailto:privacy@aiaimimi.com"'));
      }
      const head = await fetch(url, { method: "HEAD" });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), "");
      assert.equal((await fetch(url, { method: "POST" })).status, 405);
    }
    assert.equal((await h.request("/privacy/unknown")).status, 404);
  } finally { await h.close(); }
});

test("deletion requests are session-only, scoped, replay-safe and never delete data on submission", async () => {
  const h = await createHarness();
  try {
    const u = await h.register("privacy-owner"), a = await h.register("privacy-admin");
    const path = "/api/v1/account/data-request", queue = "/api/v1/admin/data-requests";
    const cookie = u.cookie, admin = { cookie: a.cookie };
    const submit = { method: "POST", cookie, body: { scope: "google_mail" } };
    assert.equal((await h.request(path, { ...submit, origin: "https://foreign.invalid" })).status, 403);
    const key = await newKey(h, cookie);
    assert.equal((await h.request(path, { ...submit, cookie: undefined, token: key.token })).status, 403);
    assert.equal((await h.request(path, { ...submit, body: { ...submit.body, userId: a.id } })).status, 400);
    assert.equal((await h.request(queue, { cookie })).status, 403);
    const posted = await h.request(path, submit);
    assert.equal(posted.status, 202, posted.text);
    const item = posted.body.request;
    assert.equal(item.state, "pending");
    assert.deepEqual((await h.request(path, submit)).body.request, item);
    assert.equal((await h.request(path, admin)).body.request, null);
    await h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(a.id).run();
    const list = await h.request(queue, admin);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].userId, u.id);
    assert.ok(!list.text.includes(u.username));
    const review = { ...admin, method: "POST", body: { id: item.id } };
    assert.equal((await h.request(queue, { ...review, cookie })).status, 403);
    assert.equal((await h.request(queue, review)).status, 200);
    assert.equal((await h.request(path, { cookie })).body.request.state, "reviewing");
    assert.equal((await h.request(path, submit)).body.request.state, "reviewing");
    assert.equal((await h.request("/api/v1/me", { cookie })).body.user.id, u.id);
  } finally { await h.close(); }
});

test("external AI and translation reject silent consent, unapproved destinations and stale decisions", async () => {
  const h = await createHarness();
  try {
    const { cookie } = await h.register("privacy-ai");
    const endpointUrl = "https://model.example.test/v1";
    const put = { cookie, method: "PUT", body: { enabled: true, modelName: "mock", endpointUrl, requireConsent: false } };
    const settings = await h.request("/api/v1/ai/config", put);
    assert.equal(settings.body.config.requireConsent, true);
    for (const [action, input] of [["translate", { segments: ["Example paragraph"] }], ["analyze", { task: "summary", text: "Example paragraph" }]]) {
      const send = extra => h.request("/api/v1/ai/" + action, { cookie, method: "POST", body: { ...input, ...extra } });
      assert.equal((await send({})).body.error.code, "ai_consent_required");
      assert.equal((await send({ consentConfirmed: true, source: "other", expectedRevision: 1 })).body.error.code, "ai_destination_unavailable");
    }
    await h.restart({ MAIL_AI_REVIEWED_ENDPOINT: endpointUrl });
    const request = body => h.request("/api/v1/ai/translate", { cookie, method: "POST", body: {
      segments: ["Example paragraph"], consentConfirmed: true, ...body,
    } });
    assert.equal((await request({ expectedRevision: 0 })).body.error.code, "ai_config_changed");
    assert.equal((await request({ expectedRevision: 1, destination: "https://wrong.invalid" })).body.error.code, "ai_config_changed");
    assert.equal((await request({ expectedRevision: 1, destination: endpointUrl })).body.error.code, "ai_credential_required");
    await h.request("/api/v1/ai/config", { ...put, body: { ...put.body, translationProvider: "free" } });
    assert.equal((await request({ expectedRevision: 2, destination: endpointUrl })).body.error.code, "ai_destination_unavailable");
  } finally { await h.close(); }
});
