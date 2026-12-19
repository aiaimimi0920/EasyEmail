import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { ACCESS, EMAIL, googleFixture, googleImap, REFRESH } from "./google-oauth-fixture.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";

const CHROME = process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const gmailPassImap = { id: "gmail-pass", label: "Gmail App Password", hostname: "imap.gmail.com", port: 993, security: "tls", authentication: "password" };
const qqImap = { id: "qq", label: "QQ 邮箱", hostname: "imap.qq.com", port: 993, security: "tls", authentication: "password" };
const netease163Imap = { id: "netease", label: "网易 163", hostname: "imap.163.com", port: 993, security: "tls", authentication: "password" };
const netease126Imap = { id: "netease-126", label: "网易 126", hostname: "imap.126.com", port: 993, security: "tls", authentication: "password" };
const fastmailImap = { id: "fastmail", label: "Fastmail", hostname: "imap.fastmail.com", port: 993, security: "tls", authentication: "password" };
const sinaComImap = { id: "sina", label: "新浪邮箱", hostname: "imap.sina.com", port: 993, security: "tls", authentication: "password" };
const sinaCnImap = { id: "sina-cn", label: "新浪 CN", hostname: "imap.sina.cn", port: 993, security: "tls", authentication: "password" };
const mail139Imap = { id: "mail139", label: "139 邮箱", hostname: "imap.139.com", port: 993, security: "tls", authentication: "password" };
const infomaniakImap = { id: "infomaniak", label: "Infomaniak", hostname: "mail.infomaniak.com", port: 993, security: "tls", authentication: "password" };
const agentMailImap = { id: "agentmail", label: "AgentMail", hostname: "imap.agentmail.to", port: 993, security: "tls", authentication: "password" };
const customImap = { id: "corp-imap", label: "自建邮局", hostname: "mail.corp.example", port: 993, security: "tls", authentication: "password" };

async function openSecurity(f, viewport = { width: 1440, height: 960 }) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(10000);
  await page.goto(f.h.baseUrl.href);
  await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.locator(".workbench-account").getByRole("button", { name: "账户", exact: true }).click();
  const panel = page.getByRole("region", { name: "外部邮箱认证", exact: true });
  await panel.waitFor();
  return { browser, page, panel };
}

