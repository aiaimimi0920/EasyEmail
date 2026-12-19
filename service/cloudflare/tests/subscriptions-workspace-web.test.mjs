import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { subscriptionsFixture, listMail, listHeaders, sync } from "./subscriptions-fixture.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const region = (page, name) => page.getByRole("region", { name, exact: true });
async function populate(f, groups = false) {
  const messages = Array.from({ length: 28 }, (_, i) => listMail(f.box, i + 1));
  if (groups) messages.push(...Array.from({ length: 26 }, (_, i) => listMail(f.box, i + 29, {
    subscription_headers: listHeaders({ listId: `List${i} <list${i}.example.test>` }),
  })));
  f.f.messages.set(f.box.address, messages);
  for (let p = 1; p <= Math.ceil(messages.length / 10); p++) await sync(f, f.box, p);
}
async function open(f) {
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(10000);
    const external = [], writes = [], errors = [];
    await page.route("**/*", route => {
      if (new URL(route.request().url()).origin === f.h.baseUrl.origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(f.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await button(page, "登录").click(); await button(page, "账户").waitFor();
    page.on("request", request => { if (request.method() !== "GET") writes.push(request.url()); });
    return { browser, page, external, writes, errors };
  } catch (error) { await browser.close(); throw error; }
}
function assertReadOnly(session) {
  assert.deepEqual(session.external, []); assert.deepEqual(session.writes, []); assert.deepEqual(session.errors, []);
}

test("Chrome: subscription members use the shared bounded reader and keyboard return on narrow screens", { timeout: 90000 }, async () => {
  const f = await subscriptionsFixture(true); let session;
  try {
    await populate(f); session = await open(f); const { page } = session;
    await navigateWorkbench(page, "订阅邮件"); await button(page, "查看订阅 Updates").click();
    const members = region(page, "订阅成员");
    await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
    await button(members, "Newsletter 1").click();
    const detail = members.getByRole("article", { name: "邮件详情", exact: true });
    await detail.getByRole("heading", { name: "Newsletter 1", exact: true }).waitFor();
    const listBox = await members.locator(".message-list").boundingBox(), detailBox = await detail.boundingBox();
    await page.screenshot({ path: path.join(f.h.directory, "subscriptions-desktop.png"), fullPage: true });
    assert.ok(detailBox.x >= listBox.x + listBox.width, "Reader must sit beside subscription messages, not below the whole list");
    assert.equal(await button(members, "Newsletter 1").getAttribute("aria-pressed"), "true");
    const metrics = await members.getByTestId("message-list-pane").evaluate(el => ({
      height: el.clientHeight, content: el.scrollHeight, overflow: getComputedStyle(el).overflowY,
    }));
    assert.equal(metrics.overflow, "auto"); assert.ok(metrics.content > metrics.height);
    await page.setViewportSize({ width: 390, height: 844 });
    await button(members, "返回邮件列表").click();
    assert.equal(await button(members, "Newsletter 1").evaluate(el => el === document.activeElement), true);
    await button(members, "Newsletter 1").press("Enter");
    assert.equal(await members.getByTestId("message-reading-pane").evaluate(el => el === document.activeElement), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(f.h.directory, "subscriptions-mobile-reader.png"), fullPage: true });
    await button(members, "返回邮件列表").click(); await button(members, "加载更多订阅邮件").click();
    await members.getByText("已加载 28 封订阅邮件", { exact: true }).waitFor();
    assertReadOnly(session); console.log(`Subscription layout evidence: ${f.h.directory}`);
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: refreshing a later subscription page preserves the exact open group until a complete list excludes it", { timeout: 90000 }, async () => {
  const f = await subscriptionsFixture(true); let session;
  try {
    await populate(f, true); session = await open(f); const { page } = session;
    await navigateWorkbench(page, "订阅邮件"); const list = region(page, "订阅管理"), members = region(page, "订阅成员");
    await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    assert.equal(await button(list, "查看订阅 Updates").count(), 0);
    await button(list, "加载更多订阅").click(); await button(list, "查看订阅 Updates").click();
    await button(members, "Newsletter 1").click();
    const heading = members.getByRole("heading", { name: "Newsletter 1", exact: true });
    await heading.waitFor(); await button(list, "刷新订阅").click();
    await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    await heading.waitFor();
    assert.equal(await members.getByRole("heading", { name: "Updates", exact: true }).count(), 1);
    await button(list, "加载更多订阅").click(); await list.getByText("已加载 27 个订阅", { exact: true }).waitFor();
    await heading.waitFor();
    await page.route("**/api/v1/subscriptions?**", route => route.fulfill({ json: { items: [], nextCursor: null } }));
    await button(list, "刷新订阅").click(); await list.getByText("暂无匹配的订阅", { exact: true }).waitFor();
    await members.waitFor({ state: "detached" });
    await page.unroute("**/api/v1/subscriptions?**");
    await button(list, "刷新订阅").click(); await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    assert.equal(await members.count(), 0, "A removed selection must not reappear on a later refresh");
    assertReadOnly(session);
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: subscription member selection survives partial refresh but closes when the complete result excludes it", { timeout: 90000 }, async () => {
  const f = await subscriptionsFixture(true); let session;
  try {
    await populate(f); session = await open(f); const { page } = session;
    await navigateWorkbench(page, "订阅邮件"); await button(page, "查看订阅 Updates").click();
    const list = region(page, "订阅管理"), members = region(page, "订阅成员");
    await button(members, "加载更多订阅邮件").click(); await button(members, "Newsletter 28").click();
    const detail = members.getByRole("article", { name: "邮件详情", exact: true });
    await detail.getByRole("heading", { name: "Newsletter 28", exact: true }).waitFor();
    await button(list, "刷新订阅").click(); await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
    await detail.getByRole("heading", { name: "Newsletter 28", exact: true }).waitFor();
    let responseMode = "error";
    await page.route("**/api/v1/subscriptions/*/*/messages?**", route => responseMode === "error"
      ? route.fulfill({ status: 503, json: { error: { code: "synthetic_subscription_read_failed" } } })
      : route.fulfill({ json: { items: [], nextCursor: null } }));
    await button(list, "刷新订阅").click();
    await members.getByRole("alert").filter({ hasText: "synthetic_subscription_read_failed" }).waitFor();
    await detail.getByRole("heading", { name: "Newsletter 28", exact: true }).waitFor();
    responseMode = "empty"; await button(list, "刷新订阅").click();
    await members.getByText("暂无匹配的缓存邮件", { exact: true }).waitFor();
    await detail.waitFor({ state: "detached" });
    await page.unroute("**/api/v1/subscriptions/*/*/messages?**");
    await button(list, "刷新订阅").click(); await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
    assert.equal(await detail.count(), 0); assertReadOnly(session);
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: leaving subscriptions cancels group/member first pages and pagination without duplicate or stale reads", { timeout: 120000 }, async () => {
  const f = await subscriptionsFixture(true); let session; const held = [];
  try {
    await populate(f, true); session = await open(f); const { page } = session;
    await page.evaluate(() => {
      const original = window.fetch; window.subscriptionReads = [];
      window.fetch = (input, init) => {
        const url = String(input);
        if (/\/api\/v1\/(?:normal-)?subscriptions[/?]/.test(url)) {
          const entry = { url, aborted: init?.signal?.aborted ?? false }; window.subscriptionReads.push(entry);
          init?.signal?.addEventListener("abort", () => { entry.aborted = true; }, { once: true });
        }
        return original(input, init);
      };
    });
    let hold = "", onHeld;
    const delay = name => { hold = name; return new Promise(resolve => { onHeld = resolve; }); };
    await page.route("**/api/v1/subscriptions**", route => {
      const url = new URL(route.request().url()), cursor = url.searchParams.has("cursor");
      const name = `${url.pathname.endsWith("/messages") ? "members" : "groups"}-${cursor ? "more" : "first"}`;
      if (hold === name) { held.push(route); hold = ""; onHeld(); } else return route.fallback();
    });
    const observed = {};
    async function record(name) {
      const route = held.pop(); assert.ok(route, `Missing delayed ${name}`);
      const url = route.request().url();
      observed[name] = await page.evaluate(url => window.subscriptionReads.filter(r => new URL(r.url, location.href).href === url).at(-1)?.aborted, url);
      await route.fulfill({ json: { items: [], nextCursor: null } });
    }
    let received = delay("groups-first");
    await navigateWorkbench(page, "订阅邮件"); await received;
    await button(page, "聚合收件箱").click(); await record("groups-first");
    await navigateWorkbench(page, "订阅邮件"); const list = region(page, "订阅管理"), members = region(page, "订阅成员");
    await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    received = delay("groups-more");
    await button(list, "加载更多订阅").evaluate(el => { el.click(); el.click(); }); await received;
    await button(page, "聚合收件箱").click(); await record("groups-more");
    assert.equal(await page.evaluate(() => window.subscriptionReads.filter(r => /\/subscriptions\?/.test(r.url) && r.url.includes("cursor=")).length), 1);
    await navigateWorkbench(page, "订阅邮件"); await button(list, "加载更多订阅").click();
    received = delay("members-first"); await button(list, "查看订阅 Updates").click(); await received;
    await button(members, "关闭订阅").click(); await record("members-first");
    await button(list, "查看订阅 Updates").click(); await button(members, "加载更多订阅邮件").waitFor();
    received = delay("members-more"); await button(members, "加载更多订阅邮件").click(); await received;
    await button(page, "聚合收件箱").click(); await record("members-more");
    await writeFile(path.join(f.h.directory, "subscription-cancellation.json"), JSON.stringify(observed, null, 2));
    console.log(`Subscription cancellation evidence: ${f.h.directory}; ${JSON.stringify(observed)}`);
    assert.deepEqual(observed, { "groups-first": true, "groups-more": true, "members-first": true, "members-more": true });
    await navigateWorkbench(page, "订阅邮件"); await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
    assert.equal(await members.getByRole("alert").count(), 0);
    assertReadOnly(session);
  } finally { for (const route of held) await route.abort().catch(() => {}); await session?.browser.close(); await f.close(); }
});
