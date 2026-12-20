import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { normalSendFixture, smtpInput, SMTP_PASSWORD } from "./normal-send-fixture.mjs";
import { normalReplyFixture } from "./normal-reply-fixture.mjs";
import { normalQueueFixture } from "./normal-queue-fixture.mjs";
import { assetRef } from "./outbox-fixture.mjs";

async function open(t) {
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } }); page.setDefaultTimeout(10000);
  await page.goto(t.h.baseUrl.href); await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD); await page.getByRole("button", { name: "登录", exact: true }).click();
  await navigateWorkbench(page, "普通邮箱");
  const region = page.getByRole("region", { name: "普通邮箱", exact: true });
  await region.getByRole("button", { name: "普通发信邮箱", exact: true }).click();
  const smtp = page.getByRole("region", { name: "普通邮箱 SMTP", exact: true });
  await smtp.getByLabel("SMTP 用户名", { exact: true }).waitFor();
  return { browser, page, region, smtp, send: page.getByRole("region", { name: "普通邮箱发信", exact: true }) };
}

const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });
async function compose(ctx, t, width = 1280) {
  ctx.after(() => t.close());
  await t.configure();
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  ctx.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 844 } }), errors = [], submits = [];
  page.setDefaultTimeout(9000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (request.method() === "POST" && /\/(send|send-jobs)$/.test(request.url())) submits.push(request.headers()["idempotency-key"]);
  });
  ctx.after(() => assert.deepEqual(errors, []));
  await page.goto(t.h.baseUrl.href);
  await field(page, "用户名").fill(t.alice.username); await field(page, "密码").fill(PASSWORD);
  await button(page, "登录").click();
  const send = page.getByRole("region", { name: "普通邮箱发信", exact: true });
  const fill = async () => {
    await button(page, "写信").click();
    await field(send, "收件地址").fill("receiver@example.test");
    await field(send, "普通邮件主题").fill("送达核对");
    await field(send, "普通邮件正文").fill("这份原文不能丢失");
  };
  return { page, send, submits, fill, body: field(send, "普通邮件正文"), save: button(send, "保存普通邮箱云端草稿") };
}

