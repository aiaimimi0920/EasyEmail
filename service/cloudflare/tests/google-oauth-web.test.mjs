import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { observeConfirmations } from './confirmation-driver.mjs';
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { googleFixture, googleImap, googleSmtp, EMAIL, ACCESS, REFRESH } from "./google-oauth-fixture.mjs";
import { seedLegacyNormalAccount } from "./normal-legacy-fixture.mjs";
import { createHash } from "node:crypto";

async function browserFor(f) {
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } }); page.setDefaultTimeout(10000);
  await page.goto(f.h.baseUrl.href); await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD); await page.getByRole("button", { name: "登录", exact: true }).click();
  await navigateWorkbench(page, "普通邮箱");
  return { browser, page, region: page.getByRole("region", { name: "普通邮箱", exact: true }) };
}

async function expectDisabled(page, button) {
  await button.and(page.locator(":disabled")).waitFor();
  assert.equal(await button.isDisabled(), true);
}

test("Chrome: Gmail fallback is explicit, encrypted and SMTP is separate, no auto OAuth or send", { timeout: 90000 }, async () => {
  const legacy = { ...googleImap, id: "gmail", authentication: "password" };
  const smtp = { ...googleSmtp, id: "gmail", authentication: "password" };
  const f = await googleFixture(true, true, { imap: [legacy, googleImap], smtp: [googleSmtp, smtp] });
  let browser;
  try {
    const setup = await browserFor(f); browser = setup.browser;
    const { page, region } = setup;
    const button = name => region.getByRole("button", { name, exact: true });
    await region.getByLabel("邮箱地址", { exact: true }).fill("local.demo@gmail.com");
    await button("下一步").click();
    await button("前往 Google 授权").waitFor();
    const field = region.getByLabel("Google 应用专用密码", { exact: true });
    assert.equal(await field.count(), 0);
    await button("改用应用专用密码").click();
    await field.fill("abcd efgh ijkl mnop");
    await button("改用 Google 授权").click();
    await button("改用应用专用密码").click();
    assert.equal(await field.inputValue(), "");
    await field.fill("abcd efgh ijkl mnop");
    await button("添加并继续").click();
    await button("管理邮箱").click();
    const stored = await f.h.db.prepare("SELECT authentication,credential_cipher FROM normal_accounts").first();
    assert.equal(stored.authentication, "password");
    assert.ok(stored.credential_cipher && !stored.credential_cipher.includes("abcdefghijklmnop"));
    const allow = region.getByLabel("允许 SMTP 发信", { exact: true });
    assert.equal(await allow.isChecked(), false);
    await region.getByLabel("SMTP 应用密码", { exact: true }).fill("qrst uvwx yzab cdef");
    await allow.check(); await button("保存 SMTP 配置").click();
    await region.getByText("SMTP 配置已保存").waitFor();
    assert.equal(await f.h.db.prepare("SELECT enabled FROM normal_smtp_configs").first("enabled"), 1);
    assert.equal(f.calls.length + f.opens.length, 0);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await navigateWorkbench(page, "账户");
    await page.getByRole("button", { name: "数据与隐私", exact: true }).click();
    await page.getByRole("button", { name: "申请清理 Google 邮件数据" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确认", exact: true }).click();
    await page.getByText(/已提交，等待受理/).waitFor();
    assert.equal(await f.h.db.prepare("SELECT enabled FROM normal_accounts").first("enabled"), 1);
  } finally { await browser?.close(); await f.close(); }
});

for (const outcome of [408, 429, "wrong-receipt"]) {
  test(`Chrome: Gmail address committed before ${outcome} retains one save key and never opens consent on recovery`, { timeout: 90000 }, async () => {
    const f = await googleFixture(true, true); let browser;
    try {
      const setup = await browserFor(f); browser = setup.browser;
      const { page, region } = setup;
      const button = name => region.getByRole("button", { name, exact: true });
      const keys = [], starts = [];
      await page.route("**/api/v1/normal-accounts/**", async route => {
        const request = route.request();
        if (request.method() === "POST") { starts.push(request.url()); return route.abort(); }
        if (request.method() !== "PUT") return route.continue();
        keys.push(request.headers()["idempotency-key"]);
        if (keys.length > 1) return route.continue();
        const response = await route.fetch();
        assert.equal(response.status(), 201);
        if (outcome === "wrong-receipt") {
          const json = await response.json();
          json.operation.accountId = crypto.randomUUID();
          return route.fulfill({ json });
        }
        return route.fulfill({ status: outcome, json: { error: { code: "request_failed" } } });
      });
      await region.getByLabel("邮箱地址", { exact: true }).fill("recover@gmail.com");
      await button("下一步").click(); await button("前往 Google 授权").click();
      await button("核对原账号操作").click();
      await button("授权 Google 邮箱").waitFor();
      assert.equal(keys.length, 2); assert.ok(keys[0]); assert.equal(keys[0], keys[1]);
      assert.deepEqual(starts, []); assert.equal(f.calls.length + f.opens.length, 0);
      assert.equal(await f.h.db.prepare("SELECT count(*) AS n FROM normal_accounts").first("n"), 1);
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    } finally { await browser?.close(); await f.close(); }
  });
}

test("Chrome: disabled OAuth account, exact Google cross-site return, Strict session, one finalize and local disconnect", { timeout: 90000 }, async () => {
  const f = await googleFixture(true, true); let browser, page;
  try {
    const setup = await browserFor(f); ({ browser, page } = setup); const { region } = setup;
    const errors = [], external = [], completeRequests = [], callbackCookies = [];
    page.on("pageerror", e => errors.push(e.message)); page.on("request", req => {
      if (!req.url().startsWith(f.h.baseUrl.origin)) external.push(req.url());
      if (req.url().includes("/api/v1/oauth/google/complete")) completeRequests.push(req);
      if (req.url().includes("/oauth/google/callback")) callbackCookies.push(req.headers()["cookie"] ?? "");
    });
    await region.getByLabel("邮箱地址", { exact: true }).fill(EMAIL);
    await region.getByRole("button", { name: "下一步", exact: true }).click();
    await region.getByRole("button", { name: "使用 Google Workspace", exact: true }).click();
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).count(), 0);
    await region.getByText(/永久删除/).first().waitFor();
    const callbackCode = "synthetic-web-code";
    await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async route => {
      const url = new URL(route.request().url()), target = new URL(url.searchParams.get("redirect_uri"));
      assert.equal(url.searchParams.get("scope"), "https://mail.google.com/");
      target.search = new URLSearchParams({ state: url.searchParams.get("state"), code: callbackCode }).toString();
      await route.fulfill({ contentType: "text/html", body: `<html><body><a href="${target.href.replaceAll("&", "&amp;")}">Synthetic Google consent</a></body></html>` });
    });
    await region.getByRole("button", { name: "前往 Google 授权", exact: true }).click();
    await page.getByRole("link", { name: "Synthetic Google consent" }).waitFor();
    const account = await f.h.db.prepare("SELECT * FROM normal_accounts").first(); assert.equal(account.enabled, 0); assert.equal(account.credential_cipher, null);
    await page.getByRole("link", { name: "Synthetic Google consent" }).click();
    await page.getByText("Google 邮箱授权已保存；SMTP 发信仍须单独启用", { exact: true }).waitFor();
    await region.getByRole("button", { name: "重新授权 Google", exact: true }).waitFor();
    await region.getByRole("button", { name: "打开聚合收件箱", exact: true }).waitFor();
    await region.getByRole("button", { name: "管理邮箱", exact: true }).click();
    assert.equal(page.url(), f.h.appOrigin + "/"); assert.equal(completeRequests.length, 1);
    assert.equal(f.calls.filter(c => c.url.endsWith("/token")).length, 1); assert.deepEqual(callbackCookies, [""]);
    assert.equal(await region.getByLabel("SMTP 应用密码", { exact: true }).count(), 0);
    await region.getByLabel("允许 SMTP 发信", { exact: true }).check();
    await expectDisabled(page, region.getByRole("button", { name: "重新授权 Google", exact: true }));
    await region.getByRole("button", { name: "保存 SMTP 配置", exact: true }).click();
    await region.getByText("SMTP 配置已保存", { exact: true }).waitFor();
    await region.getByLabel("普通邮件主题", { exact: true }).fill("未保存的 OAuth 草稿");
    await expectDisabled(page, region.getByRole("button", { name: "重新授权 Google", exact: true }));
    await expectDisabled(page, region.getByRole("button", { name: "断开 Google 授权（仅本地）", exact: true }));
    observeConfirmations(page, dialog => dialog.accept());
    await region.getByRole("button", { name: "新建普通邮件", exact: true }).click();
    f.mailMode("smtp", { final: "drop" });
    await region.getByLabel("收件地址", { exact: true }).fill("receiver@example.test");
    await region.getByLabel("普通邮件主题", { exact: true }).fill("未知结果必须保留原发送键");
    await region.getByLabel("普通邮件正文", { exact: true }).fill("Synthetic unknown result");
    await region.getByRole("button", { name: "发送普通邮件", exact: true }).click();
    await region.getByRole("status").filter({ hasText: "结果未知，禁止自动重发" }).waitFor();
    const originalKey = await region.getByRole("region", { name: "普通邮箱发信", exact: true }).locator("code").first().textContent();
    await expectDisabled(page, region.getByRole("button", { name: "重新授权 Google", exact: true }));
    await expectDisabled(page, region.getByRole("button", { name: "断开 Google 授权（仅本地）", exact: true }));
    await navigateWorkbench(page, "联系人");
    await navigateWorkbench(page, "普通邮箱");
    assert.equal(await region.getByRole("region", { name: "普通邮箱发信", exact: true }).locator("code").first().textContent(), originalKey);
    await region.getByRole("button", { name: "另起普通邮件", exact: true }).click();
    await region.getByRole("button", { name: "断开 Google 授权（仅本地）", exact: true }).click();
    await region.getByText("已在 NeuroMail 断开；尚未撤销 Google 端权限", { exact: true }).waitFor();
    const row = await f.h.db.prepare("SELECT * FROM normal_accounts").first(); assert.equal(row.revision, 3); assert.equal(row.enabled, 0);
    for (const secret of [ACCESS, REFRESH, callbackCode]) assert.equal((await page.locator("body").textContent()).includes(secret), false);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0); assert.deepEqual(errors, []);
    assert.equal(external.length, 1); assert.match(external[0], /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  } catch (e) { if (page) console.error(await page.locator("body").ariaSnapshot()); throw e; }
  finally { await browser?.close(); await f.close(); }
});

