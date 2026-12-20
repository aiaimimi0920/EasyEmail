import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { normalConversationFixture, normalThreadMail } from "./normal-conversations-fixture.mjs";
import { PASSWORD, seedMailbox } from "./runtime-harness.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const loaded = (root, n) => root.getByText(`已加载 ${n} 封`, { exact: true }).waitFor();

async function open(ctx, viewport, count = 27) {
  const messages = new Map(Array.from({ length: count }, (_, i) =>
    [i + 1, normalThreadMail(`<letter${i}@example.test>`, "", `Letter ${i}`)]));
  const t = await normalConversationFixture({ browser: true, messages });
  ctx.after(() => t.close());
  await t.receiveAll();
  const connections = t.opens.length, errors = [], writes = [];
  const browser = await chromium.launch({
    executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  });
  const page = await browser.newPage({ viewport });
  ctx.after(() => browser.close());
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(t.h.baseUrl.href);
  await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
  await button(page, "登录").click();
  const inbox = page.getByRole("region", { name: "聚合邮件", exact: true });
  const detail = inbox.getByRole("region", { name: "普通邮件详情", exact: true });
  await loaded(inbox, Math.min(25, count));
  page.on("request", request => {
    if (request.method() !== "GET") writes.push(new URL(request.url()).pathname);
    if (!request.url().startsWith(t.h.baseUrl.origin)) errors.push("unexpected external request");
  });
  return { t, page, inbox, detail, assertLocal(changes) {
    assert.equal(t.opens.length, connections);
    assert.deepEqual(writes, Array(changes).fill(`${t.base}/messages/organize`));
    assert.deepEqual(errors, []);
  } };
}

test("reading past the first inbox page keeps the letter, focus and last-page batch scope; archiving closes it", async ctx => {
  const { inbox, detail, assertLocal } = await open(ctx, { width: 1280, height: 900 });
  await button(inbox, "加载更多聚合邮件").click();
  await loaded(inbox, 27);
  const row = inbox.locator(".message-open").last(), subject = await row.getAttribute("aria-label");
  await row.click();
  await button(detail, "加星标").click();
  await loaded(inbox, 27);
  await button(detail, "取消星标").waitFor();
  await detail.getByText("Content " + subject, { exact: false }).waitFor();
  await button(inbox, "返回邮件列表").click();
  await button(inbox, subject).and(inbox.locator(":focus")).waitFor();
  await button(inbox, "选择当前页邮件").click();
  await inbox.getByText("已选择 2 封（最多 50 封）", { exact: true }).waitFor();
  await button(inbox, "清空选择").click();
  await button(inbox, subject).click();
  await button(detail, "归档").click();
  await loaded(inbox, 26);
  assert.equal(await detail.count(), 0);
  assert.equal(await button(inbox, subject).count(), 0);
  assertLocal(2);
});

test("mobile unread filter keeps a star on page two but closes a newly read letter", async ctx => {
  const { page, inbox, detail, assertLocal } = await open(ctx, { width: 390, height: 844 });
  await button(inbox, "更多筛选").click();
  await inbox.getByLabel("阅读状态", { exact: true }).selectOption("false");
  await button(inbox, "应用筛选").click();
  await button(inbox, "加载更多聚合邮件").click();
  await loaded(inbox, 27);
  const row = inbox.locator(".message-open").last(), subject = await row.getAttribute("aria-label");
  await row.click();
  await button(detail, "加星标").click();
  await button(detail, "取消星标").waitFor();
  await button(detail, "标为已读").click();
  await loaded(inbox, 26);
  assert.equal(await button(inbox, subject).count(), 0);
  assert.equal(await detail.count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assertLocal(2);
});

test("one newer arrival cannot displace the last open letter; a detail retry only repeats the failed read", async ctx => {
  const { t, page, inbox, detail, assertLocal } = await open(ctx, { width: 1200, height: 880 }, 25);
  const row = inbox.locator(".message-open").last(), subject = await row.getAttribute("aria-label");
  const reads = [];
  await page.route(`**${t.base}/messages/*`, route => {
    if (route.request().method() !== "GET") return route.continue();
    reads.push(route.request().url());
    return reads.length === 1 ? route.abort("failed") : route.continue();
  });
  await row.click();
  await inbox.getByRole("alert").waitFor();
  await button(inbox, "重新读取邮件").click();
  await detail.getByText("Content " + subject, { exact: false }).waitFor();
  assert.equal(reads.length, 2);
  assert.equal(reads[0], reads[1]);
  const box = await seedMailbox(t.h, t.alice.id, "reading@example.test");
  await t.h.db.prepare(`INSERT INTO messages(id,user_id,mailbox_id,remote_id,fingerprint,sender,recipient,subject,text_body,html_body,attachments,received_at,observed_at)
    VALUES (?,?,?,'arrival','arrival','sender@example.test','reading@example.test','New arrival','','','[]',2100000000,2100000000)`)
    .bind(crypto.randomUUID(), t.alice.id, box).run();
  await button(inbox, "刷新缓存列表").click();
  await loaded(inbox, 26);
  await button(inbox, "New arrival").waitFor();
  await detail.getByText("Content " + subject, { exact: false }).waitFor();
  assertLocal(0);
});

test("a failed deep refresh never publishes partial results or stale batch targets, and recovery stays read-only", async ctx => {
  const { t, page, inbox, detail, assertLocal } = await open(ctx, { width: 1200, height: 880 }, 3);
  const box = await seedMailbox(t.h, t.alice.id, "history@example.test");
  await t.h.db.batch(Array.from({ length: 100 }, (_, i) => {
    const key = "History " + i;
    return t.h.db.prepare(`INSERT INTO messages(id,user_id,mailbox_id,remote_id,fingerprint,sender,recipient,subject,text_body,html_body,attachments,received_at,observed_at)
      VALUES (?,?,?,?,?,'sender@example.test','history@example.test',?,'','','[]',2100000000,2100000000)`)
      .bind(crypto.randomUUID(), t.alice.id, box, key, key, key);
  }));
  const refresh = button(inbox, "刷新缓存列表");
  await refresh.click();
  await loaded(inbox, 25);
  for (const n of [50, 75, 100, 103]) {
    await button(inbox, "加载更多聚合邮件").click();
    await loaded(inbox, n);
  }
  await button(inbox, "Letter 1").click();
  await detail.getByText("Content Letter 1", { exact: false }).waitFor();
  const reads = [];
  await page.route("**/api/v1/messages?**", route => {
    const params = new URL(route.request().url()).searchParams;
    reads.push([params.get("limit"), params.has("cursor")]);
    return reads.length === 2 ? route.abort("failed") : route.continue();
  });
  await refresh.click();
  await inbox.getByRole("alert").waitFor();
  assert.equal(await inbox.locator(".message-open").count(), 0);
  assert.equal(await detail.count(), 0);
  assert.equal(await button(inbox, "选择当前页邮件").isDisabled(), true);
  await refresh.click();
  await loaded(inbox, 103);
  assert.deepEqual(reads, [["100", false], ["25", true], ["100", false], ["25", true]]);
  assert.equal(await detail.count(), 0);
  await button(inbox, "选择当前页邮件").click();
  await inbox.getByText("已选择 3 封（最多 50 封）", { exact: true }).waitFor();
  assertLocal(0);
});
