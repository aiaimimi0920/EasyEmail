import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness } from "./runtime-harness.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { confirmAction } from "./confirmation-driver.mjs";

test("Chrome: mobile withdrawal and renewal, desktop review, lost response and a switched session", { timeout: 120000 }, async () => {
  const h = await createHarness({}, true);
  let browser;
  try {
    const user = await h.register("privacy-mobile"), manager = await h.register("privacy-manager"), peer = await h.register("privacy-peer");
    for (const actor of [manager, peer])
      await h.db.prepare("INSERT INTO platform_admins VALUES (?,unixepoch())").bind(actor.id).run();
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
    const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(10000);
    const button = name => page.getByRole("button", { name, exact: true });
    const act = (name, accept = true) => confirmAction(page, () => button(name).click(),
      prompt => accept ? prompt.accept() : prompt.dismiss());
    async function session(actor) {
      const [name, value] = actor.cookie.split("=");
      await page.context().addCookies([{ name, value, domain: h.baseUrl.hostname, path: "/", secure: true, httpOnly: true, sameSite: "Strict" }]);
    }
    async function open(actor) {
      await session(actor);
      await page.goto(h.baseUrl.href);
      await navigateWorkbench(page, actor === user ? "账号安全" : "平台管理");
      if (actor === user) await button("数据与隐私").click();
    }
    let posts = 0;
    await page.route("**/api/v1/account/data-request", async route => {
      if (route.request().method() !== "POST" || ++posts !== 1) return route.continue();
      const accepted = await route.fetch();
      assert.equal(accepted.status(), 202);
      await route.fulfill({ json: { request: { id: accepted.status(), state: "unknown" } } });
    });
    await open(user);
    await act("申请清理 Google 邮件数据", false);
    assert.equal(posts, 0);
    await act("申请清理 Google 邮件数据");
    await page.getByText(/未确认处理结果/).waitFor();
    assert.equal(await button("申请清理 Google 邮件数据").isEnabled(), false);
    await button("刷新申请状态").click();
    await act("撤回申请");
    await page.getByText("已撤回", { exact: true }).waitFor();
    await act("再次申请");
    await button("撤回申请").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await button("已结案记录").click();
    await page.getByText("已撤回", { exact: true }).waitFor();
    assert.equal(await button("再次申请").count(), 0);
    await page.setViewportSize({ width: 1360, height: 920 });
    await open(manager);
    await act("受理申请");
    await act("登记已处理");
    await page.getByText(/需另一位管理员复核/).waitFor();
    assert.equal(await button("复核通过").count(), 0);
    await open(peer);
    await act("复核通过");
    await button("已结案记录").click();
    await page.getByText("已由人工复核：在线副本已清理", { exact: true }).waitFor();
    await open(user);
    await page.getByText("已由人工复核：在线副本已清理", { exact: true }).waitFor();
    await confirmAction(page, () => button("再次申请").click(), async prompt => {
      await session(peer);
      await prompt.accept();
    });
    await page.getByText(/登录账号已变化/).waitFor();
    assert.equal((await h.request("/api/v1/account/data-request", { cookie: peer.cookie })).body.request, null);
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await h.close(); }
});
