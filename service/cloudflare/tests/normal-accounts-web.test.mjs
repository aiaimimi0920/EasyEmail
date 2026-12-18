import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { normalAccessFixture } from "./normal-access-fixture.mjs";
import { RAW_MESSAGE } from "./normal-read-fixture.mjs";
import { normalFixture, IMAP_PASSWORD } from "./normal-imap-fixture.mjs";
import { normalReplyFixture } from "./normal-reply-fixture.mjs";

test("Chrome: directory, IMAP discovery and cached messages recover independently without a false first-run prompt", { timeout: 90000 }, async () => {
  const t = await normalReplyFixture(true); let browser;
  try {
    await t.seed();
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(10000);
    const button = name => page.getByRole("button", { name, exact: true });
    const offline = route => route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } });
    const path = "**/api/v1/normal-accounts", messages = `**${t.path}/messages?**`, history = `**${t.path}/sync-requests`;
    const writes = [];
    page.on("request", req => { if (req.url().includes("/normal-accounts") && req.method() !== "GET") writes.push(req.method()); });
    await page.goto(t.h.baseUrl.href); await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD); await button("登录").click();
    await page.route(path, offline); await button("邮箱管理").click();
    await button("重新读取已接入邮箱").waitFor();
    assert.equal(await page.getByRole("region", { name: "接入已有邮箱" }).count(), 0);
    assert.equal(await page.getByText("添加第一个邮箱").isVisible(), false);
    await page.unroute(path); await page.route(path + "/endpoints", offline);
    await button("重新读取已接入邮箱").click(); await button("alice@example.test").waitFor();
    await page.unroute(path + "/endpoints"); await button("重新读取已接入邮箱").click();
    await page.route("**/api/v1/mailboxes", offline); await button("聚合收件箱").click(); await button("邮箱管理").click();
    await button("重新读取平台邮箱").waitFor();
    assert.equal(await button("alice@example.test").isVisible(), true);
    await page.unroute("**/api/v1/mailboxes"); await button("重新读取平台邮箱").click();
    await button("重新读取平台邮箱").waitFor({ state: "hidden" });
    await page.route(messages, offline); await button("alice@example.test").click();
    const inbox = page.getByRole("region", { name: "普通邮箱收件" });
    await inbox.getByRole("alert").filter({ hasText: "读取缓存邮件失败" }).waitFor();
    assert.equal(await page.getByText("同步第一批邮件").isVisible(), false);
    assert.equal(await page.getByText("已加载 0 封").isVisible(), false);
    assert.equal(await inbox.getByText("暂无缓存邮件").isVisible(), false);
    await page.unroute(messages); await page.route(history, offline); await button("刷新缓存邮件").click();
    await inbox.getByRole("alert").filter({ hasText: "同步记录暂不可用" }).waitFor();
    await inbox.getByRole("button", { name: "Reply acceptance" }).waitFor();
    await page.unroute(history); await button("刷新缓存邮件").click();
    await inbox.getByRole("alert").waitFor({ state: "hidden" });
    await inbox.getByRole("button", { name: "Reply acceptance" }).click();
    await inbox.getByRole("button", { name: "回复", exact: true }).waitFor();
    assert.deepEqual(writes, []); assert.equal(t.opens.length, 0);
  } finally { await browser?.close(); await t.close(); }
});

