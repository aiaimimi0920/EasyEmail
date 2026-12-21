import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness, newKey } from "./runtime-harness.mjs";

const endpointUrl = "https://model.example.test/v1";
const other = "https://second.example.test/v1";
const model = { provider: "openai", endpointUrl, enabled: true, modelName: "mock" };
const vault = { MAILBOX_KEYRING: JSON.stringify({ active: "k1", keys: { k1: "a3".repeat(32) } }) };

async function aiFixture() {
  const outbound = [];
  const h = await createHarness(vault, false, null, null, {
    async outboundService(req) {
      outbound.push({ url: req.url, auth: req.headers.get("authorization"), body: await req.json() });
      return Response.json({ choices: [{ message: { content: "private provider output" } }] });
    },
  });
  return { h, outbound };
}

test("AI settings bind saved secrets to a single provider and normalized endpoint, with atomic revisions", async () => {
  const { h, outbound } = await aiFixture();
  try {
    const { cookie } = await h.register("ai-config");
    const save = (expectedRevision, extra) => h.request("/api/v1/ai/config", {
      cookie, method: "PUT", body: { ...model, expectedRevision, ...extra },
    });
    const saved = await save(0, { apiKey: "first-key" });
    assert.equal(saved.body.config.revision, 1);
    for (const change of [{ endpointUrl: other }, { endpointUrl: endpointUrl + "/other" }, { provider: "custom" }]) {
      assert.equal((await save(1, change)).body.error?.code, "ai_key_change_required");
    }
    assert.equal((await save(1, { clearApiKey: true, apiKey: "second-key" })).status, 400);
    assert.equal((await save(1, { clearApiKey: "false" })).status, 400);
    assert.equal((await save(1, { endpointUrl: "https://model.example.test/v1?key=test" })).status, 400);
    const kept = await save(1, { endpointUrl: endpointUrl + "/", modelName: "other-model" });
    assert.equal(kept.body.config.credentialConfigured, true);
    const race = await Promise.all([save(2, { apiKey: "second-key", endpointUrl: other }), save(2, { clearApiKey: true })]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    const after = await h.request("/api/v1/ai/config", { cookie });
    assert.deepEqual(after.body, race.find(r => r.status === 200).body);
    assert.equal(after.body.config.revision, 3);
    assert.doesNotMatch(after.text, /first-key|second-key|credential_cipher/);
    assert.deepEqual(outbound, []);
  } finally { await h.close(); }
});

test("AI connection test requires a session and exact decision, sends only fixed text and never echoes provider output", async () => {
  const { h, outbound } = await aiFixture();
  try {
    const { cookie } = await h.register("ai-check");
    const save = (expectedRevision, extra) => h.request("/api/v1/ai/config", {
      cookie, method: "PUT", body: { ...model, expectedRevision, ...extra },
    });
    await save(0, { apiKey: "first-key" });
    const key = await newKey(h, cookie, { scopes: ["ai:execute"] });
    const decision = { consentConfirmed: true, destination: endpointUrl, expectedRevision: 1 };
    const check = (body, options) => h.request("/api/v1/ai/test", { cookie, method: "POST", body, ...options });
    assert.equal((await check(decision, { cookie: undefined, token: key.token })).status, 403);
    assert.equal((await check(decision, { origin: "https://foreign.invalid" })).status, 403);
    assert.equal((await check({})).body.error.code, "ai_consent_required");
    for (const change of [{ destination: other }, { expectedRevision: "1" }, { expectedRevision: 0 }]) {
      assert.equal((await check({ ...decision, ...change })).body.error.code, "ai_config_changed");
    }
    assert.equal((await save(1, { apiKey: "second-key", endpointUrl: other })).status, 200);
    assert.equal((await check(decision)).status, 409);
    assert.deepEqual(outbound, []);
    const current = { ...decision, destination: other, expectedRevision: 2 };
    const result = await check(current);
    assert.deepEqual(Object.keys(result.body).sort(), ["latencyMs", "ok"]);
    assert.equal(result.body.ok, true);
    assert.equal(outbound.length, 1);
    assert.equal(outbound[0].url, other + "/chat/completions");
    assert.equal(outbound[0].auth, "Bearer second-key");
    assert.deepEqual(outbound[0].body.messages.map(m => m.content), ["You are a connectivity check.", "Reply with OK only."]);
    assert.equal((await h.request("/api/v1/ai/analyze", { cookie, method: "POST",
      body: { ...current, task: "summary", text: "Example paragraph" } })).body.error.code, "ai_destination_unavailable");
    const cleared = await save(2, { clearApiKey: true });
    assert.equal(cleared.body.config.credentialConfigured, false);
    assert.equal((await check({ ...decision, expectedRevision: 3 })).body.error.code, "ai_credential_required");
    assert.equal(outbound.length, 1);
  } finally { await h.close(); }
});

test("a reviewed model receives only the approved redacted text, never an OTP or the disabled subject", async () => {
  const outbound = [];
  const h = await createHarness({ ...vault, MAIL_AI_REVIEWED_ENDPOINT: endpointUrl }, false, null, null, {
    async outboundService(request) {
      outbound.push(await request.json());
      const content = JSON.stringify({ draftReply: "Thank you for the update." });
      return Response.json({ choices: [{ message: { content } }] });
    },
  });
  try {
    const { cookie } = await h.register("ai-mail");
    const saved = await h.request("/api/v1/ai/config", { cookie, method: "PUT",
      body: { ...model, apiKey: "test-key", includeSubject: false } });
    assert.equal(saved.body.config.analysisDestination, endpointUrl);
    const request = extra => h.request("/api/v1/ai/analyze", { cookie, method: "POST", body: {
      task: "draft", destination: endpointUrl, expectedRevision: 1, subject: "private subject",
      text: "Contact author@example.test tomorrow", consentConfirmed: true, ...extra,
    } });
    assert.equal((await request({ consentConfirmed: false })).status, 409);
    assert.equal((await request({ task: "preview" })).status, 200);
    assert.equal((await request({ text: "Your verification code is 543210." })).status, 422);
    assert.deepEqual(outbound, []);
    const result = await request({});
    assert.equal(result.body.result.draftReply, "Thank you for the update.");
    assert.equal(outbound.length, 1);
    assert.equal(outbound[0].messages[1].content, "Contact [REDACTED_EMAIL] tomorrow");
    assert.doesNotMatch(JSON.stringify(outbound), /private subject|author@example|543210/);
  } finally { await h.close(); }
});

test("the Worker never follows a redirect with credentials, prompts or translation segments", async () => {
  const outbound = [];
  const h = await createHarness({ ...vault, FREE_TRANSLATE_ENDPOINT: endpointUrl, MAIL_AI_REVIEWED_ENDPOINT: endpointUrl },
    false, null, null, { async outboundService(request) {
      outbound.push({ url: request.url, authorization: request.headers.get("authorization") });
      return Response.redirect(other, 307);
    } });
  try {
    const { cookie } = await h.register("ai-direct");
    const decision = { consentConfirmed: true, destination: endpointUrl, expectedRevision: 1 };
    const settings = await h.request("/api/v1/ai/config", { cookie, method: "PUT",
      body: { ...model, apiKey: "single-destination", translationProvider: "free" } });
    assert.equal(settings.body.config.translationDestination, endpointUrl);
    for (const [action, input] of [["test", {}], ["translate", { segments: ["Example paragraph"] }]]) {
      const result = await h.request("/api/v1/ai/" + action, { cookie, method: "POST", body: { ...decision, ...input } });
      assert.equal(result.status, 502, result.text);
    }
    const url = endpointUrl + "/chat/completions";
    assert.deepEqual(outbound, [{ url, authorization: "Bearer single-destination" }, { url, authorization: null }]);
  } finally { await h.close(); }
});

test("free translation readiness requires a valid, exactly reviewed destination", async () => {
  const h = await createHarness({ FREE_TRANSLATE_ENDPOINT: endpointUrl, MAIL_AI_REVIEWED_ENDPOINT: other });
  try {
    const { cookie } = await h.register("ai-free");
    const settings = async () => (await h.request("/api/v1/ai/config", { cookie })).body.config;
    assert.equal((await settings()).freeTranslateAvailable, false);
    await h.restart({ MAIL_AI_REVIEWED_ENDPOINT: endpointUrl });
    assert.equal((await settings()).freeTranslateAvailable, true);
    await h.restart({ FREE_TRANSLATE_ENDPOINT: "https://localhost", MAIL_AI_REVIEWED_ENDPOINT: "https://localhost" });
    assert.equal((await settings()).freeTranslateAvailable, false);
  } finally { await h.close(); }
});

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

test("OTP summary and translation cache per user in encrypted D1 storage and reuse without extra model requests", async () => {
  const outbound = [];
  const h = await createHarness({ ...vault, MAIL_AI_REVIEWED_ENDPOINT: endpointUrl }, false, null, null, {
    async outboundService(request) {
      const payload = await request.json();
      outbound.push(payload);
      const sys = payload.messages?.[0]?.content ?? "";
      if (sys.includes("邮件正文翻译器")) {
        const arr = JSON.parse(payload.messages[1].content);
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ source: "zh-CN", segments: arr.map(s => `[EN] ${s}`) }) } }],
        });
      }
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ summaryTitle: "登录验证码摘要", summary: "验证码为 9100863", deadlines: [] }) } }],
      });
    },
  });
  try {
    const alice = await h.register("ai-cache-alice");
    const bob = await h.register("ai-cache-bob");
    await h.request("/api/v1/ai/config", {
      cookie: alice.cookie,
      method: "PUT",
      body: { ...model, apiKey: "cache-test-key" },
    });
    const decision = { consentConfirmed: true, destination: endpointUrl, expectedRevision: 1 };

    const firstSummary = await h.request("/api/v1/ai/analyze", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        ...decision,
        task: "summary",
        cacheKey: "summary:temporary:msg-9100863",
        subject: "您的登录验证码",
        text: "您的登录验证码为 9100863，10分钟内有效。",
      },
    });
    assert.equal(firstSummary.status, 200, firstSummary.text);
    assert.equal(firstSummary.body.result.summaryTitle, "登录验证码摘要");
    assert.equal(outbound.length, 1);

    const secondSummary = await h.request("/api/v1/ai/analyze", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        ...decision,
        task: "summary",
        cacheKey: "summary:temporary:msg-9100863",
        subject: "您的登录验证码",
        text: "您的登录验证码为 9100863，10分钟内有效。",
      },
    });
    assert.equal(secondSummary.status, 200);
    assert.equal(secondSummary.body.cached, true);
    assert.equal(outbound.length, 1, "Second summary request must hit encrypted D1 cache");

    const cacheReadAlice = await h.request("/api/v1/ai/cache?key=summary%3Atemporary%3Amsg-9100863", { cookie: alice.cookie });
    assert.equal(cacheReadAlice.status, 200);
    assert.equal(cacheReadAlice.body.hit.summaryTitle, "登录验证码摘要");

    const cacheReadBob = await h.request("/api/v1/ai/cache?key=summary%3Atemporary%3Amsg-9100863", { cookie: bob.cookie });
    assert.equal(cacheReadBob.status, 200);
    assert.equal(cacheReadBob.body.hit, null, "Cached AI results must remain strictly isolated per user");

    const firstTrans = await h.request("/api/v1/ai/translate", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        ...decision,
        cacheKey: "translate:en:temporary:msg-9100863",
        targetLang: "en",
        segments: ["您的登录验证码为 9100863"],
      },
    });
    assert.equal(firstTrans.status, 200, firstTrans.text);
    assert.deepEqual(firstTrans.body.translations, ["[EN] 您的登录验证码为 9100863"]);
    assert.equal(outbound.length, 2);

    const secondTrans = await h.request("/api/v1/ai/translate", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        ...decision,
        cacheKey: "translate:en:temporary:msg-9100863",
        targetLang: "en",
        segments: ["您的登录验证码为 9100863"],
      },
    });
    assert.equal(secondTrans.status, 200);
    assert.equal(secondTrans.body.cached, true);
    assert.equal(outbound.length, 2, "Second translation request must hit encrypted D1 cache");
  } finally {
    await h.close();
  }
});