test("Chrome: administrator configures the client privately, existing Gmail migrates without another password", { timeout: 90000 }, async () => {
  const legacy = { ...googleImap, id: "gmail", authentication: "password" };
  const f = await googleFixture(true, true, { adminClient: true, imap: [googleImap, legacy] }); let browser;
  try {
    await f.h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(f.alice.id).run();
    await seedLegacyNormalAccount(f.h, f.alice.id, f.id, { ...f.input, password: "legacy-password", endpointId: legacy.id, enabled: true });
    const hash = createHash("sha256").update(JSON.stringify(["imap-tls-v1", legacy.hostname, 993])).digest("hex");
    await f.h.db.prepare("UPDATE normal_accounts SET endpoint_hash=? WHERE id=?").bind(hash, f.id).run();
    const setup = await browserFor(f); browser = setup.browser; const { page, region } = setup;
    const button = name => page.getByRole("button", { name, exact: true });
    await navigateWorkbench(page, "平台管理"); await button("配置 Gmail 授权").click();
    const secret = "GOCSPX-test-client-123456789";
    await page.getByLabel("Google 客户端 ID", { exact: true }).fill("synthetic.apps.googleusercontent.com");
    await page.getByLabel("Google 客户端密钥", { exact: true }).fill(secret);
    await button("保存 Gmail 客户端").click(); await page.getByText(/客户端已加密保存/).waitFor();
    assert.equal((await page.content()).includes(secret), false);
    await navigateWorkbench(page, "普通邮箱");
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    const smtpRoute = "**/api/v1/normal-accounts/*/smtp";
    await page.route(smtpRoute, async route => { await hold; await route.continue(); });
    try {
      await Promise.all([page.waitForRequest(smtpRoute), region.getByRole("button", { name: f.input.displayName, exact: true }).click()]);
      assert.equal(await button("改用 Google 授权").isDisabled(), true, "Authorization must not silently ignore the first click while SMTP loads");
    } finally { release(); }
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).count(), 0);
    assert.equal(await region.getByLabel("SMTP 应用密码", { exact: true }).count(), 0);
    await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async route => {
      const url = new URL(route.request().url()), target = new URL(url.searchParams.get("redirect_uri"));
      assert.equal(url.searchParams.get("scope"), "https://mail.google.com/");
      target.search = new URLSearchParams({ state: url.searchParams.get("state"), code: "synthetic-web-code" }).toString();
      await route.fulfill({ status: 302, headers: { location: target.href } });
    });
    await button("改用 Google 授权").click();
    await page.getByText("Google 邮箱授权已保存；SMTP 发信仍须单独启用", { exact: true }).waitFor();
    assert.equal(await f.h.db.prepare("SELECT id FROM normal_accounts WHERE authentication='google-oauth2'").first("id"), f.id);
    assert.equal(await f.h.db.prepare("SELECT COUNT(*) FROM normal_accounts").first("COUNT(*)"), 1);
    assert.equal(f.opens.length, 0);
  } finally { await browser?.close(); await f.close(); }
});

