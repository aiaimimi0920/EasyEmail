import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { conversationFixture, expect, sync, threadMail } from "./conversations-fixture.mjs";
import { normalConversationFixture } from "./normal-conversations-fixture.mjs";
import { PASSWORD } from "./runtime-harness.mjs";

const smtpBindings = {
  IMAP_ENDPOINTS: JSON.stringify([{ id: "imap-ex", label: "Test IMAP", hostname: "imap.example.test", port: 993 }]),
  SMTP_ENDPOINTS: JSON.stringify([{ id: "smtp-ex", label: "Test SMTP", hostname: "smtp.example.test", port: 465, recipients: ["*"] }]),
};

test("Chrome: Plan B workbench prunes login waterfall, batches normal SMTP, avoids task-leave refetch, and expands multi-message threads cleanly", { timeout: 90000 }, async () => {
  const f = await conversationFixture(true, null, smtpBindings);
  const { h, alice, box } = f;
  let browser;
  try {
    const accId = crypto.randomUUID();
    const secret = "Synthetic-app-pass-4412";
    expect(await h.request(`/api/v1/normal-accounts/${accId}`, {
      method: "PUT",
      cookie: alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: { expectedRevision: 0, emailAddress: "ext@example.test", displayName: "Ext", endpointId: "imap-ex", username: "ext@example.test", password: secret, enabled: true },
    }), 201);
    expect(await h.request(`/api/v1/normal-accounts/${accId}/smtp`, {
      method: "PUT",
      cookie: alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: { expectedRevision: 1, smtpRevision: 0, endpointId: "smtp-ex", username: "ext@example.test", password: secret, enabled: true },
    }));

    f.f.messages.set(box.address, [
      { ...threadMail(box, 1, "<p1@example.test>", "", "Perf Thread"), text: "First message body 111" },
      { ...threadMail(box, 2, "<p2@example.test>", "<p1@example.test>", "Re: Perf Thread", "<p1@example.test>"), text: "Second message body 222" },
    ]);
    assert.equal((await sync(f)).inserted, 2);

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    const apiPaths = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", req => {
      const url = new URL(req.url());
      if (url.pathname.startsWith("/api/v1/")) apiPaths.push(`${req.method()} ${url.pathname}${url.search}`);
    });

    await page.goto(h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();

    const listPane = page.getByTestId("message-list-pane");
    await listPane.getByRole("button", { name: "Re: Perf Thread", exact: true }).waitFor();
    await page.waitForLoadState("networkidle");

    // 1. Dead rail queries, eager /api-keys, and per-account /smtp fan-out are eliminated on initial Inbox load
    assert.equal(apiPaths.some(p => p.includes("/api/v1/drafts")), false, `Unexpected /drafts call in: ${apiPaths.join(", ")}`);
    assert.equal(apiPaths.some(p => p.includes("/api/v1/outgoing")), false, `Unexpected /outgoing call in: ${apiPaths.join(", ")}`);
    assert.equal(apiPaths.some(p => p.includes("/api/v1/send-jobs")), false, `Unexpected /send-jobs call in: ${apiPaths.join(", ")}`);
    assert.equal(apiPaths.some(p => p.includes("/api/v1/api-keys")), false, `Unexpected eager /api-keys call in: ${apiPaths.join(", ")}`);
    assert.equal(apiPaths.some(p => p.includes(`/normal-accounts/${accId}/smtp`)), false, `Unexpected N+1 /smtp call in: ${apiPaths.join(", ")}`);
    assert.equal(apiPaths.some(p => p.includes("/api/v1/normal-accounts?includeSmtp=1")), true);

    // 2. Thread reader expands both cards without aborting sibling detail fetches or re-evaluating on reply input
    const scripts = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(entry => entry.name.endsWith(".js")).map(entry => entry.decodedBodySize));
    const bytes = scripts.reduce((sum, size) => sum + size, 0);
    assert.ok(bytes > 0 && bytes < 450000, `Initial JS (entry and dependencies): ${bytes} bytes`);
    // Stalling the reader JS must not delay membership checks or the first body.
    const gate = Promise.withResolvers();
    const chunks = [];
    await page.route("**/assets/*.js", async route => {
      chunks.push(route.request().url());
      await gate.promise;
      await route.continue();
    });
    try {
      const detail = page.waitForResponse(res => /\/mailboxes\/[^/]+\/messages\/[^/]+$/.test(new URL(res.url()).pathname));
      await listPane.getByRole("button", { name: "Re: Perf Thread", exact: true }).click();
      assert.ok((await detail).ok());
      assert.ok(chunks.length, "Selecting a thread should fetch the deferred reader");
    } finally { gate.resolve(); }
    const reader = page.getByTestId("message-reading-pane");
    await reader.getByRole("button", { name: "纯文本", exact: true }).click();
    await reader.getByTestId("mail-body").filter({ hasText: "Second message body 222" }).waitFor();
    // A new reply must not replace the expanded body, its reading mode or its cached result.
    f.f.messages.get(box.address).push(threadMail(box, 3, "<p3@example.test>",
      "<p1@example.test> <p2@example.test>", "Re: Perf Thread", "<p2@example.test>"));
    await page.getByRole("button", { name: "刷新会话", exact: true }).click();
    await reader.getByText("3 封", { exact: true }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(await reader.getByTestId("mail-body").filter({ hasText: "Second message body 222" }).count(), 1);
    assert.equal(apiPaths.filter(p => /^GET .*\/mailboxes\/[^/]+\/messages\/[^/]+$/.test(p)).length, 1);
    const collapsedBtn = reader.locator(".conv-msg-collapsed-row[aria-expanded='false']").first();
    await collapsedBtn.click();
    await reader.locator(".conv-msg-card").first().getByRole("button", { name: "纯文本", exact: true }).click();
    await reader.getByTestId("mail-body").filter({ hasText: "First message body 111" }).waitFor();
    await reader.getByRole("button", { name: "展开快捷回复" }).click();
    await reader.getByLabel("直接回复会话", { exact: true }).fill("Looks great, shipping now.");
    assert.equal(apiPaths.filter(p => /^GET .*\/mailboxes\/[^/]+\/messages\/[^/]+$/.test(p)).length, 2);

    // 3. Switching Tasks -> Inbox does not trigger a redundant /board-tasks fetch on leave
    await navigateWorkbench(page, "任务");
    await page.getByRole("region", { name: "任务泳道", exact: true }).waitFor();
    await page.waitForLoadState("networkidle");
    const boardCallsBeforeLeave = apiPaths.filter(p => p.includes("/api/v1/board-tasks")).length;
    await navigateWorkbench(page, "收件箱");
    await page.waitForLoadState("networkidle");
    const boardCallsAfterLeave = apiPaths.filter(p => p.includes("/api/v1/board-tasks")).length;
    assert.equal(boardCallsAfterLeave, boardCallsBeforeLeave, "Leaving Tasks view must not re-fetch /board-tasks");

    // 4. Lazy /api-keys loads on demand when opening Settings -> API Key
    await navigateWorkbench(page, "API Key");
    await page.getByRole("button", { name: "新建密钥", exact: true }).waitFor();
    assert.equal(apiPaths.some(p => p.includes("/api/v1/api-keys")), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});

test("Chrome: reading IMAP mail defers SMTP discovery, failed bodies retry only on demand", { timeout: 90000 }, async () => {
  const f = await normalConversationFixture({ browser: true });
  let browser;
  try {
    await f.receiveAll();
    // Tied timestamps use a generated ID as tie-breaker; either subject can be latest.
    const group = expect(await f.list()).items.find(item => item.messageCount === 2);
    const [older, latest] = expect(await f.members(group.id)).items;
    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let smtp = 0, details = 0;
    page.on("request", req => {
      if (new URL(req.url()).pathname === "/api/v1/normal-accounts/smtp-endpoints") smtp++;
    });
    await page.route("**/normal-accounts/*/messages/*", route => {
      details++;
      if (details === 2) return route.fulfill({ status: 503, json: { error: { code: "temporarily_unavailable" } } });
      if (details === 4) return route.fulfill({ json: { message: null } });
      return route.continue();
    });
    await page.goto(f.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    const list = page.getByTestId("message-list-pane"), reader = page.getByTestId("message-reading-pane");
    await list.getByRole("button", { name: "Other", exact: true }).click();
    await reader.getByTestId("mail-body").filter({ hasText: "Content Other" }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(smtp, 0, "Reading a message is not a request to configure SMTP");
    await reader.getByRole("button", { name: "返回会话列表" }).click();
    await list.getByRole("button", { name: group.latest.subject, exact: true }).click();
    const retry = reader.getByRole("button", { name: "重试读取正文" });
    await retry.waitFor();
    await reader.locator(".conv-msg-collapsed-row").click();
    await reader.getByTestId("mail-body").filter({ hasText: `Content ${older.subject}` }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(details, 3, "Expanding a sibling must not retry a failed message");
    assert.equal(smtp, 0);
    await retry.click();
    await reader.getByRole("alert").filter({ hasText: "邮件正文响应无效" }).waitFor();
    await page.waitForLoadState("networkidle");
    assert.equal(details, 4, "Malformed responses must not cause an automatic retry loop");
    await retry.click();
    await reader.getByTestId("mail-body").filter({ hasText: `Content ${latest.subject}` }).waitFor();
    assert.equal(details, 5);
    await reader.getByRole("button", { name: "展开快捷回复" }).click();
    await reader.getByLabel("直接回复会话", { exact: true }).fill("Good morning.");
    await page.waitForLoadState("networkidle");
    assert.equal(smtp, 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await f.close();
  }
});