test("rejected mobile reply: recover without resending and save the original thread as a fresh draft", async ctx => {
  const t = await normalReplyFixture(true);
  const source = await t.seed();
  t.mode("final-reject");
  const { page, send, submits, body, save } = await compose(ctx, t, 390);
  await button(page.getByRole("region", { name: "聚合邮件", exact: true }), "Reply acceptance").click();
  await button(page.getByRole("region", { name: "普通邮件详情", exact: true }), "回复").click();
  await body.fill("拒收后保留的回复");
  await button(send, "密送").click();
  await field(send, "密送地址").fill("copy@example.test");
  await button(send, "发送普通邮件").click();
  await send.getByText(/服务器未接受/).waitFor();
  await button(send, "继续编辑").click();
  assert.equal(await body.evaluate(element => document.activeElement === element), true);
  assert.equal(await body.inputValue(), "拒收后保留的回复");
  assert.equal(await field(send, "收件地址").inputValue(), "support@example.test");
  assert.equal(await field(send, "密送地址").inputValue(), "copy@example.test");
  assert.equal(await body.isEnabled(), true);
  await save.click();
  await send.getByText(/已保存到云端 · 版本 1/).waitFor();
  const id = await t.h.db.prepare("SELECT id FROM drafts WHERE state='editing'").first("id");
  const draft = (await t.h.request(`${t.path}/drafts/${id}`, { cookie: t.alice.cookie })).body.draft;
  assert.equal(draft.replyToMessageId, source.id);
  assert.equal(draft.text, "拒收后保留的回复");
  assert.equal(submits.length, 1); assert.equal(t.messages.length, 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("rejected queued draft: only a matching terminal receipt unlocks a separate editable copy", async ctx => {
  const t = await normalQueueFixture(true); t.mode("second-rcpt-reject");
  const { page, send, submits, fill, body, save } = await compose(ctx, t);
  await fill(); await button(send, "抄送").click(); await field(send, "抄送地址").fill("invalid@example.test");
  await button(send, "发送安排").click();
  await field(send, "发送方式").selectOption("queued"); await save.click();
  await send.getByText(/已保存到云端 · 版本 1/).waitFor();
  await button(send, "普通邮件加入队列").click();
  await send.getByText(/已加入发送队列/).first().waitFor();
  assert.equal(await button(send, "继续编辑").count(), 0);
  await t.tick();
  await button(send, "核对原普通邮件入队").click();
  await button(send, "继续编辑").click();
  assert.equal(await field(send, "发送方式").inputValue(), "direct");
  assert.equal(await body.inputValue(), "这份原文不能丢失");
  assert.equal(await field(send, "抄送地址").inputValue(), "invalid@example.test");
  await body.fill("修正后另存"); await save.click();
  await send.getByText(/已保存到云端 · 版本 1/).waitFor();
  assert.deepEqual((await t.h.db.prepare("SELECT state,revision FROM drafts ORDER BY state").all()).results,
    [{ state: "editing", revision: 1 }, { state: "submitted", revision: 2 }]);
  await t.tick(); assert.equal(submits.length, 1); assert.equal(t.opens.length, 1); assert.equal(t.messages.length, 0);
  assert.equal(t.writes.includes("DATA\r\n"), false);
});

test("unknown SMTP outcome stays locked even on mismatched rejection or a later missing receipt", async ctx => {
  const t = await normalSendFixture(true); t.mode("drop-final");
  const { page, send, submits, fill, body } = await compose(ctx, t);
  await fill();
  await page.route(`**${t.path}/send`, async route => {
    const response = await route.fetch(), data = await response.json();
    assert.equal(data.outgoing.state, "unknown");
    await route.fulfill({ response, json: { outgoing: { ...data.outgoing, requestKey: crypto.randomUUID(), state: "rejected" } } });
  });
  await button(send, "发送普通邮件").click();
  await send.getByRole("alert").filter({ hasText: "回执不匹配" }).waitFor();
  const check = button(send, "核对原普通邮件发送");
  await check.click(); await send.getByText(/结果未知，禁止自动重发/).waitFor();
  await page.route(`**${t.path}/outgoing?requestKey=*`, route => route.fulfill({ status: 404, json: { error: { code: "not_found" } } }));
  await check.click(); await send.getByRole("alert").waitFor();
  assert.equal(await button(send, "提交原普通邮件发送").count(), 0);
  assert.equal(await button(send, "继续编辑").count(), 0);
  assert.equal(await body.isDisabled(), true);
  assert.equal(submits.length, 1); assert.equal(t.messages.length, 1);
});

test("rejected history: re-read by key, protect other work and retain expired attachments without dispatch", async ctx => {
  const t = await normalQueueFixture(true); t.mode("final-reject");
  const { page, send, submits, fill, body } = await compose(ctx, t);
  const asset = await t.upload();
  const result = await t.send({ expectedRevision: 1, smtpRevision: 1, to: "receiver@example.test", cc: ["copy@example.test"],
    subject: "早先被拒收", text: "找回之前的正文", attachments: [assetRef(asset)] });
  assert.equal(result.body.outgoing.state, "rejected");
  await t.h.db.prepare("UPDATE outbox_assets SET expires_at=1 WHERE id=?").bind(asset.id).run();
  await navigateWorkbench(page, "普通邮箱");
  const region = page.getByRole("region", { name: "普通邮箱", exact: true });
  await region.getByRole("button", { name: "普通发信邮箱", exact: true }).click();
  await field(send, "收件地址").fill("receiver@example.test");
  await field(send, "普通邮件主题").fill("送达核对");
  await field(send, "普通邮件正文").fill("这份原文不能丢失");
  await button(send, "刷新普通发送记录").click();
  const restore = button(send, "恢复到编辑器");
  await restore.waitFor(); assert.equal(await restore.isDisabled(), true);
  assert.equal(await body.inputValue(), "这份原文不能丢失");
  await page.reload();
  await navigateWorkbench(page, "普通邮箱");
  await region.getByRole("button", { name: "普通发信邮箱", exact: true }).click();
  await button(send, "刷新普通发送记录").click();
  let reads = 0;
  await page.route(`**${t.path}/outgoing?requestKey=*`, async route => {
    assert.equal(route.request().method(), "GET");
    assert.equal(new URL(route.request().url()).searchParams.get("requestKey"), result.body.outgoing.requestKey);
    if (++reads === 1) return route.fulfill({ json: { outgoing: { ...result.body.outgoing, state: "unknown" } } });
    return route.continue();
  });
  await restore.click(); await send.getByRole("alert").waitFor(); assert.equal(await body.inputValue(), "");
  await restore.click(); await send.getByText(/附件不可用/).waitFor();
  assert.equal(await body.inputValue(), "找回之前的正文");
  assert.equal(await field(send, "抄送地址").inputValue(), "copy@example.test");
  assert.equal(await button(send, "发送普通邮件").isDisabled(), true);
  assert.equal(reads, 2); assert.equal(submits.length, 0); assert.equal(t.messages.length, 1);
  assert.equal(await page.evaluate(() => sessionStorage.length + localStorage.length), 0);
});

test("Chrome: SMTP validation is editable, direct send lost-response recovery is read-only and survives navigation", { timeout: 90000 }, async () => {
  const t = await normalSendFixture(true); let ui;
  try {
    ui = await open(t); const { page, smtp, send } = ui; const errors = [], external = [];
    page.on("pageerror", error => errors.push(error.message)); page.on("request", request => { if (!request.url().startsWith(t.h.baseUrl.origin)) external.push(request.url()); });
    await smtp.getByLabel("允许 SMTP 发信", { exact: true }).check(); await smtp.getByRole("button", { name: "保存 SMTP 配置", exact: true }).click();
    await smtp.getByRole("alert").filter({ hasText: "请启用账号并保存可用的 SMTP 凭据或 Google 授权配置" }).waitFor();
    assert.equal(await smtp.getByLabel("SMTP 应用密码", { exact: true }).isEnabled(), true);
    await smtp.getByLabel("SMTP 应用密码", { exact: true }).fill(SMTP_PASSWORD); await smtp.getByRole("button", { name: "保存 SMTP 配置", exact: true }).click();
    await smtp.getByRole("status").filter({ hasText: "SMTP 配置已保存" }).waitFor();
    assert.equal(await smtp.getByLabel("SMTP 应用密码", { exact: true }).inputValue(), "");
    await send.getByLabel("收件地址", { exact: true }).fill("receiver@example.test");
    await send.getByRole("button", { name: "密送", exact: true }).click();
    await send.getByLabel("密送地址", { exact: true }).fill("private@example.test");
    await send.getByLabel("普通邮件主题", { exact: true }).fill("网页普通邮件"); await send.getByLabel("普通邮件正文", { exact: true }).fill("真实浏览器，合成 SMTP");
    const posts = [], gets = []; let once = false;
    await page.route(`**/api/v1/normal-accounts/${t.id}/send`, async route => { posts.push(route.request().headers()["idempotency-key"]); await route.fetch(); await route.abort("failed"); });
    await page.route(`**/api/v1/normal-accounts/${t.id}/outgoing?requestKey=*`, async route => {
      gets.push(route.request().url()); if (!once) { once = true; return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: { code: "rate_limited" } }) }); }
      return route.continue();
    });
    await send.getByRole("button", { name: "发送普通邮件", exact: true }).click(); await send.getByRole("alert").waitFor();
    await navigateWorkbench(page, "联系人");
    await navigateWorkbench(page, "普通邮箱");
    await send.getByRole("button", { name: "核对原普通邮件发送", exact: true }).click(); await send.getByRole("alert").filter({ hasText: "频繁" }).waitFor();
    await send.getByRole("button", { name: "核对原普通邮件发送", exact: true }).click();
    await send.getByRole("status").filter({ hasText: "服务器已接受，投递未确认" }).waitFor();
    assert.equal(posts.length, 1); assert.equal(new Set(gets).size, 1); assert.ok(gets[0].includes(posts[0])); assert.equal(t.messages.length, 1);
    assert.equal(await send.getByRole("button", { name: "发送普通邮件", exact: true }).isDisabled(), true);
    await send.getByRole("button", { name: "刷新普通发送记录", exact: true }).click(); await send.getByText("网页普通邮件", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0); assert.equal((await page.locator("body").textContent()).includes(SMTP_PASSWORD), false);
    await page.screenshot({ path: path.join(t.h.directory, "normal-send-mobile.png"), fullPage: true }); assert.deepEqual(errors, []); assert.deepEqual(external, []);
  } catch (error) { if (ui) console.error(await ui.page.locator("body").ariaSnapshot()); throw error; }
  finally { await ui?.browser.close(); await t.close(); }
});

