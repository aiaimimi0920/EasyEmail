import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { chromium } from "playwright-core";
import { normalQueueFixture } from "./normal-queue-fixture.mjs";
import { normalReplyFixture, replyRaw } from "./normal-reply-fixture.mjs";
import { googleFixture, EMAIL } from "./google-oauth-fixture.mjs";
import { SMTP_PASSWORD } from "./normal-send-fixture.mjs";
import { queueFixture } from "./queue-fixture.mjs";
import { sendCalls } from "./send-fixture.mjs";
import { PASSWORD } from "./runtime-harness.mjs";
import { signOutFromMenu } from "./account-menu-driver.mjs";
import { confirmAction } from "./confirmation-driver.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });
const region = (page, name) => page.getByRole("region", { name, exact: true });
const compose = page => button(page, "写信与发送记录").click();
const personal = page => region(page, "普通邮箱发信");
const identity = page => field(page, "发件身份");

async function open(ctx, t) {
  ctx.after(() => t.close());
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  ctx.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(7500);
  await page.goto(t.h.baseUrl.href);
  await field(page, "用户名").fill(t.alice.username); await field(page, "密码").fill(PASSWORD);
  await button(page, "登录").click();
  ctx.after(() => assert.deepEqual(errors, []));
  return page;
}

async function fill(editor, normal) {
  await field(editor, "收件地址").fill("receiver@example.test");
  await field(editor, normal ? "普通邮件主题" : "邮件主题").fill("周五见面");
  await field(editor, normal ? "普通邮件正文" : "纯文本正文").fill("下午三点，老地方见。");
}