test("Chrome: transient session check keeps Google return only in memory and retries once for the original user", { timeout: 90000 }, async () => {
  const f = await googleFixture(true, true); let browser;
  try {
    assert.equal((await f.put()).status, 201);
    const setup = await browserFor(f); browser = setup.browser;
    const { page } = setup, completes = [];
    page.on("request", req => { if (req.url().includes("/oauth/google/complete")) completes.push(req.method()); });
    await page.route("**/api/v1/me", route => route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } }));
    await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async route => {
      const url = new URL(route.request().url()), callback = new URL(url.searchParams.get("redirect_uri"));
      callback.search = new URLSearchParams({ state: url.searchParams.get("state"), code: "synthetic-temporary-code" }).toString();
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await setup.region.getByRole("button", { name: f.input.displayName, exact: true }).click();
    await setup.region.getByRole("button", { name: "授权 Google 邮箱", exact: true }).click();
    const retry = page.getByRole("button", { name: "重新核对登录状态" });
    await retry.waitFor();
    assert.equal(page.url(), f.h.appOrigin + "/");
    assert.equal(await page.getByLabel("密码", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal(f.calls.length, 0); assert.deepEqual(completes, []);
    await page.unroute("**/api/v1/me");
    const statusPath = `**${f.path}/oauth/google/status`;
    await page.route(statusPath, route => route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } }));
    await retry.click();
    await page.getByText("Google 邮箱授权已保存；SMTP 发信仍须单独启用").waitFor();
    await page.getByRole("button", { name: "打开聚合收件箱" }).waitFor();
    const check = page.getByRole("button", { name: "重试读取授权状态" });
    await check.waitFor(); await page.unroute(statusPath);
    await page.route(statusPath, route => route.fulfill({ json: { state: "active", accountRevision: 1 } }), { times: 1 });
    await check.click();
    await page.getByRole("alert").filter({ hasText: "邮箱版本已变化" }).waitFor();
    assert.equal(await page.getByText(/已保存 Google 授权；无需提供 Google 密码/).count(), 0);
    await check.click();
    await page.getByText(/已保存 Google 授权；无需提供 Google 密码/).waitFor();
    await page.getByRole("button", { name: "用此邮箱写信", exact: true }).click();
    await page.getByRole("button", { name: "设置发信" }).waitFor();
    assert.equal(await page.getByLabel("发件身份", { exact: true }).inputValue(), f.id);
    assert.equal(await page.getByRole("button", { name: "发送普通邮件", exact: true }).isDisabled(), true);
    assert.deepEqual(completes, ["POST"]); assert.equal(f.calls.filter(call => call.url.endsWith("/token")).length, 1);
    assert.equal(f.opens.length, 0);
  } finally { await browser?.close(); await f.close(); }
});

