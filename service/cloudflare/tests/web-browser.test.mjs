import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import { signOutFromMenu } from "./account-menu-driver.mjs";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, INVITE, PASSWORD, seedMailbox } from "./runtime-harness.mjs";

test("Chrome: register, cookie login, owned mailbox, one-time API key, revoke, reload and logout", { timeout: 60000 }, async () => {
  const h = await createHarness({}, true);
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    const context = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !message.text().includes("status of 401")) errors.push(message.text()); });
    await page.goto(h.baseUrl.href);
    await page.getByRole("button", { name: "使用邀请口令注册", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill("web-alice");
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByLabel("邀请口令", { exact: true }).fill(INVITE);
    await page.getByRole("button", { name: "注册", exact: true }).click();
    await page.getByRole("button", { name: "账户", exact: true }).waitFor();
    const user = await h.db.prepare("SELECT id FROM users WHERE username = 'web-alice'").first();
    await seedMailbox(h, user.id, "web-alice@example.test");
    const other = await h.register("web-bob");
    await seedMailbox(h, other.id, "web-bob@example.test");
    await page.reload();
    await page.getByRole("button", { name: "切换邮箱或 Agent", exact: true }).click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "创建邮箱", exact: true }).click();
    const createDialog = page.getByRole("dialog", { name: "创建邮箱", exact: true });
    await createDialog.getByRole("button", { name: /已创建邮箱/ }).click();
    await createDialog.getByText("web-alice@example.test", { exact: true }).waitFor();
    assert.equal(await createDialog.getByText("web-bob@example.test", { exact: true }).count(), 0);
    await page.keyboard.press("Escape");
    await createDialog.waitFor({ state: "hidden" });
    const cookie = (await context.cookies()).find((value) => value.name === "__Host-ee_session");
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.secure, true);
    assert.equal(cookie.sameSite, "Strict");
    assert.equal(await page.evaluate(() => document.cookie), "");

    await navigateWorkbench(page, "API Key");
    const openCreate = async () => {
      await page.getByRole("button", { name: "新建密钥", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "新建密钥", exact: true });
      await dialog.waitFor();
      return dialog;
    };
    const readCreatedToken = async () => {
      const resultDialog = page.getByRole("dialog", { name: "API Key 已生成", exact: true });
      await resultDialog.waitFor();
      const secret = resultDialog.getByTestId("new-key");
      await secret.waitFor();
      const value = await secret.textContent();
      await resultDialog.getByRole("button", { name: "完成", exact: true }).click();
      await resultDialog.waitFor({ state: "hidden" });
      return value;
    };

    const fullDialog = await openCreate();
    assert.equal(await fullDialog.getByRole("radio", { name: "全部权限", exact: true }).isChecked(), true);
    assert.equal(await fullDialog.getByRole("radio", { name: "永不过期", exact: true }).isChecked(), true);
    await fullDialog.getByRole("textbox", { name: "名称", exact: true }).fill("browser smoke");
    await fullDialog.getByRole("button", { name: "创建", exact: true }).click();
    const token = await readCreatedToken();
    assert.match(token, /^ee_[a-f0-9]{64}$/);
    const fullScopes = JSON.parse(await h.db.prepare("SELECT scopes FROM api_keys WHERE name = 'browser smoke'").first("scopes"));
    assert.equal(fullScopes.length, 51);
    assert.equal((await h.request("/api/v1/mailboxes", { token })).status, 200);
    assert.equal((await h.request("/api/v1/agent-services", { token })).status, 200);
    await page.getByRole("cell", { name: "全部权限", exact: true }).waitFor();
    await page.getByRole("cell", { name: "永不过期", exact: true }).waitFor();

    const roDialog = await openCreate();
    await roDialog.getByRole("radiogroup", { name: "权限", exact: true }).getByText("只读", { exact: true }).click();
    await roDialog.getByRole("radiogroup", { name: "有效期", exact: true }).getByText("7 天", { exact: true }).click();
    await roDialog.getByRole("textbox", { name: "名称", exact: true }).fill("readonly smoke");
    await roDialog.getByRole("button", { name: "创建", exact: true }).click();
    const roToken = await readCreatedToken();
    assert.equal((await h.request("/api/v1/mailboxes", { token: roToken })).status, 200);
    assert.equal((await h.request("/api/v1/mailboxes", { method: "POST", token: roToken, body: {} })).status, 403);
    await page.getByRole("cell", { name: "只读", exact: true }).waitFor();

    const customDialog = await openCreate();
    await customDialog.getByRole("radiogroup", { name: "权限", exact: true }).getByText("自定义", { exact: true }).click();
    await customDialog.getByRole("checkbox", { name: "发信与草稿", exact: true }).uncheck();
    await customDialog.getByRole("checkbox", { name: "Agent 自动化", exact: true }).check();
    await customDialog.getByRole("textbox", { name: "名称", exact: true }).fill("custom multi");
    await customDialog.getByRole("button", { name: "创建", exact: true }).click();
    const customToken = await readCreatedToken();
    assert.equal((await h.request("/api/v1/mailboxes", { token: customToken })).status, 200);
    assert.equal((await h.request("/api/v1/agent-services", { token: customToken })).status, 200);
    assert.equal((await h.request("/api/v1/mailboxes", { method: "POST", token: customToken, body: {} })).status, 403);
    await page.getByRole("cell", { name: "邮件只读 · Agent 自动化", exact: true }).waitFor();

    const emptyDialog = await openCreate();
    await emptyDialog.getByRole("textbox", { name: "名称", exact: true }).fill("zero scope");
    await emptyDialog.getByRole("radiogroup", { name: "权限", exact: true }).getByText("自定义", { exact: true }).click();
    await emptyDialog.getByRole("checkbox", { name: "邮件只读", exact: true }).uncheck();
    await emptyDialog.getByRole("checkbox", { name: "发信与草稿", exact: true }).uncheck();
    assert.equal(await emptyDialog.getByRole("button", { name: "创建", exact: true }).isDisabled(), true);
    await emptyDialog.getByRole("button", { name: "取消", exact: true }).click();
    await emptyDialog.waitFor({ state: "hidden" });

    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await page.reload();
    await navigateWorkbench(page, "API Key");
    await page.getByText("browser smoke", { exact: true }).waitFor();
    assert.equal(await page.getByTestId("new-key").count(), 0);
    assert.equal((await page.locator("body").innerText()).includes(token), false);
    const smokeRow = page.getByRole("row", { name: /browser smoke/ });
    await smokeRow.getByRole("button", { name: "撤销", exact: true }).click();
    await smokeRow.getByText("已撤销", { exact: true }).waitFor();
    assert.equal((await h.request("/api/v1/me", { token })).status, 401);
    await page.screenshot({ path: path.join(h.directory, "web-account.png"), fullPage: true });

    await signOutFromMenu(page);
    await page.getByRole("button", { name: "登录", exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "登录", exact: true }).waitFor();
    await page.getByLabel("用户名", { exact: true }).fill("web-alice");
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.locator('nav[aria-label="邮件工作台"] [aria-current="page"]', { hasText: /^收件箱/ }).waitFor();
    await page.getByRole("button", { name: "切换邮箱或 Agent", exact: true }).click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "创建邮箱", exact: true }).click();
    const reopened = page.getByRole("dialog", { name: "创建邮箱", exact: true });
    await reopened.getByRole("button", { name: /已创建邮箱/ }).click();
    await reopened.getByText("web-alice@example.test", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: path.join(h.directory, "web-account-mobile.png"), fullPage: true });
    assert.deepEqual(errors, []);
    console.log(`Chrome Web evidence: ${h.directory}`);
  } finally {
    await browser?.close();
    await h.close();
  }
});