test("Chrome: Account page modal removes category tabs and adapts every provider panel end-to-end", { timeout: 120000 }, async () => {
  const f = await googleFixture(true, true, {
    imap: [googleImap, gmailPassImap, qqImap, netease163Imap, netease126Imap, fastmailImap, sinaComImap, sinaCnImap, mail139Imap, infomaniakImap, agentMailImap, customImap],
  });
  let browser, page;
  try {
    const setup = await openSecurity(f);
    ({ browser, page } = setup);
    const { panel } = setup;
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));

    // Single-row platform account bar sits directly above External Mailbox Auth; no duplicate cards.
    const identity = page.getByRole("region", { name: "当前登录身份", exact: true });
    await identity.getByText(f.alice.username, { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "修改密码并退出所有设备", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "申请清理 Google 邮件数据", exact: true }).count(), 0);
    assert.equal(await panel.getByRole("button", { name: "刷新认证状态", exact: true }).count(), 0);
    await panel.getByText("暂无外部邮箱", { exact: true }).waitFor();

    // Footer "数据与隐私" opens compliance modal on demand.
    await page.getByRole("button", { name: "数据与隐私", exact: true }).click();
    const privacyDialog = page.getByRole("dialog", { name: "数据与隐私", exact: true });
    await privacyDialog.getByRole("button", { name: "申请清理 Google 邮件数据", exact: true }).waitFor();
    await privacyDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await privacyDialog.waitFor({ state: "hidden" });

    // 1. Open modal -> no category filter tabs; NetEase 163/126 grouped cleanly as one provider.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "绑定外部邮箱", exact: true });
    await dialog.waitFor();
    assert.equal(await page.locator("main.ee-workbench").getAttribute("data-view"), "security");
    const rail = dialog.getByRole("complementary", { name: "外部邮箱服务商目录", exact: true });
    assert.equal(await rail.getByRole("group", { name: "认证分类", exact: true }).count(), 0);
    assert.equal(await rail.getByRole("button", { name: /网易邮箱/ }).count(), 1);

    // 2. QQ specialized panel: "16 位授权码", console link, normalized 16-char code, in-place rename without re-entering password, then unbind.
    await rail.getByRole("button", { name: /QQ 邮箱/ }).click();
    await dialog.getByText("imap.qq.com:993", { exact: true }).waitFor();
    await dialog.getByRole("link", { name: /前往 QQ 邮箱开启 IMAP/ }).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("demo.user@qq.com");
    await dialog.getByLabel("显示名称", { exact: true }).fill("我的 QQ 邮箱");
    await dialog.getByLabel("16 位授权码", { exact: true }).fill("abcd efgh ijkl mnop");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });

    const boundList = panel.getByRole("list", { name: "已绑定外部邮箱列表", exact: true });
    await boundList.getByText("demo.user@qq.com", { exact: true }).waitFor();
    const qqRow = await f.h.db.prepare("SELECT id, authentication, enabled, credential_cipher FROM normal_accounts WHERE email_address=?").bind("demo.user@qq.com").first();
    assert.equal(qqRow.authentication, "password");
    assert.equal(qqRow.enabled, 1);
    assert.ok(qqRow.credential_cipher && !qqRow.credential_cipher.includes("abcdefghijklmnop"));

    // Rename display name in-place leaving secret blank (keeps existing credential).
    const qqItem = boundList.locator("li", { hasText: "demo.user@qq.com" });
    await qqItem.getByRole("button", { name: "更新凭据", exact: true }).click();
    const editDialog = page.getByRole("dialog", { name: "更新外部邮箱", exact: true });
    await editDialog.waitFor();
    await editDialog.getByLabel("显示名称", { exact: true }).fill("常用 QQ 邮箱");
    await editDialog.getByRole("button", { name: "保存凭据更新", exact: true }).click();
    await editDialog.waitFor({ state: "hidden" });
    await boundList.getByText(/常用 QQ 邮箱/).waitFor();

    await qqItem.getByRole("button", { name: "解绑", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确认", exact: true }).click();
    await panel.getByText("已解绑 demo.user@qq.com", { exact: true }).waitFor();
    const qqDeleted = await f.h.db.prepare("SELECT deleted_at FROM normal_accounts WHERE id=?").bind(qqRow.id).first();
    assert.ok(qqDeleted && qqDeleted.deleted_at !== null);

    // 3. NetEase specialized multi-node panel: typing @126.com auto-selects imap.126.com node & shows RFC 2971 ID.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /网易邮箱/ }).click();
    await dialog.getByText(/RFC 2971 ID/).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("alice@126.com");
    await dialog.getByText("imap.126.com:993", { exact: true }).waitFor();
    await dialog.getByLabel("客户端授权码", { exact: true }).fill("NETEASE-AUTH-9988");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const neteaseRow = await f.h.db.prepare("SELECT endpoint_id FROM normal_accounts WHERE email_address=?").bind("alice@126.com").first();
    assert.equal(neteaseRow.endpoint_id, "netease-126");

    // 3b. Newly added popular providers: Fastmail & Sina (.cn auto-node routing) bind cleanly end-to-end.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /Fastmail/ }).click();
    await dialog.getByText("imap.fastmail.com:993", { exact: true }).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("dev@fastmail.com");
    await dialog.getByLabel("App 专用密码", { exact: true }).fill("fastmail-app-token");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await f.h.db.prepare("SELECT endpoint_id FROM normal_accounts WHERE email_address=?").bind("dev@fastmail.com").first()).endpoint_id, "fastmail");

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /新浪邮箱/ }).click();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("editor@sina.cn");
    await dialog.getByText("imap.sina.cn:993", { exact: true }).waitFor();
    await dialog.getByLabel("客户端授权码", { exact: true }).fill("sina-auth-code-01");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await f.h.db.prepare("SELECT endpoint_id FROM normal_accounts WHERE email_address=?").bind("editor@sina.cn").first()).endpoint_id, "sina-cn");

    // 4. Custom IMAP specialized panel: exposes optional "登录账号" capsule distinct from email address.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /自建邮局/ }).click();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("ops@corp.example");
    await dialog.getByLabel("登录账号", { exact: true }).fill("ops-imap-login");
    await dialog.getByLabel("IMAP 密码", { exact: true }).fill("corp-secret-pass");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const corpRow = await f.h.db.prepare("SELECT username, endpoint_id FROM normal_accounts WHERE email_address=?").bind("ops@corp.example").first();
    assert.equal(corpRow.username, "ops-imap-login");
    assert.equal(corpRow.endpoint_id, "corp-imap");

    // 5. Google Official App Password mode: validates 16-char code client-side, then binds with gmailAppPassword.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "应用专用密码", exact: true }).click();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("apppass.demo@gmail.com");
    await dialog.getByLabel("Google 应用专用密码", { exact: true }).fill("too-short");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.getByText(/16 位字母或数字/).waitFor();
    await dialog.getByLabel("Google 应用专用密码", { exact: true }).fill("abcd efgh ijkl mnop");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const gmailPassRow = await f.h.db.prepare("SELECT endpoint_id, enabled FROM normal_accounts WHERE email_address=?").bind("apppass.demo@gmail.com").first();
    assert.equal(gmailPassRow.endpoint_id, "gmail-pass");
    assert.equal(gmailPassRow.enabled, 1);

    // 6. Gmail OAuth 2.0 end-to-end + in-place disconnect + responsive layout check.
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    assert.equal(await rail.getByRole("button", { name: /^Gmail/ }).getAttribute("aria-pressed"), "true");
    await dialog.getByText(/永久删除/).first().waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill(EMAIL);

    const callbackCode = "synthetic-security-google-code";
    await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async route => {
      const url = new URL(route.request().url());
      const target = new URL(url.searchParams.get("redirect_uri"));
      assert.equal(url.searchParams.get("scope"), "https://mail.google.com/");
      target.search = new URLSearchParams({ state: url.searchParams.get("state"), code: callbackCode }).toString();
      await route.fulfill({ contentType: "text/html", body: `<html><body><a href="${target.href.replaceAll("&", "&amp;")}">Synthetic Google consent</a></body></html>` });
    });

    await dialog.getByRole("button", { name: "前往 Google 授权", exact: true }).click();
    await page.getByRole("link", { name: "Synthetic Google consent" }).waitFor();
    await page.getByRole("link", { name: "Synthetic Google consent" }).click();
    await page.getByText("Google 邮箱授权已保存；SMTP 发信仍须单独启用", { exact: true }).waitFor();

    await page.locator(".workbench-account").getByRole("button", { name: "账户", exact: true }).click();
    const googleItem = panel.getByRole("list", { name: "已绑定外部邮箱列表", exact: true }).locator("li", { hasText: EMAIL });
    await googleItem.getByRole("button", { name: "断开授权", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "确认", exact: true }).click();
    await panel.getByText(`已断开 ${EMAIL} 的 Google 授权`, { exact: true }).waitFor();

    for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 360, height: 780 }]) {
      await page.setViewportSize(size);
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert.equal(fits, true, `Horizontal overflow on page at ${size.width}x${size.height}`);
    }

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    const modalFits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.equal(modalFits, true, "Horizontal overflow with split-pane modal at 360x780");
    await dialog.getByRole("button", { name: "取消", exact: true }).click();

    const bodyText = await page.locator("body").textContent();
    for (const secret of [ACCESS, REFRESH, callbackCode]) assert.equal(bodyText.includes(secret), false);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});

