import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, PASSWORD, seedMailbox } from "./runtime-harness.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { signOutFromMenu } from "./account-menu-driver.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });

async function setup(t) {
  const h = await createHarness({}, true);
  t.after(() => h.close());
  const alice = await h.register("tab-alice"), bob = await h.register("tab-bob");
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
    ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const context = await browser.newContext();
  context.setDefaultTimeout(10000);
  const errors = [];
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  async function session(actor) {
    const [name, value] = actor.cookie.split("=");
    await context.addCookies([{ name, value, domain: h.baseUrl.hostname, path: "/", secure: true, httpOnly: true, sameSite: "Strict" }]);
  }
  async function open() {
    const page = await context.newPage();
    await page.goto(h.baseUrl.href);
    return page;
  }
  return { h, alice, bob, open, session };
}

async function login(page, actor) {
  await page.getByLabel("用户名", { exact: true }).fill(actor.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
  await button(page, "登录").click();
  await button(page, "账户").waitFor();
}

test("Chrome: an unannounced Cookie switch rejects a stale form before it writes to the other account", { timeout: 60000 }, async t => {
  const { h, alice, bob, open, session } = await setup(t);
  await session(alice);
  const page = await open();
  await navigateWorkbench(page, "API Key");
  await button(page, "新建密钥").click();
  const dialog = page.getByRole("dialog", { name: "新建密钥", exact: true });
  await dialog.getByLabel("名称", { exact: true }).fill("stale");
  await session(bob);
  const response = page.waitForResponse(r => r.url().endsWith("/api/v1/api-keys") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "创建", exact: true }).click();
  const result = await response;
  for (const actor of [alice, bob])
    assert.deepEqual((await h.request("/api/v1/api-keys", { cookie: actor.cookie })).body.items.map(x => x.name), []);
  assert.equal(result.status(), 409);
  assert.equal(result.request().headers()["x-expected-user"], alice.id);
  await page.getByText(/登录账号已变化/).waitFor();
  assert.equal(await button(page, "账户").count(), 0);
  assert.equal(await page.getByTestId("new-key").count(), 0);
  await button(page, "重新加载页面").click();
  await page.getByTitle(bob.username, { exact: true }).waitFor();
});

test("Chrome: login in another tab dismisses private views and confirmations; logout locks other tabs", { timeout: 80000 }, async t => {
  const { alice, bob, open } = await setup(t);
  const a = await open(), b = await open();
  await button(b, "登录").waitFor();
  await login(a, alice);
  await navigateWorkbench(a, "账户");
  await button(a, "数据与隐私").click();
  await button(a, "申请清理 Google 邮件数据").click();
  await a.getByRole("alertdialog").waitFor();
  await login(b, bob);
  await a.getByText(/登录账号已变化/).waitFor();
  assert.equal(await a.getByRole("alertdialog").count(), 0);
  assert.equal(await a.getByTitle(alice.username).count(), 0);
  const c = await open();
  await c.getByTitle(bob.username).waitFor();
  await signOutFromMenu(b);
  await button(b, "登录").waitFor();
  await c.getByText(/登录已失效/).waitFor();
  assert.equal(await c.getByTitle(bob.username).count(), 0);
  assert.equal(await c.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

test("Chrome: mobile resume checks ownership, keeps mail on service outage, then removes the private reader on change", { timeout: 60000 }, async t => {
  const { h, alice, bob, open, session } = await setup(t);
  const box = await seedMailbox(h, alice.id, "reader@example.test");
  await h.db.prepare(`INSERT INTO messages(id,user_id,mailbox_id,remote_id,fingerprint,sender,recipient,subject,text_body,html_body,attachments,received_at,observed_at)
    VALUES (?,?,?,'1','1','sender@example.test','reader@example.test','Fixture mail','Private reader content','','[]',1700000000,1700000000)`)
    .bind(crypto.randomUUID(), alice.id, box).run();
  await session(alice);
  const page = await open();
  await page.setViewportSize({ width: 360, height: 780 });
  await button(page, "Fixture mail").click();
  const body = page.getByText("Private reader content", { exact: true });
  await body.waitFor();
  const resume = () => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await page.route("**/api/v1/me", r => r.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } }), { times: 1 });
  const ping = page.waitForResponse(r => r.url().endsWith("/api/v1/me") && r.status() === 503);
  await resume();
  assert.equal((await ping).request().headers()["x-expected-user"], alice.id);
  await body.waitFor();
  await session(bob);
  await resume();
  await page.getByText(/登录账号已变化/).waitFor();
  assert.equal(await body.count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("Chrome: WorkBuddy provider 401 is not logout, binary downloads use the same session and cannot follow another Cookie", { timeout: 60000 }, async t => {
  const { alice, bob, open, session } = await setup(t);
  await session(alice);
  const page = await open();
  const id = crypto.randomUUID(), root = `**/api/v1/workbuddy/accounts/${id}/messages`;
  const message = { messageId: "m", subject: "Example", isRead: true, from: "sender@example.test", to: [],
    plainText: "hello", sanitizedHtml: "", attachments: [{ attachmentId: "a", filename: "example.txt", size: 2 }] };
  await page.route("**/api/v1/workbuddy/accounts", r => r.fulfill({ json: { items: [
    { id, emailAddress: "test@example.test", dailyQuota: { hasQuota: false } },
  ] } }));
  await page.route(root + "?**", r => r.fulfill({ json: { items: [message] } }));
  await page.route(root + "/m", r => r.fulfill({ json: { message } }));
  await navigateWorkbench(page, "WorkBuddy 邮箱");
  await button(page, "Example").click();
  const attachment = page.getByRole("button", { name: /下载附件：example.txt/ });
  const path = root + "/m/attachments/a";
  await page.route(path, r => r.fulfill({ status: 401, json: { error: { code: "workbuddy_auth_required" } } }), { times: 1 });
  await attachment.click();
  await page.getByText(/WorkBuddy 登录授权已失效/).waitFor();
  await page.route(path, r => r.fulfill({ contentType: "text/plain", body: "ok",
    headers: { "content-disposition": 'attachment; filename="example.txt"' } }), { times: 1 });
  const download = page.waitForEvent("download");
  await attachment.click();
  assert.equal((await download).suggestedFilename(), "example.txt");
  await session(bob);
  const request = page.waitForRequest(path);
  await attachment.click();
  assert.equal((await request).headers()["x-expected-user"], alice.id);
  await page.getByText(/登录账号已变化/).waitFor();
  assert.equal(await attachment.count(), 0);
});
