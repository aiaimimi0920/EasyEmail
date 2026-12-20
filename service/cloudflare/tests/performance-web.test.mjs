import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { conversationFixture, expect, sync, threadMail } from "./conversations-fixture.mjs";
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
    await listPane.getByRole("button", { name: "Re: Perf Thread", exact: true }).click();
    const reader = page.getByTestId("message-reading-pane");
    await reader.getByText(/Second message body 222/).waitFor();
    const collapsedBtn = reader.locator(".conv-msg-head-btn[aria-expanded='false']").first();
    await collapsedBtn.click();
    await reader.getByText(/First message body 111/).waitFor();
    await reader.getByLabel("直接回复会话", { exact: true }).fill("Looks great, shipping now.");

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