test("Chrome: Account Security modal Google binding preserves one idempotency key on 408 and never auto-opens consent on recovery", { timeout: 90000 }, async () => {
  const f = await googleFixture(true, true);
  let browser;
  try {
    const setup = await openSecurity(f);
    browser = setup.browser;
    const { page, panel } = setup;
    const keys = [];
    const starts = [];
    await page.route("**/api/v1/normal-accounts/**", async route => {
      const request = route.request();
      if (request.method() === "POST") {
        starts.push(request.url());
        return route.abort();
      }
      if (request.method() !== "PUT") return route.continue();
      keys.push(request.headers()["idempotency-key"]);
      if (keys.length > 1) return route.continue();
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      return route.fulfill({ status: 408, json: { error: { code: "request_failed" } } });
    });

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "绑定外部邮箱", exact: true });
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("recover-security@gmail.com");
    await dialog.getByRole("button", { name: "前往 Google 授权", exact: true }).click();
    await dialog.getByRole("button", { name: "核对原账号操作", exact: true }).click();
    await dialog.getByRole("button", { name: "授权 Google 邮箱", exact: true }).waitFor();

    assert.equal(keys.length, 2);
    assert.ok(keys[0]);
    assert.equal(keys[0], keys[1]);
    assert.deepEqual(starts, []);
    assert.equal(await f.h.db.prepare("SELECT count(*) AS n FROM normal_accounts").first("n"), 1);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  } finally {
    await browser?.close();
    await f.close();
  }
});