test("Chrome: Gmail requires explicit fallback without OAuth; QQ supports original save recovery and inbox access", { timeout: 90000 }, async () => {
  const t = await normalAccessFixture({ browser: true, messages: new Map([[1, RAW_MESSAGE]]), uidNext: 2,
    bindings: { IMAP_ENDPOINTS: JSON.stringify([
      { id: "example", label: "测试", hostname: "imap.example.test", port: 993 },
      { id: "gmail", label: "Gmail", hostname: "imap.gmail.com", port: 993, security: "tls", authentication: "password" },
      { id: "qq", label: "QQ", hostname: "imap.qq.com", port: 993, security: "tls", authentication: "password" },
    ]) } });
  const { h } = t;
  let browser, page;
  try {
    const user = await h.register("gmail-connect");
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(10000);
    const errors = [], writes = [], keys = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/api/v1/normal-accounts/**", async route => {
      const req = route.request();
      if (req.method() === "GET") return route.continue();
      writes.push(req.method());
      if (req.method() === "POST" && req.url().endsWith("/sync")) return route.continue();
      if (req.method() !== "PUT") return route.abort();
      keys.push(req.headers()["idempotency-key"]);
      if (keys.length === 1) { await route.fetch(); return route.abort("failed"); }
      return route.continue();
    });
    const button = name => page.getByRole("button", { name, exact: true });
    await page.goto(h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(user.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await button("登录").click();
    await button("添加或同步邮箱").click();
    const wizard = page.getByRole("region", { name: "接入已有邮箱" });
    const email = wizard.getByLabel("邮箱地址", { exact: true }), secret = wizard.getByLabel("应用密码或授权码", { exact: true });
    await email.waitFor();
    assert.equal(await wizard.locator("input").count(), 1);
    assert.equal(await page.getByRole("region", { name: "分配邮箱" }).isVisible(), false);
    await page.screenshot({ path: path.join(h.directory, "connect-home.png") });
    await button("创建或恢复平台邮箱").click();
    await page.getByRole("region", { name: "分配邮箱" }).waitFor();
    await page.getByRole("region", { name: "恢复已有临时邮箱" }).waitFor();
    await button("接入已有邮箱").click();
    await email.fill("a@notgmail.com"); await email.press("Enter");
    await wizard.getByRole("alert").waitFor();
    assert.equal(await secret.count(), 0);
    await email.fill("Sam@GMAIL.com"); await button("下一步").click();
    await wizard.getByRole("alert").filter({ hasText: "Google 授权" }).waitFor();
    assert.equal(await wizard.locator('input[type="password"]').count(), 0);
    await button("改用应用专用密码").click();
    await wizard.getByLabel("Google 应用专用密码").waitFor();
    await button("修改地址").click();
    await email.fill("Sam@QQ.com"); await button("下一步").click();
    await button("修改地址").click(); assert.equal(await email.inputValue(), "sam@qq.com");
    await page.setViewportSize({ width: 390, height: 844 });
    await email.press("Enter"); assert.equal(await secret.inputValue(), "");
    await page.screenshot({ path: path.join(h.directory, "connect-mobile.png") });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(writes, []);
    await secret.fill("abcd efgh ijkl mnop"); await button("添加并继续").click();
    await button("核对原账号操作").click();
    await button("同步普通邮箱").waitFor();
    assert.equal(await button("同步普通邮箱").isEnabled(), true);
    assert.equal(new Set(keys).size, 1);
    const rows = (await h.db.prepare("SELECT * FROM normal_accounts WHERE user_id = ?").bind(user.id).all()).results;
    assert.equal(rows.length, 1); assert.equal(rows[0].username, "sam@qq.com");
    assert.ok(rows[0].credential_cipher && !JSON.stringify(rows).includes("abcdefghijklmnop"));
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: path.join(h.directory, "connect-sync.png") });
    assert.equal(t.opens.length, 0);
    await button("同步普通邮箱").click();
    await page.getByRole("status").filter({ hasText: "本批保存 1 封" }).waitFor();
    assert.equal(t.opens.length, 1);
    assert.deepEqual(t.opens[0].address, { hostname: "imap.qq.com", port: 993 });
    assert.equal(t.opens[0].options.secureTransport, "on");
    assert.ok(t.calls.includes(Buffer.from("\0sam@qq.com\0abcdefghijklmnop").toString("base64")));
    await button("打开聚合收件箱").click();
    await button("收件验收").click();
    await page.getByRole("region", { name: "普通邮件详情" }).getByText("验证码 742951", { exact: false }).waitFor();
    await page.reload(); await button("邮箱管理").click(); await button("sam@qq.com").waitFor();
    assert.equal(await wizard.isVisible(), false);
    await button("添加邮箱").click(); await email.fill("SAM@qq.com"); await email.press("Enter");
    await button("打开已有邮箱").click(); await button("同步普通邮箱").waitFor();
    await button("邮箱管理").click(); await button("sam@qq.com").click();
    await button("同步普通邮箱").waitFor();
    assert.deepEqual(writes, ["PUT", "PUT", "POST"]); assert.deepEqual(errors, []);
    assert.equal(t.opens.length, 1);
    console.log("Mailbox onboarding evidence:", h.directory);
  } catch (error) {
    if (page) console.error(await page.locator("body").ariaSnapshot());
    throw error;
  } finally { await browser?.close(); await t.close(); }
});

test("Chrome: normal account configuration, read-only connection test, private credentials and original-key recovery across navigation", { timeout: 90000 }, async () => {
  const t = await normalFixture(true); let browser, page;
  try {
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    page = await browser.newPage({ viewport: { width: 1100, height: 1000 } }); page.setDefaultTimeout(10000);
    const errors = [], external = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => { if (!request.url().startsWith(t.h.baseUrl.origin)) external.push(request.url()); });
    await page.goto(t.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await navigateWorkbench(page, "普通邮箱");
    const region = page.getByRole("region", { name: "普通邮箱", exact: true });
    await region.getByRole("button", { name: "普通邮箱", exact: true }).click();
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).inputValue(), "");
    await region.getByLabel("IMAP 应用密码", { exact: true }).fill("Unsaved-synthetic-password");
    assert.equal(await region.getByRole("button", { name: "测试 IMAP 连接", exact: true }).isDisabled(), true);
    assert.equal(t.opens.length, 0);
    assert.equal(await region.getByRole("button", { name: "普通邮箱", exact: true }).isDisabled(), true);
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).inputValue(), "Unsaved-synthetic-password");
    // Explicitly discard the unsaved form by reloading, never by silently reselecting the account.
    await page.reload(); await navigateWorkbench(page, "普通邮箱");
    await region.getByRole("button", { name: "普通邮箱", exact: true }).click();
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).inputValue(), "");
    await region.getByRole("button", { name: "测试 IMAP 连接", exact: true }).click();
    await region.getByRole("status").filter({ hasText: "本次检查未同步邮件" }).waitFor();
    assert.match(await region.textContent(), /只读 INBOX：99 封/);
    await region.getByLabel("邮箱名称", { exact: true }).fill("原键恢复邮箱");
    const keys = []; let attempt = 0;
    await page.route(`**/api/v1/normal-accounts/${t.id}`, async route => {
      if (route.request().method() !== "PUT") return route.continue();
      keys.push(route.request().headers()["idempotency-key"]); attempt++;
      if (attempt === 1) { await route.fetch(); return route.abort("failed"); }
      if (attempt === 2) return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { code: "rate_limited" } }) });
      return route.continue();
    });
    await region.getByRole("button", { name: "保存普通邮箱", exact: true }).click();
    await region.getByRole("button", { name: "核对原账号操作", exact: true }).waitFor();
    await navigateWorkbench(page, "联系人");
    await navigateWorkbench(page, "普通邮箱");
    await region.getByRole("button", { name: "核对原账号操作", exact: true }).click();
    await region.getByRole("alert").filter({ hasText: "频繁" }).waitFor();
    await region.getByRole("button", { name: "核对原账号操作", exact: true }).click();
    await region.getByRole("status").filter({ hasText: "账号已保存" }).waitFor();
    assert.equal(keys.length, 3); assert.equal(new Set(keys).size, 1);
    assert.equal((await t.h.request(t.path, { cookie: t.alice.cookie })).body.account.revision, 2);
    assert.equal(await region.getByLabel("IMAP 应用密码", { exact: true }).inputValue(), "");
    await page.reload(); await navigateWorkbench(page, "普通邮箱");
    await region.getByRole("button", { name: "原键恢复邮箱", exact: true }).click();
    await region.getByLabel("允许平台连接", { exact: true }).uncheck();
    await region.getByLabel("忘记凭据（须同时关闭连接）", { exact: true }).check();
    await region.getByRole("button", { name: "保存普通邮箱", exact: true }).click();
    await region.getByText("凭据：未保存 · 版本 3", { exact: true }).waitFor();
    assert.equal(await region.getByRole("button", { name: "测试 IMAP 连接", exact: true }).isDisabled(), true);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(t.h.directory, "normal-mobile.png"), fullPage: true });
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal((await page.locator("body").textContent()).includes(IMAP_PASSWORD), false);
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
    console.log(`Normal account Chrome evidence: ${t.h.directory}`);
  } catch (error) {
    if (page) { console.error(await page.locator("body").ariaSnapshot()); await page.screenshot({ path: path.join(t.h.directory, "normal-failure.png"), fullPage: true }); }
    throw error;
  } finally { await browser?.close(); await t.close(); }
});


test("Chrome: Loom-style account workspace keeps identity, status, search and connect flow distinct", { timeout: 90000 }, async () => {
  const t = await normalFixture(true); let browser;
  try {
    for (let i = 0; i < 5; i++) {
      const response = await t.h.request("/api/v1/normal-accounts/" + crypto.randomUUID(), {
        method: "PUT", cookie: t.alice.cookie, headers: { "idempotency-key": crypto.randomUUID() },
        body: { expectedRevision: 0, emailAddress: `vault-${i}@example.test`, displayName: `归档账户 ${i}`,
          endpointId: "example", username: `vault-${i}`, password: IMAP_PASSWORD, enabled: false },
      });
      assert.equal(response.status, 201, response.text);
    }
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [], writes = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (r.url().includes("/normal-accounts") && r.method() !== "GET") writes.push(r.method()); });
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    await page.goto(t.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await button(page, "登录").click();
    await button(page, "账号菜单").press("Enter");
    const accountEntry = page.getByRole("menuitem", { name: "账户与邮箱", exact: true });
    await accountEntry.focus(); await accountEntry.press("Enter");
    const identity = page.getByRole("region", { name: "当前登录身份" });
    const vault = page.getByRole("region", { name: "已接入邮箱" });
    await identity.getByText(t.alice.username, { exact: true }).waitFor();
    assert.equal(await button(identity, "账号安全").isEnabled(), true);
    const search = vault.getByRole("searchbox", { name: "筛选已加载的邮箱" });
    await search.fill("vault-2");
    assert.equal(await vault.locator("li").count(), 1);
    const row = button(vault, "归档账户 2");
    await row.press("Enter");
    assert.equal(await row.getAttribute("aria-pressed"), "true");
    assert.equal(await row.getByText("已停用").isVisible(), true);
    assert.ok(await row.locator("strong").evaluate(el => el.clientWidth > 30), "Mailbox title must remain visible inside the standard button");
    await search.fill("not-present");
    await vault.getByText("没有匹配的已加载邮箱").waitFor();
    await search.clear();
    assert.equal(await vault.locator("li").count(), 6);
    await button(vault, "添加普通邮箱").press("Enter");
    await page.getByRole("region", { name: "接入已有邮箱" }).waitFor();
    assert.equal(await vault.locator('[aria-pressed="true"]').count(), 0);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      assert.equal(await vault.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      if (process.env.EASYEMAIL_ACCOUNT_SHOT_DIR) await page.screenshot({
        path: path.join(process.env.EASYEMAIL_ACCOUNT_SHOT_DIR, "account-" + width + ".png"), fullPage: true,
      });
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await t.close(); }
});
