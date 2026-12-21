import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { normalSyncFixture } from "./normal-sync-fixture.mjs";
import { allocate, cfMail, providerFixture } from "./provider-fixture.mjs";

const encoder = new TextEncoder();
function rfc822OtpMail(to, subject, text, messageId) {
  return encoder.encode(
    `From: Auth Service <no-reply@example.test>\r\n` +
    `To: <${to}>\r\n` +
    `Subject: ${subject}\r\n` +
    `Message-ID: <${messageId}@example.test>\r\n` +
    `Content-Type: text/plain; charset=utf-8\r\n\r\n` +
    `${text}\r\n`,
  );
}

test("NMail auto-syncs external IMAP and platform mailboxes on entry, extracts unified OTP pills, and syncs new arrivals on refresh", { timeout: 120000 }, async () => {
  const pf = await providerFixture();
  const firstImap = rfc822OtpMail("vmjcv666@example.test", "Your Verification Code", "Your verification code is 639482.", "otp-imap-1");
  let t, browser, page;
  try {
    t = await normalSyncFixture({
      public: true,
      browser: true,
      bindings: pf.bindings,
      messages: new Map([[1, firstImap]]),
      uidNext: 2,
    });

    const updated = await t.save({ emailAddress: "vmjcv666@example.test", displayName: "vmjcv666" }, 1);
    assert.equal(updated.status, 200, updated.text);

    const disabledId = crypto.randomUUID();
    const savedDisabled = await t.save(
      { emailAddress: "pending@example.test", displayName: "Pending Mail", enabled: false },
      0,
      t.alice.cookie,
      disabledId,
    );
    assert.equal(savedDisabled.status, 201, savedDisabled.text);

    const box = (await allocate(t.h, t.alice.cookie)).body.mailbox;
    const nowIso = new Date().toISOString().slice(0, 19).replace("T", " ");
    pf.messages.set(box.address, [{
      ...cfMail(box.address, 1, "您的登录验证码为 518204，5分钟内有效。", nowIso),
      subject: "Platform Login Code",
      html: "<p>您的登录验证码为 <strong>518204</strong></p>",
      attachments: [],
    }]);

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));

    await page.goto(t.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();

    const inbox = page.getByRole("region", { name: "聚合邮件", exact: true });
    // Without manual sync, both external IMAP and platform mailbox OTP mails appear automatically
    const imapRow = inbox.getByRole("button", { name: "Your Verification Code", exact: true });
    const platformRow = inbox.getByRole("button", { name: "Platform Login Code", exact: true });
    await imapRow.waitFor();
    await platformRow.waitFor();
    assert.ok((await imapRow.textContent()).includes("639482"), "External IMAP row must render OTP pill 639482");
    assert.ok((await imapRow.textContent()).includes("vmjcv666@example.test"));
    assert.ok((await platformRow.textContent()).includes("518204"), "Platform mailbox row must render OTP pill 518204");
    assert.ok((await platformRow.textContent()).includes(box.address));

    await platformRow.click();
    await inbox.locator(".reader-otp-code", { hasText: "518204" }).waitFor();
    // Single-message reader omits redundant [1 封] pill, collapses reply dock to 1 line until clicked, and keeps view mode bar aligned when AI drawer opens
    assert.equal(await inbox.locator(".conv-meta-pill", { hasText: "1 封" }).count(), 0);
    const viewGroup = inbox.getByRole("group", { name: "正文视图", exact: true });
    const yBefore = (await viewGroup.boundingBox()).y;
    await inbox.getByRole("toolbar", { name: "阅读辅助", exact: true }).getByRole("button", { name: /AI 摘要/ }).click();
    await inbox.getByRole("region", { name: "AI 摘要与草稿", exact: true }).waitFor();
    const yAfter = (await viewGroup.boundingBox()).y;
    assert.equal(yBefore, yAfter, "Opening AI drawer must not push view mode buttons onto a new row");
    const replyTrigger = inbox.getByRole("button", { name: "展开快捷回复", exact: true });
    await replyTrigger.waitFor();
    await replyTrigger.click();
    await inbox.getByLabel("直接回复会话", { exact: true }).waitFor();

    // New verification email + Cloudflare-like non-OTP security alert arrive upstream on external IMAP
    const secondImap = rfc822OtpMail("vmjcv666@example.test", "Second Security Code", "Security code: 904716", "otp-imap-2");
    const alertImap = rfc822OtpMail(
      "vmjcv666@example.test",
      "[提醒] 从不同 IP 地址登录",
      "[image: Cloudflare] 您的帐户从新 IP 登录（Windows NT 10.0; Win64; x64 · 2026-12-20）。启用双因素认证: https://developers.cloudflare.com/fundamentals/account-security/2fa/\r\nCopyright © 2026 Cloudflare, Inc.",
      "alert-imap-3",
    );
    t.scenario({
      messages: new Map([[1, firstImap], [2, secondImap], [3, alertImap]]),
      uidNext: 4,
    });
    await page.getByRole("button", { name: "刷新会话", exact: true }).click();
    const secondRow = inbox.getByRole("button", { name: "Second Security Code", exact: true });
    const alertRow = inbox.getByRole("button", { name: "[提醒] 从不同 IP 地址登录", exact: true });
    await secondRow.waitFor();
    await alertRow.waitFor();
    assert.ok((await secondRow.textContent()).includes("904716"), "Newly synced IMAP mail must render OTP pill 904716");
    assert.equal(await alertRow.locator(".conv-otp-pill").count(), 0, "Security alert with Win64/date must not render false-positive OTP pill");
    assert.equal((await alertRow.textContent()).includes("[image:"), false, "Image placeholder noise must be stripped from snippet");
    await page.getByText("已收取 2 封新邮件").waitFor();

    // Filtering a single mailbox hides duplicate mailbox source labels on list rows; smart link chip opens domain check
    await page.getByRole("button", { name: "切换邮箱或 Agent", exact: true }).click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).locator(".topbar-pop-item", { hasText: "vmjcv666@example.test" }).click();
    assert.equal(await alertRow.locator(".conv-row-src").count(), 0, "Single-mailbox scope must hide redundant mailbox label on rows");
    await alertRow.click();
    assert.equal(await inbox.locator(".reader-otp-code").count(), 0);
    await inbox.locator(".conv-link-chip", { hasText: /developers\.cloudflare\.com/ }).click();
    await inbox.getByRole("region", { name: "确认打开外部链接", exact: true }).getByText("developers.cloudflare.com", { exact: true }).waitFor();

    // Unready/disabled account displays 待授权 in switcher and routes to 账户 workspace
    await page.getByRole("button", { name: "切换邮箱或 Agent", exact: true }).click();
    const pop = page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true });
    await pop.waitFor();
    const pendingOpt = pop.locator(".topbar-pop-item", { hasText: "pending@example.test" });
    assert.ok((await pendingOpt.textContent()).includes("待授权"));
    await pendingOpt.click();
    await inbox.getByText("待完成邮箱认证", { exact: true }).waitFor();
    await inbox.getByRole("button", { name: "前往账户认证", exact: true }).click();
    await page.getByRole("region", { name: "账户", exact: true }).waitFor();

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await t?.close();
    await pf.close();
  }
});
