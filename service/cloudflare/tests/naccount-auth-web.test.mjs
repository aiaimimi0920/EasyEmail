import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import { signOutFromMenu } from "./account-menu-driver.mjs";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { CLIENT_ID, ISSUER, naccountFixture } from "./naccount-auth-fixture.mjs";

test("Chrome: NAccount-only login, PKCE callback, simplified account bar and logout", { timeout: 90000 }, async () => {
  const f = await naccountFixture({ browser: true });
  let browser;
  let page;
  try {
    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    const seenAuthRequests = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.route((url) => url.origin === ISSUER && ["/login", "/oauth2/v1/authorize"].includes(url.pathname), async (route) => {
      const url = new URL(route.request().url());
      seenAuthRequests.push(Object.fromEntries(url.searchParams.entries()));
      assert.equal(url.pathname, "/oauth2/v1/authorize");
      assert.equal(url.searchParams.has("screen"), false);
      if (seenAuthRequests.length === 1) {
        const deniedUrl = new URL(url.searchParams.get("redirect_uri"));
        deniedUrl.search = new URLSearchParams({ error: "access_denied", state: url.searchParams.get("state") }).toString();
        await route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html><body><a href="${deniedUrl.href.replaceAll("&", "&amp;")}">Cancel login</a></body></html>`,
        });
        return;
      }
      const issued = f.issueCode({
        sub: "e7b183d6-a81f-485a-9c89-32750b1346d0",
        email: "vmjcv666@gmail.com",
        roles: ["super_admin"],
        codeChallenge: url.searchParams.get("code_challenge"),
      });
      const callbackUrl = new URL(url.searchParams.get("redirect_uri"));
      callbackUrl.search = new URLSearchParams({ code: issued.code, state: url.searchParams.get("state"), iss: ISSUER, locale: "en", org: "" }).toString();
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body><a href="${callbackUrl.href.replaceAll("&", "&amp;")}">Approve NAccount login</a></body></html>`,
      });
    });

    await page.route(`${ISSUER}/oauth2/v1/logout?**`, async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
      assert.equal(url.searchParams.get("post_logout_redirect_uri"), f.h.appOrigin);
      const back = new URL("/", url.searchParams.get("post_logout_redirect_uri"));
      back.searchParams.set("state", url.searchParams.get("state"));
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html><body><a href="${back.href.replaceAll("&", "&amp;")}">Complete SSO logout</a></body></html>`,
      });
    });

    let configUnavailable = true;
    await page.route(`${f.h.appOrigin}/api/v1/auth/config`, route => configUnavailable
      ? route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } })
      : route.continue());
    const retryConfig = async () => {
      await page.getByRole("alert").waitFor();
      assert.equal(await page.getByLabel("密码", { exact: true }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "使用邀请口令注册" }).count(), 0);
      configUnavailable = false;
      await page.getByRole("button", { name: "重试加载登录配置" }).click();
    };
    await page.goto(f.h.baseUrl.href);
    await retryConfig();
    const loginButton = page.getByRole("button", { name: "使用 NAccount 登录", exact: true });
    await loginButton.waitFor();
    await page.getByRole("link", { name: "隐私政策", exact: true }).waitFor();
    await page.getByRole("heading", { name: /收件箱/ }).first().waitFor();
    const example = page.getByRole("region", { name: "聚合收件箱示例" });
    await example.getByText("示例", { exact: true }).waitFor();
    assert.equal(await example.getByRole("listitem").count(), 3);
    assert.equal(await example.locator("button, a, [tabindex]").count(), 0);
    await page.screenshot({ path: path.join(f.h.directory, "neuromail-home.png") });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.screenshot({ path: path.join(f.h.directory, "neuromail-mobile.png"), fullPage: true });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const loginBox = await loginButton.boundingBox();
    assert.ok(loginBox.height >= 44 && loginBox.y + loginBox.height < 740);
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.match(await loginButton.getAttribute("class"), /n-button--primary/);
    assert.equal(await page.getByLabel("用户名", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("密码", { exact: true }).count(), 0);

    const panel = page.locator(".auth");
    assert.equal(await panel.getByRole("button").count(), 1);
    assert.equal(await panel.locator("form, input, a").count(), 0);
    assert.doesNotMatch(await panel.innerText(), /原 EasyEmail 账号|找回密码/);
    await loginButton.click();
    await page.getByRole("link", { name: "Cancel login" }).click();
    await page.getByRole("alert").filter({ hasText: "已取消 NAccount 登录授权" }).waitFor();
    assert.equal(page.url(), `${f.h.appOrigin}/`);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal(seenAuthRequests[0].prompt, undefined);
    assert.equal(seenAuthRequests[0].code_challenge_method, "S256");

    await loginButton.click();
    await page.getByRole("link", { name: "Approve NAccount login" }).waitFor();
    await page.evaluate((clientId) => {
      const txKey = `naccount.transaction.${clientId}`;
      const raw = sessionStorage.getItem(txKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        parsed.createdAt = Date.now() - 45 * 60_000;
        sessionStorage.setItem(txKey, JSON.stringify(parsed));
      }
    }, CLIENT_ID);
    await page.getByRole("link", { name: "Approve NAccount login" }).click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(page.url(), `${f.h.appOrigin}/`);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);

    const browserCookies = await context.cookies();
    const session = browserCookies.find((item) => item.name === "__Host-ee_session");
    assert.ok(session);
    assert.equal(session.httpOnly, true);
    assert.equal(session.sameSite, "Strict");

    await navigateWorkbench(page, "账户");
    const securityPanel = page.getByRole("region", { name: "账户", exact: true });
    const identityBar = securityPanel.getByRole("region", { name: "当前登录身份", exact: true });
    await identityBar.getByText(/NAccount · /).waitFor();
    await identityBar.getByText("通过 NAccount 登录", { exact: true }).waitFor();
    await identityBar.getByText("管理员", { exact: true }).waitFor();
    assert.equal(await securityPanel.getByRole("link", { name: "前往 NAccount 账号中心", exact: true }).count(), 0);
    assert.equal(await securityPanel.getByRole("button", { name: "撤销本应用全部会话与 API Key", exact: true }).count(), 0);

    await identityBar.getByRole("button", { name: "退出登录", exact: true }).click();
    await page.getByRole("button", { name: "使用 NAccount 登录", exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "使用 NAccount 登录", exact: true }).waitFor();
    assert.equal(page.url(), `${f.h.appOrigin}/`);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);

    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.screenshot({ path: path.join(f.h.directory, "naccount-login-mobile.png"), fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});

test("Chrome: first NAccount login reaches the workspace, survives reload and reuses the account after logout", { timeout: 60000 }, async () => {
  const f = await naccountFixture({ browser: true });
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route(`${ISSUER}/oauth2/v1/authorize?**`, async route => {
      const params = new URL(route.request().url()).searchParams;
      assert.equal(params.get("code_challenge_method"), "S256");
      const issued = f.issueCode({ sub: "browser-first-login", roles: [], codeChallenge: params.get("code_challenge") });
      const callback = new URL(params.get("redirect_uri"));
      callback.search = new URLSearchParams({ code: issued.code, state: params.get("state"), iss: ISSUER }).toString();
      await route.fulfill({ contentType: "text/html",
        body: `<a href="${callback.href.replaceAll("&", "&amp;")}">Approve new account</a>` });
    });
    const signIn = async () => {
      await page.getByRole("button", { name: "使用 NAccount 登录", exact: true }).click();
      await page.getByRole("link", { name: "Approve new account", exact: true }).click();
      await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();
    };
    await page.goto(f.h.baseUrl.href);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await signIn();
    const currentUser = () => page.evaluate(async () => (await (await fetch("/api/v1/me")).json()).user);
    const user = await currentUser();
    assert.match(user.username, /^na_[a-f0-9]{32}$/);
    const account = page.locator(".workbench-account").getByRole("button", { name: "账户", exact: true });
    assert.equal(await account.innerText(), "N");
    assert.equal(await account.getAttribute("title"), `NAccount · ${user.username.slice(-4)}`);
    assert.ok(!(await account.innerText()).includes(user.username));
    await account.click();
    assert.equal(await page.getByRole("menu").count(), 0);
    const identityRegion = page.getByRole("region", { name: "账户", exact: true }).getByRole("region", { name: "当前登录身份", exact: true });
    await identityRegion.waitFor();
    assert.ok((await identityRegion.innerText()).includes(user.username));
    if (process.env.EASYEMAIL_LAYOUT_SHOTS === "1") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: path.join(f.h.directory, "naccount-account.png") });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    assert.equal(user.isAdmin, false);
    assert.equal(page.url(), `${f.h.appOrigin}/`);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await page.reload();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();
    assert.deepEqual(await currentUser(), user);
    await signOutFromMenu(page);
    await signIn();
    assert.deepEqual(await currentUser(), user);
    assert.equal((await f.h.db.prepare("SELECT count(*) AS n FROM users").first()).n, 1);
    assert.equal((await f.h.db.prepare("SELECT count(*) AS n FROM naccount_owner_bindings").first()).n, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});