test("main compose uses the only personal identity, keeps text across views and does not send on Enter", async ctx => {
  const t = await normalQueueFixture(true); await t.configure();
  const page = await open(ctx, t), editor = personal(page);
  await compose(page); await fill(editor, true);
  assert.equal(await identity(page).inputValue(), t.id);
  assert.equal(await region(page, "普通邮箱收件").count(), 0);
  assert.equal(await button(page, "保存 SMTP 配置").isVisible(), false);
  await field(editor, "普通邮件主题").press("Enter");
  await button(page, "聚合收件箱").click(); await compose(page);
  assert.equal(await field(editor, "普通邮件正文").inputValue(), "下午三点，老地方见。");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const box = await field(editor, "普通邮件正文").boundingBox();
    assert.ok(box.y > 0 && box.y < 720, JSON.stringify(box));
    for (const name of ["发送普通邮件", "保存普通邮箱云端草稿"]) {
      const action = await button(editor, name).boundingBox();
      assert.ok(action.y > box.y && action.y + action.height <= 844, JSON.stringify(action));
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    if (process.env.EASYEMAIL_LAYOUT_SHOTS) {
      const file = path.join(t.h.directory, `compose-${width}.png`);
      await page.screenshot({ path: file }); console.log("Compose evidence:", file);
    }
  }
  assert.equal(t.opens.length, 0);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

for (const normal of [true, false]) test(`oversized UTF-8 mail stays editable before saving, sending or queueing (${normal ? "personal" : "platform"})`, async ctx => {
  const t = normal ? await normalQueueFixture(true) : await queueFixture({ browser: true });
  if (normal) await t.configure();
  const page = await open(ctx, t), writes = [];
  await compose(page);
  const editor = normal ? personal(page) : region(page, "写信");
  if (!normal) await field(editor, "发件邮箱").selectOption(t.box.id);
  await fill(editor, normal);
  const body = field(editor, normal ? "普通邮件正文" : "纯文本正文");
  const save = button(editor, normal ? "保存普通邮箱云端草稿" : "保存云端草稿");
  const large = "长邮件".repeat(930);
  await body.fill(large);
  page.on("request", r => {
    if (["PUT", "POST"].includes(r.method()) && /\/(drafts\/[^/]+|send|outgoing|send-jobs)$/.test(r.url())) writes.push(r.method());
  });
  async function submit(queue) {
    if (!normal) await editor.getByRole("checkbox", { name: /我已核对收件地址/ }).check();
    await button(editor, normal ? (queue ? "普通邮件加入队列" : "发送普通邮件") : (queue ? "确认加入队列" : "确认发送")).click();
  }
  await submit(false);
  await editor.getByRole("alert").waitFor();
  assert.equal(await body.isEditable(), true);
  assert.deepEqual(writes, []);
  await editor.getByText(/超过 8 KiB 上限 \d+ 字节/).waitFor();
  await field(editor, "发送方式").selectOption("queued");
  await submit(true);
  assert.equal(await body.inputValue(), large);
  await save.click();
  await editor.getByText(/草稿超过 8 KiB 上限/).waitFor();
  assert.deepEqual(writes, []);
  assert.equal(await body.isEditable(), true);
  await body.fill("修改后保留的正文");
  await field(editor, "收件地址").fill("receiver@invalid");
  await submit(true);
  await editor.getByText(/请检查收件、抄送和密送地址/).waitFor();
  assert.deepEqual(writes, []);
  await field(editor, "收件地址").fill("receiver@example.test");
  await save.click();
  await editor.getByRole("status").filter({ hasText: "已保存到云端" }).waitFor();
  assert.deepEqual(writes, ["PUT"]);
  assert.equal(await body.inputValue(), "修改后保留的正文");
  assert.equal(await editor.getByRole("alert").count(), 0);
});

test("polish is bound to the exact personal draft and never overwrites later edits or sends mail", async ctx => {
  const t = await normalQueueFixture(true); await t.configure();
  const page = await open(ctx, t), editor = personal(page);
  const destination = "https://model.example.test/v1", calls = [];
  await page.route("**/api/v1/ai/config", route => route.fulfill({ json: {
    config: { revision: 3, analysisDestination: destination },
  } }));
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route("**/api/v1/ai/analyze", async route => {
    calls.push(route.request().postDataJSON());
    const index = calls.length;
    if (index === 1) await waiting;
    const polishedText = index === 4 ? "联系 [REDACTED_EMAIL]" : index === 5 ? "长".repeat(6001) : "建议 " + index;
    return route.fulfill({ json: { result: { kind: "polish", polishedText } } });
  });
  await compose(page); await fill(editor, true);
  const body = field(editor, "普通邮件正文"), subject = field(editor, "普通邮件主题");
  await editor.getByText("AI 润色", { exact: true }).click();
  const consent = editor.getByRole("checkbox", { name: /确认将当前草稿/ });
  const apply = button(editor, "应用润色文本到草稿");
  async function polish() {
    await consent.check();
    await button(editor, "生成润色建议").click();
    await button(page.getByRole("alertdialog").filter({ hasText: destination }), "确认").click();
  }
  try {
    await Promise.all([page.waitForRequest("**/api/v1/ai/analyze"), polish()]);
    await body.fill("我刚写的新正文");
    assert.equal(await consent.isChecked(), false);
  } finally { release(); }
  await polish();
  await editor.getByText("建议 2", { exact: true }).waitFor();
  assert.equal(await body.inputValue(), "我刚写的新正文");
  await subject.fill("换了主题");
  assert.equal(await apply.count(), 0);
  assert.equal(await consent.isChecked(), false);
  await polish(); await apply.click();
  assert.equal(await body.inputValue(), "建议 3");
  assert.equal(await apply.count(), 0);
  assert.equal(await consent.isChecked(), false);
  assert.deepEqual(calls.map(c => c.text), ["下午三点，老地方见。", "我刚写的新正文", "我刚写的新正文"]);
  await polish();
  await editor.getByText(/建议含脱敏标记/).waitFor();
  assert.equal(await apply.count(), 0);
  await polish();
  await editor.getByText(/建议超过正文长度限制/).waitFor();
  assert.equal(await apply.count(), 0);
  assert.equal(await body.inputValue(), "建议 3");
  assert.ok(calls.every(c => Object.keys(c).sort().join() === "consentConfirmed,destination,expectedRevision,task,text"));
  assert.ok(calls.every(c => c.destination === destination && c.expectedRevision === 3 && c.consentConfirmed === true));
  assert.equal(t.opens.length, 0);
});

test("compose does not silently enable outgoing service or require IMAP endpoint discovery", async ctx => {
  const t = await normalQueueFixture(true), page = await open(ctx, t), writes = [];
  await page.route("**/normal-accounts/endpoints", route => route.fulfill({ status: 503 }));
  page.on("request", r => { if (r.method() === "PUT" && r.url().endsWith("/smtp")) writes.push(r.url()); });
  await compose(page); await page.getByText(/尚未开启发信/).waitFor();
  assert.equal(await button(personal(page), "发送普通邮件").isDisabled(), true);
  await button(page, "设置发信").click();
  assert.equal(await field(page, "允许 SMTP 发信").isChecked(), false);
  assert.deepEqual(writes, []); assert.equal(t.opens.length, 0);
  await fill(personal(page), true);
  await field(page, "SMTP 应用密码").fill(SMTP_PASSWORD); await field(page, "允许 SMTP 发信").check();
  await button(page, "保存 SMTP 配置").click();
  await page.getByText("SMTP 配置已保存").waitFor();
  assert.equal(await button(personal(page), "发送普通邮件").isEnabled(), true);
  assert.equal(await field(personal(page), "普通邮件正文").inputValue(), "下午三点，老地方见。");
  assert.equal(writes.length, 1); assert.equal(t.opens.length, 0);
});

test("directory failure is retryable; multiple identities stay separate and unsaved content survives platform mode", async ctx => {
  const t = await normalQueueFixture(true); await t.configure();
  const other = crypto.randomUUID();
  const created = await t.h.request(`/api/v1/normal-accounts/${other}`, { cookie: t.alice.cookie, method: "PUT",
    headers: { "idempotency-key": crypto.randomUUID() }, body: { expectedRevision: 0, emailAddress: "second@example.test",
      displayName: "Second", endpointId: "example", username: "Second", password: "Synthetic-second-password", enabled: true } });
  assert.equal(created.status, 201);
  const page = await open(ctx, t), editor = personal(page);
  await page.route("**/api/v1/normal-accounts", route => route.fulfill({ status: 503 }));
  await compose(page); await button(page, "重试读取邮箱").waitFor();
  assert.equal(await region(page, "写信").count(), 0);
  await page.unroute("**/api/v1/normal-accounts"); await button(page, "重试读取邮箱").click();
  await identity(page).locator(`option[value="${t.id}"]`).waitFor({ state: "attached" });
  assert.equal(await identity(page).inputValue(), "");
  await identity(page).selectOption(t.id); await fill(editor, true);
  assert.equal(await identity(page).locator(`option[value="${other}"]`).isDisabled(), true);
  await identity(page).selectOption("platform");
  assert.equal(await field(region(page, "写信"), "纯文本正文").inputValue(), "");
  await identity(page).selectOption(t.id);
  assert.equal(await field(editor, "普通邮件正文").inputValue(), "下午三点，老地方见。");
  await button(editor, "保存普通邮箱云端草稿").click();
  await editor.getByRole("status").filter({ hasText: "已保存到云端" }).waitFor();
  await identity(page).selectOption(other);
  assert.equal(await field(editor, "普通邮件正文").inputValue(), "");
  assert.equal(t.opens.length, 0);
});

for (const endpoint of ["smtp-endpoints", "smtp"]) test(`synthetic Gmail: a failed ${endpoint} read does not block drafting a reply before explicit setup`, async ctx => {
  const t = await googleFixture(true, true), page = await open(ctx, t);
  await t.authorize();
  const firstSetup = endpoint === "smtp-endpoints";
  if (firstSetup) await page.setViewportSize({ width: 390, height: 844 });
  else {
    const saved = await t.h.request(t.path + "/smtp", { method: "PUT", cookie: t.alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: { expectedRevision: 2, smtpRevision: 0, endpointId: "google", username: EMAIL, enabled: true } });
    assert.equal(saved.status, 200);
  }
  t.mailMode("imap", { read: { messages: new Map([[1, Buffer.from(replyRaw())]]), uidNext: 2 } });
  const writes = [], sends = [], failing = firstSetup ? "**/normal-accounts/smtp-endpoints" : "**" + t.path + "/smtp";
  await page.route(failing, route => route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } }));
  page.on("request", r => {
    if (r.method() === "PUT" && r.url().endsWith(t.path + "/smtp")) writes.push(r.postDataJSON());
    if (r.method() === "POST" && /\/(send|send-jobs)$/.test(r.url())) sends.push(r.postDataJSON());
  });
  await page.reload(); await button(page, "邮箱管理").click(); await button(page, EMAIL).click();
  await button(page, "同步普通邮箱").click(); await button(page, "Reply acceptance").waitFor();
  await button(page, "打开聚合收件箱").click();
  await button(region(page, "聚合邮件"), "Reply acceptance").click();
  await button(region(page, "普通邮件详情"), "回复").click();
  const editor = personal(page), text = field(editor, "普通邮件正文");
  await editor.waitFor(); await button(page, "刷新 SMTP 配置").waitFor();
  await page.getByRole("alert").filter({ hasText: "仍可编辑和保存草稿" }).waitFor();
  assert.equal(await text.isEnabled(), true);
  assert.equal(await button(editor, "发送普通邮件").isDisabled(), true);
  await text.fill("Reply held for setup");
  await button(editor, "保存普通邮箱云端草稿").click();
  await editor.getByText(/已保存到云端 · 版本 1/).waitFor();
  assert.deepEqual(writes, []); assert.deepEqual(sends, []); assert.deepEqual(t.opens.map(s => s.address.port), [993]);
  await page.unroute(failing); await button(page, "刷新 SMTP 配置").click();
  if (firstSetup) {
    await button(page, "设置发信").click();
    assert.equal(await field(page, "允许 SMTP 发信").isChecked(), false);
    await field(page, "允许 SMTP 发信").check(); await button(page, "保存 SMTP 配置").click();
    await page.getByText("SMTP 配置已保存").waitFor();
    assert.equal(writes[0].enabled, true);
  }
  await button(editor, "发送普通邮件").and(page.locator(":enabled")).waitFor();
  assert.equal(writes.length, firstSetup ? 1 : 0); assert.deepEqual(sends, []);
  assert.equal(await identity(page).inputValue(), t.id);
  assert.equal(await field(editor, "收件地址").inputValue(), "support@example.test");
  assert.equal(await field(editor, "普通邮件主题").inputValue(), "Re: Reply acceptance");
  assert.equal(await text.inputValue(), "Reply held for setup");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await button(editor, "发送普通邮件").click();
  await editor.getByRole("status").filter({ hasText: "服务器已接受" }).waitFor();
  assert.equal(sends.length, 1); assert.ok(sends[0].draftId && sends[0].replyToMessageId);
  assert.deepEqual(t.opens.map(s => s.address.port), [993, 465]);
  const smtp = [...t.sessions.values()].at(-1).peer.calls.map(c => c.text);
  assert.equal(smtp.filter(line => line === "DATA\r\n").length, 1);
  assert.ok(smtp.some(line => line.includes("In-Reply-To: <original@example.test>")));
  assert.ok(smtp.some(line => line.includes("RCPT TO:<support@example.test>")));
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

for (const mobile of [false, true]) test(`synthetic Gmail: recent-only IMAP sync opens the newest message and submits one threaded SMTP reply before history finishes (${mobile ? "mobile" : "desktop"})`, async ctx => {
  const t = await googleFixture(true, true);
  const page = await open(ctx, t);
  await t.authorize();
  const configured = await t.h.request(t.path + "/smtp", { method: "PUT", cookie: t.alice.cookie,
    headers: { "idempotency-key": crypto.randomUUID() },
    body: { expectedRevision: 2, smtpRevision: 0, endpointId: "google", username: EMAIL, enabled: true } });
  assert.equal(configured.status, 200);
  const messages = new Map([1, 200, 300, 90001].map(uid => [uid, Buffer.from(replyRaw()
    .replace("Reply acceptance", "Arrival " + uid).replace("original@", "original-" + uid + "@"))]));
  t.mailMode("imap", { read: { messages, uidNext: 90002 } });
  if (mobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await button(page, "邮箱管理").click(); await button(page, EMAIL).click();
  assert.equal(t.opens.length, 0);
  await button(page, "同步普通邮箱").click();
  await page.getByRole("status").filter({ hasText: "本批保存 3 封" }).waitFor();
  await button(page, "打开聚合收件箱").click();
  const inbox = region(page, "聚合邮件");
  await button(inbox, "Arrival 90001").click();
  assert.equal(await button(inbox, "Arrival 1").count(), 0);
  const detail = region(page, "普通邮件详情");
  await detail.getByTestId("mail-body").filter({ hasText: "Original message" }).waitFor();
  const gate = Promise.withResolvers(), captured = Promise.withResolvers(), done = Promise.withResolvers();
  await page.route("**/messages/*/reply", async route => {
    const response = await route.fetch();
    captured.resolve(); await gate.promise;
    try { await route.fulfill({ response }); } finally { done.resolve(); }
  }, { times: 1 });
  try {
    await button(detail, "回复").click(); await captured.promise;
    if (mobile) await button(inbox, "返回邮件列表").click();
    await button(inbox, "Arrival 300").click();
    await detail.getByTestId("mail-body").filter({ hasText: "Original message" }).waitFor();
    await button(detail, "回复").and(page.locator(":enabled")).waitFor();
  } finally { gate.resolve(); }
  await done.promise;
  assert.equal(await button(page, "聚合收件箱").getAttribute("aria-pressed"), "true");
  assert.equal(await personal(page).count(), 0);
  if (mobile) await button(inbox, "返回邮件列表").click();
  await button(inbox, "Arrival 90001").click();
  await button(detail, "回复").click();
  const editor = personal(page); await editor.waitFor();
  assert.equal(await identity(page).inputValue(), t.id);
  assert.equal(await field(editor, "收件地址").inputValue(), "support@example.test");
  assert.equal(await field(editor, "普通邮件主题").inputValue(), "Re: Arrival 90001");
  await field(editor, "普通邮件正文").fill("synthetic response");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(t.opens.map(s => s.address.port), [993]);
  await button(editor, "发送普通邮件").click();
  await editor.getByRole("status").filter({ hasText: "服务器已接受" }).waitFor();
  assert.deepEqual(t.opens.map(s => s.address.port), [993, 465]);
  const [imap, smtp] = [...t.sessions.values()].map(s => s.peer);
  for (const peer of [imap, smtp]) assert.deepEqual(peer.credentials.map(c => c.method), ["XOAUTH2"]);
  const writes = smtp.calls.map(c => c.text);
  assert.equal(writes.filter(text => text === "DATA\r\n").length, 1);
  assert.ok(writes.some(text => text.includes("In-Reply-To: <original-90001@example.test>")));
  assert.ok(writes.some(text => text.includes("RCPT TO:<support@example.test>")));
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

for (const normal of [true, false]) test(`sign out protects unsaved ${normal ? "personal" : "platform"} mail even outside the editor`, async ctx => {
  const t = normal ? await normalQueueFixture(true) : await queueFixture({ browser: true });
  if (normal) await t.configure();
  const page = await open(ctx, t), editor = normal ? personal(page) : region(page, "写信");
  const logouts = [];
  page.on("request", r => { if (r.url().endsWith("/auth/logout")) logouts.push(r.method()); });
  await compose(page);
  if (!normal) await field(editor, "发件邮箱").selectOption(t.box.id);
  await fill(editor, normal);
  await button(page, "聚合收件箱").click();
  await confirmAction(page, () => signOutFromMenu(page), d => {
    assert.match(d.message(), /未保存/); d.dismiss();
  });
  assert.deepEqual(logouts, []);
  await compose(page);
  assert.equal(await field(editor, normal ? "普通邮件正文" : "纯文本正文").inputValue(), "下午三点，老地方见。");
  if (normal) {
    await page.route("**/auth/logout", route => route.abort("failed"), { times: 1 });
    await confirmAction(page, () => signOutFromMenu(page), d => d.accept());
    await page.getByRole("alert").filter({ hasText: "未确认退出登录" }).waitFor();
    assert.deepEqual(logouts, ["POST"]);
    await compose(page);
    assert.equal(await field(editor, "普通邮件正文").inputValue(), "下午三点，老地方见。");
    await confirmAction(page, () => signOutFromMenu(page), d => d.accept());
  } else {
    await button(editor, "保存云端草稿").click();
    await editor.getByRole("status").filter({ hasText: "已保存到云端" }).waitFor();
    await signOutFromMenu(page);
  }
  await button(page, "登录").waitFor();
  assert.deepEqual(logouts, normal ? ["POST", "POST"] : ["POST"]);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
});

test("unified inbox reply arrives in main compose, sends once from the source with threading", async ctx => {
  const t = await normalReplyFixture(true); await t.configure(); await t.seed();
  const page = await open(ctx, t), editor = personal(page);
  await button(region(page, "聚合邮件"), "Reply acceptance").click();
  await button(region(page, "普通邮件详情"), "回复").click();
  await editor.waitFor();
  assert.equal(await identity(page).inputValue(), t.id);
  assert.equal(await field(editor, "收件地址").inputValue(), "support@example.test");
  assert.equal(await field(editor, "普通邮件主题").inputValue(), "Re: Reply acceptance");
  await field(editor, "普通邮件正文").fill("已确认");
  assert.equal(t.opens.length, 0); await button(editor, "发送普通邮件").click();
  await editor.getByRole("status").filter({ hasText: "服务器已接受" }).waitFor();
  assert.equal(t.messages.length, 1); assert.match(t.messages[0], /In-Reply-To: <original@example.test>/);
  await button(editor, "另起普通邮件").click();
  await field(editor, "普通邮件正文").and(page.locator(":enabled")).waitFor();
  assert.equal(await field(editor, "收件地址").inputValue(), "");
  assert.equal(t.messages.length, 1);
});

for (const normal of [false, true]) test(`saved ${normal ? "personal" : "platform"} draft can be edited as a fresh copy only after confirmed cancellation`, async ctx => {
  const t = normal ? await normalQueueFixture(true) : await queueFixture({ browser: true });
  if (normal) await t.configure();
  const page = await open(ctx, t), editor = normal ? personal(page) : region(page, "写信");
  await compose(page);
  if (!normal) await field(editor, "发件邮箱").selectOption(t.box.id);
  await fill(editor, normal);
  const save = button(editor, normal ? "保存普通邮箱云端草稿" : "保存云端草稿");
  const text = field(editor, normal ? "普通邮件正文" : "纯文本正文");
  await field(editor, "发送方式").selectOption("undo-20s");
  await save.click(); await editor.getByRole("status").filter({ hasText: "已保存到云端 · 版本 1" }).waitFor();
  if (!normal) await field(editor, "我已核对收件地址和内容，确认提交一次发送").check();
  await button(editor, normal ? "普通邮件加入队列" : "确认加入队列").click();
  const undo = editor.getByRole("button", { name: /^撤回发送 / });
  const keys = [];
  await page.route("**/send-jobs/*/cancel", async route => {
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length > 1) return route.continue();
    const response = await route.fetch(), data = await response.json();
    await route.fulfill({ response, json: { ...data, job: { ...data.job, id: crypto.randomUUID() } } });
  });
  await undo.click(); await editor.getByRole("alert").filter({ hasText: "未确认撤回" }).waitFor();
  assert.equal(await text.isDisabled(), true);
  await undo.click(); await editor.getByRole("status").filter({ hasText: "已撤回" }).waitFor();
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  assert.equal(await text.inputValue(), "下午三点，老地方见。");
  await text.fill("下午四点再见。"); await save.click();
  await editor.getByRole("status").filter({ hasText: "已保存到云端 · 版本 1" }).waitFor();
  assert.deepEqual((await t.h.db.prepare("SELECT state FROM drafts ORDER BY state").all()).results, [{ state: "editing" }, { state: "submitted" }]);
  assert.equal(await t.h.db.prepare(`SELECT state FROM ${normal ? "normal_send_jobs" : "send_jobs"}`).first("state"), "cancelled");
  await t.tick(); assert.equal(normal ? t.opens.length : sendCalls(t.f).length, 0);
});

test("a stale queued status cannot re-lock the editor after a simultaneous successful undo", async ctx => {
  const t = await normalQueueFixture(true); await t.configure();
  const page = await open(ctx, t), editor = personal(page);
  await compose(page); await fill(editor, true);
  await field(editor, "发送方式").selectOption("undo-20s");
  await button(editor, "普通邮件加入队列").click();
  const undo = editor.getByRole("button", { name: /^撤回发送 / });
  await undo.waitFor();
  const captured = Promise.withResolvers(), release = Promise.withResolvers();
  await page.route(`**${t.root}?requestKey=*`, async route => {
    const response = await route.fetch();
    captured.resolve(); await release.promise;
    await route.fulfill({ response });
  });
  try {
    await button(editor, "核对原普通邮件入队").click(); await captured.promise;
    await undo.click(); await editor.getByRole("status").filter({ hasText: "已撤回" }).waitFor();
  } finally { release.resolve(); }
  await field(editor, "普通邮件正文").and(page.locator(":enabled")).waitFor();
  assert.equal(await editor.getByRole("status").filter({ hasText: "已加入发送队列" }).count(), 0);
  assert.equal(t.opens.length, 0);
});

test("opening a platform draft resets its send schedule, saving the current one preserves it", async ctx => {
  const t = await queueFixture({ browser: true }), page = await open(ctx, t);
  await compose(page); const editor = region(page, "写信");
  await field(editor, "发件邮箱").selectOption(t.box.id); await fill(editor, false);
  await field(editor, "发送方式").selectOption("scheduled");
  await button(editor, "保存云端草稿").click();
  await editor.getByRole("status").filter({ hasText: "已保存到云端" }).waitFor();
  assert.equal(await field(editor, "发送方式").inputValue(), "scheduled");
  const opened = page.waitForResponse(r => r.request().method() === "GET" && r.url().includes("/drafts/"));
  await button(region(page, "云端草稿"), "周五见面").click(); await opened;
  await field(editor, "计划发送时间").waitFor({ state: "hidden" });
  assert.equal(await field(editor, "发送方式").inputValue(), "direct");
});