test("Chrome: stale SMTP configuration has an explicit refresh path and original-key config recovery", { timeout: 90000 }, async () => {
  const t = await normalSendFixture(true); let ui;
  try {
    await t.configure(); ui = await open(t); const { page, smtp } = ui;
    await t.configure({ ...smtpInput, smtpRevision: 1 });
    await smtp.getByRole("button", { name: "保存 SMTP 配置", exact: true }).click(); await smtp.getByRole("alert").filter({ hasText: "已变化" }).waitFor();
    await smtp.getByRole("button", { name: "刷新 SMTP 配置", exact: true }).click();
    await smtp.getByText("SMTP 凭据：已加密保存 · 版本 2", { exact: true }).waitFor();
    const keys = []; let first = true;
    await page.route(`**/api/v1/normal-accounts/${t.id}/smtp`, async route => {
      if (route.request().method() !== "PUT") return route.continue(); keys.push(route.request().headers()["idempotency-key"]);
      if (first) { first = false; await route.fetch(); return route.abort("failed"); } return route.continue();
    });
    await smtp.getByRole("button", { name: "保存 SMTP 配置", exact: true }).click(); await smtp.getByRole("button", { name: "核对原 SMTP 配置", exact: true }).waitFor();
    await navigateWorkbench(page, "联系人");
    await navigateWorkbench(page, "普通邮箱");
    await smtp.getByRole("button", { name: "核对原 SMTP 配置", exact: true }).click();
    await smtp.getByText("SMTP 凭据：已加密保存 · 版本 3", { exact: true }).waitFor();
    assert.equal(keys.length, 2); assert.equal(new Set(keys).size, 1); assert.equal(t.opens.length, 0);
  } catch (error) { if (ui) console.error(await ui.page.locator("body").ariaSnapshot()); throw error; }
  finally { await ui?.browser.close(); await t.close(); }
});