test("Chrome: Account page modal enables builtin international & AI agent mailboxes and runs live IMAP test", { timeout: 120000 }, async () => {
  const f = await googleFixture(true, true, {
    imap: [],
    smtp: [],
    env: { ENABLE_BUILTIN_MAIL_ENDPOINTS: "true" },
  });
  let browser, page;
  try {
    const setup = await openSecurity(f);
    ({ browser, page } = setup);
    const { panel } = setup;
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "绑定外部邮箱", exact: true });
    await dialog.waitFor();
    const rail = dialog.getByRole("complementary", { name: "外部邮箱服务商目录", exact: true });

    await rail.getByRole("button", { name: /Infomaniak/ }).click();
    await dialog.getByText("mail.infomaniak.com:993", { exact: true }).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("swiss@ik.me");
    await dialog.getByLabel("应用专用密码", { exact: true }).fill("ik-app-secret-01");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await f.h.db.prepare("SELECT endpoint_id FROM normal_accounts WHERE email_address=?").bind("swiss@ik.me").first()).endpoint_id, "builtin-infomaniak");

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /AgentMail/ }).click();
    await dialog.getByText("imap.agentmail.to:993", { exact: true }).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("researcher@agentmail.cc");
    await dialog.getByLabel("AgentMail API Key", { exact: true }).fill("am_test_key_9988");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await f.h.db.prepare("SELECT endpoint_id FROM normal_accounts WHERE email_address=?").bind("researcher@agentmail.cc").first()).endpoint_id, "builtin-agentmail");

    // Live IMAP connection test right from Account Security bound list!
    const agentRow = panel.getByRole("list", { name: "已绑定外部邮箱列表", exact: true }).locator("li", { hasText: "researcher@agentmail.cc" });
    await agentRow.getByRole("button", { name: "测试连接", exact: true }).click();
    await panel.getByText(/连接正常：researcher@agentmail\.cc/).waitFor();
    await agentRow.getByText(/INBOX \d+ 封/).waitFor();
    const testedRow = await f.h.db.prepare("SELECT tested_at, test_error FROM normal_accounts WHERE email_address=?").bind("researcher@agentmail.cc").first();
    assert.ok(testedRow && testedRow.tested_at > 0 && testedRow.test_error === null);

    // MailSlurp (with distinct imapUsername) + Hostinger Agentic Mail + ClawEmail + WorkBuddy + Meta Muse
    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /MailSlurp/ }).click();
    await dialog.getByText("mailslurpimap.click:993", { exact: true }).waitFor();
    await dialog.getByLabel("外部邮箱地址", { exact: true }).fill("bot@mailslurp.biz");
    await dialog.getByLabel("登录账号", { exact: true }).fill("ms-imap-login-42");
    await dialog.getByLabel("IMAP 密码", { exact: true }).fill("ms-imap-pass-99");
    await dialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const msRow = await f.h.db.prepare("SELECT username, endpoint_id FROM normal_accounts WHERE email_address=?").bind("bot@mailslurp.biz").first();
    assert.equal(msRow.username, "ms-imap-login-42");
    assert.equal(msRow.endpoint_id, "builtin-mailslurp");

    await panel.getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    await dialog.waitFor();
    await rail.getByRole("button", { name: /Hostinger Agentic Mail/ }).click();
    await dialog.getByText("imap.hostinger.com:993", { exact: true }).waitFor();
    await rail.getByRole("button", { name: /WorkBuddy/ }).click();
    await dialog.getByRole("button", { name: "发起 WorkBuddy 授权", exact: true }).waitFor();
    await rail.getByRole("button", { name: /网易 ClawEmail/ }).click();
    await dialog.getByText(/Open API · mail-cli/).waitFor();
    await rail.getByRole("button", { name: /Meta Muse Mail/ }).click();
    await dialog.getByText(/Noise XX · Protobuf WSS/).waitFor();
    await dialog.getByRole("button", { name: "关闭", exact: true }).last().click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});