for (const mode of ["normal", "wrong-email"]) {
  test(`Chrome: Google return loads one inbox catalog after exchange (${mode})`, { timeout: 90000 }, async () => {
    const f = await googleFixture(true, true);
    let browser, gate;
    try {
      assert.equal((await f.put()).status, 201);
      const started = await f.start();
      assert.equal(started.status, 200);
      const state = new URL(started.body.authorizationUrl).searchParams.get("state");
      f.mode(mode);
      gate = f.hold();
      browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
      const page = await browser.newPage();
      page.setDefaultTimeout(10000);
      const [name, value] = f.alice.cookie.split("=");
      await page.context().addCookies([{ name, value, domain: f.h.baseUrl.hostname, path: "/", secure: true, httpOnly: true, sameSite: "Strict" }]);

      // The account settings view owns a separate /normal-accounts?limit=100&includeSmtp=1 page.
      const catalog = ["/providers", "/mailboxes?limit=100", "/normal-accounts?includeSmtp=1&limit=100"];
      const reads = [], completions = [];
      page.on("request", request => {
        const url = new URL(request.url());
        const path = url.pathname.slice("/api/v1".length) + url.search;
        if (request.method() === "GET" && catalog.includes(path)) reads.push(path);
        if (path === "/oauth/google/complete") completions.push(request.headers()["x-expected-user"]);
      });
      await page.goto(f.h.appOrigin + `/#ee-google-state=${state}&ee-google-code=synthetic-catalog-code`);
      await Promise.race([gate.entered, new Promise((_, reject) => {
        setTimeout(() => reject(new Error("OAuth gate not entered")), 10000).unref();
      })]);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(reads, [], "Do not load pre-authorization account data");
      gate.release();
      if (mode === "normal") {
        await page.getByRole("region", { name: "账户", exact: true }).waitFor();
        await page.getByText(/Google 邮箱授权已保存/).waitFor();
      } else {
        await page.getByRole("alert").filter({ hasText: "Google 返回的已验证邮箱与当前邮箱地址不一致" }).waitFor();
        await page.getByTestId("message-list-pane").waitFor();
      }
      await page.waitForLoadState("networkidle");
      assert.deepEqual(completions, [f.alice.id]);
      assert.deepEqual(reads.sort(), catalog.sort());
      assert.equal(page.url(), f.h.appOrigin + "/");
    } finally { gate?.release(); await browser?.close(); await f.close(); }
  });
}

test("Chrome: callback fragment is removed without finalization when original session is absent", { timeout: 90000 }, async () => {
  const f = await googleFixture(true); let browser, page;
  try {
    assert.equal((await f.put()).status, 201); const started = await f.start(), state = new URL(started.body.authorizationUrl).searchParams.get("state");
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    page = await browser.newPage(); const completes = []; page.on("request", req => { if (req.url().includes("/oauth/google/complete")) completes.push(req.url()); });
    await page.goto(f.h.appOrigin + `/#ee-google-state=${state}&ee-google-code=synthetic-orphan-code`);
    await page.getByText("授权会话已失效，请登录后重新发起 Google 授权", { exact: true }).waitFor();
    assert.equal(page.url(), f.h.appOrigin + "/");
    await page.getByLabel("用户名", { exact: true }).fill(f.alice.username); await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click(); await page.getByRole("navigation").waitFor();
    assert.deepEqual(completes, []); assert.equal(f.calls.length, 0);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  } finally { await browser?.close(); await f.close(); }
});
