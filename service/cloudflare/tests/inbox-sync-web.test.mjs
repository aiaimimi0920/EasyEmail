import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { normalSyncFixture } from "./normal-sync-fixture.mjs";
import { allocate, cfMail, providerFixture } from "./provider-fixture.mjs";

const encoder = new TextEncoder();
function workflowCard(width, cell) {
  return `<table width="${width}" cellspacing="0"><tr><td>
    <table width="100%"><tr><${cell} width="1%"><strong>Status</strong></${cell}>
      <${cell} width="100%">Job</${cell}><${cell}>Annotations</${cell}></tr>
      <tr><td>×</td><td>Validate / validate / validate</td><td>1</td></tr></table>
    <a href="https://example.test/">https://example.test/${"x".repeat(100)}</a>
  </td></tr></table>`;
}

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
      html: '<table width="100%" border="0" cellpadding="0" cellspacing="0"><tr align="center"><td><table style="max-width:516px" border="0" cellpadding="0" cellspacing="0"><tr><td style="padding:12px 0"><img src="https://cdn.example.test/logo.png" alt="Brand Logo" width="120" height="32" /></td></tr><tr><td bgcolor="#4184f3" style="padding:18px 24px;color:#ffffff;font-size:20px">Google 验证码</td></tr><tr><td bgcolor="#FAFAFA" style="padding:20px 24px;border:1px solid #dadce0"><p>尊敬的用户：您的登录验证码为 <strong>518204</strong>，5分钟内有效。</p></td></tr></table></td></tr></table>',
      attachments: [],
    }, {
      ...cfMail(box.address, 2, "", nowIso),
      subject: "Truncated Html Snippet Mail",
      html: `${"<style>".concat("a{color:#222}".repeat(310))}</style><td class="alert alert-warning" style="font-family: 'Helvetica Neue', Arial, sans-serif; color: #333`,
      attachments: [],
    }, {
      ...cfMail(box.address, 3, "Workflow results", nowIso),
      subject: "Workflow results",
      html: workflowCard(512, "th") + workflowCard(300, "td"),
      attachments: [],
    }, {
      ...cfMail(box.address, 4, "Newsletter checklist", nowIso),
      subject: "Newsletter checklist",
      html: `<style>@media (prefers-color-scheme: dark) { .logo { display:none } }</style>
        <div style="color:#222"><p>Check the launch date</p></div>
        <div style="background:#181818;color:white">Footer</div>`,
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
    let listReads = 0;
    let syncCalls = 0;
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path === "/api/v1/conversations") listReads++;
      if (path.endsWith("/sync")) syncCalls++;
    });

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
    assert.equal(syncCalls, 2);
    assert.equal(listReads, 2, "Both sources should share a single post-sync refresh");
    assert.ok((await imapRow.textContent()).includes("639482"), "External IMAP row must render OTP pill 639482");
    assert.ok((await imapRow.textContent()).includes("vmjcv666@example.test"));
    assert.ok((await platformRow.textContent()).includes("518204"), "Platform mailbox row must render OTP pill 518204");
    assert.ok((await platformRow.textContent()).includes(box.address));

    await page.route("**/api/v1/ai/config", route => route.fulfill({
      json: {
        config: {
          revision: 3,
          analysisDestination: "https://model.example.test/v1",
          translationDestination: "https://model.example.test/v1",
        },
      },
    }));
    let analyzeCalls = 0;
    let translateCalls = 0;
    await page.route("**/api/v1/ai/analyze", route => {
      analyzeCalls += 1;
      return route.fulfill({
        json: {
          result: {
            kind: "summary",
            summaryTitle: "平台登录验证码核验",
            summary: "一次性验证码为 518204，请在 5 分钟内完成核验。",
            deadlines: [{ label: "输入验证码", timeText: "5 分钟内", urgent: true }],
          },
        },
      });
    });
    await page.route("**/api/v1/ai/translate", route => {
      translateCalls += 1;
      const body = route.request().postDataJSON();
      return route.fulfill({
        json: {
          sourceLanguage: "zh-CN",
          translations: body.segments.map(seg => `[EN] ${seg}`),
        },
      });
    });

    const mailFrame = page.frameLocator('iframe[title="安全邮件正文"]');
    await inbox.getByRole("button", { name: "Workflow results", exact: true }).click();
    await mailFrame.getByText("Status", { exact: true }).first().waitFor();
    const cards = await mailFrame.locator(".ee-mail-root > table").evaluateAll(tables => tables.map(table => {
      const label = table.querySelector("strong");
      return [table.offsetWidth, label.getClientRects().length];
    }));
    assert.deepEqual(cards, [[512, 1], [300, 1]], "Keep status labels on one line and wrap long links inside both cards");

    await inbox.getByRole("button", { name: "Newsletter checklist", exact: true }).click();
    await mailFrame.getByText("Check the launch date").waitFor();
    assert.equal(await mailFrame.locator(".ee-mail-root").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(255, 255, 255)");
    assert.equal(await mailFrame.locator("p").evaluate(el => getComputedStyle(el).color), "rgb(34, 34, 34)");
    assert.equal(await mailFrame.getByText("Footer").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(24, 24, 24)");

    await platformRow.click();
    await inbox.getByTestId("mail-body").waitFor();
    // Redundant reading-pane OTP banner and low-frequency auxiliary toggles are removed
    assert.equal(await inbox.locator(".reader-otp-banner").count(), 0, "Reading pane must not render redundant OTP banner");
    assert.equal(await inbox.locator(".reader-otp-code").count(), 0);
    const auxToolbar = inbox.getByRole("toolbar", { name: "阅读辅助", exact: true });
    assert.equal(await auxToolbar.getByRole("button", { name: /外链/ }).count(), 0);
    assert.equal(await auxToolbar.getByRole("button", { name: /加载图片/ }).count(), 0);
    assert.equal(await auxToolbar.getByRole("button", { name: /纸张浅底/ }).count(), 0);

    // HTML remote images are loaded by default inside the sandboxed reader iframe, using document-light for branded tables
    await mailFrame.locator('img[src="https://cdn.example.test/logo.png"]').waitFor({ state: "attached" });
    assert.equal(await mailFrame.locator("html").getAttribute("data-ee-reader-scheme"), "document-light");
    const bodyTextColor = await mailFrame.locator("p").evaluate(el => getComputedStyle(el).color);
    assert.equal(bodyTextColor, "rgb(31, 35, 40)", "Branded HTML mail must render crisp dark text on light surface");

    // Header, aux toolbar, email iframe, and reply dock share aligned right edges with no dead right-side void
    const [headBox, auxBox, frameBox, dockBox] = await Promise.all([
      inbox.locator(".conv-thread-lead").boundingBox(),
      auxToolbar.boundingBox(),
      inbox.locator('iframe[title="安全邮件正文"]').boundingBox(),
      inbox.locator(".conv-reply-collapsed").boundingBox(),
    ]);
    assert.ok(headBox && auxBox && frameBox && dockBox);
    assert.ok(Math.abs((headBox.x + headBox.width) - (auxBox.x + auxBox.width)) <= 2, "Header and aux toolbar must align on the right rail");
    assert.ok(Math.abs((frameBox.x + frameBox.width) - (auxBox.x + auxBox.width)) <= 2, "Mail iframe must span full reading pane width without right void");
    assert.ok(Math.abs((dockBox.x + dockBox.width) - (auxBox.x + auxBox.width)) <= 2, "Reply dock must align on the right rail");
    assert.ok(frameBox.height >= 540, `Expected full-height mail iframe >= 540px at 960px viewport, got ${frameBox.height}`);
    const innerCardBox = await mailFrame.locator('table[style*="max-width: 516px"], table[style*="max-width:516px"]').boundingBox();
    assert.ok(innerCardBox, "Expected Google-style 516px card table inside iframe");
    const leftGap = innerCardBox.x - frameBox.x;
    const rightGap = (frameBox.x + frameBox.width) - (innerCardBox.x + innerCardBox.width);
    assert.ok(Math.abs(leftGap - rightGap) <= 6, `Expected centered email card (leftGap=${leftGap}, rightGap=${rightGap})`);

    // Truncated HTML tags in preview must never leak into inbox list rows
    const truncRow = inbox.getByRole("button", { name: "Truncated Html Snippet Mail", exact: true });
    await truncRow.waitFor();
    assert.equal((await truncRow.textContent()).includes("<td"), false, "Truncated HTML tags must not leak into snippet");

    // Single-message reader omits redundant [1 封] pill; AI summary works directly on OTP mail in 50/50 split screen
    assert.equal(await inbox.locator(".conv-meta-pill", { hasText: "1 封" }).count(), 0);
    const viewGroup = inbox.getByRole("group", { name: "正文视图", exact: true });
    const yBefore = (await viewGroup.boundingBox()).y;
    await auxToolbar.getByRole("button", { name: "✦ AI 摘要", exact: true }).click();
    await page.getByRole("alertdialog").filter({ hasText: "model.example.test" }).getByRole("button", { name: "确认", exact: true }).click();
    const aiRegion = inbox.getByRole("region", { name: "AI 邮件摘要", exact: true });
    await aiRegion.getByText("平台登录验证码核验", { exact: true }).waitFor();
    assert.equal(analyzeCalls, 1);
    const yAfter = (await viewGroup.boundingBox()).y;
    assert.equal(yBefore, yAfter, "Opening split pane must not push view mode buttons onto a new row");

    // Floating language menu opens and switches mutually exclusively to translation split screen
    await auxToolbar.getByRole("button", { name: /翻译/ }).click();
    const langMenu = inbox.getByRole("menu", { name: "选择翻译语言", exact: true });
    await langMenu.waitFor();
    await langMenu.getByRole("menuitem", { name: "English" }).click();
    await page.getByRole("alertdialog").filter({ hasText: "model.example.test" }).getByRole("button", { name: "确认", exact: true }).click();
    const transRegion = inbox.getByRole("region", { name: "邮件译文", exact: true });
    await transRegion.waitFor();
    assert.equal(await inbox.getByRole("region", { name: "AI 邮件摘要", exact: true }).count(), 0, "AI summary and translation split panes must be mutually exclusive");
    assert.equal(translateCalls, 1);

    // Switching back to AI summary and back to English translation hits cache with 0 additional network requests
    await auxToolbar.getByRole("button", { name: "✦ AI 摘要", exact: true }).click();
    await inbox.getByRole("region", { name: "AI 邮件摘要", exact: true }).getByText("平台登录验证码核验", { exact: true }).waitFor();
    assert.equal(analyzeCalls, 1, "Cached AI summary must not re-request");

    await auxToolbar.getByRole("button", { name: /翻译/ }).click();
    await inbox.getByRole("menu", { name: "选择翻译语言", exact: true }).getByRole("menuitem", { name: /English/ }).click();
    await inbox.getByRole("region", { name: "邮件译文", exact: true }).waitFor();
    assert.equal(translateCalls, 1, "Cached English translation must not re-request");

    // Closing via top-right ✕ restores full-width original reading pane
    await inbox.getByRole("button", { name: "关闭分屏", exact: true }).click();
    assert.equal(await inbox.getByRole("region", { name: "邮件译文", exact: true }).count(), 0);
    assert.equal(await inbox.getByRole("region", { name: "AI 邮件摘要", exact: true }).count(), 0);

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

    // A broken list must not be mistaken for an empty inbox or trigger a sync storm.
    await page.route("**/api/v1/conversations?*", route => route.fulfill({
      status: 500, json: { error: { code: "internal_error" } },
    }), { times: 1 });
    const previousSyncs = syncCalls;
    await page.reload();
    await inbox.getByRole("alert").filter({ hasText: "服务暂时无法处理请求" }).waitFor();
    await switcherReady(page);
    assert.equal(syncCalls, previousSyncs);
    assert.equal(await inbox.getByText("暂无会话", { exact: true }).count(), 0);
    const beforeRetry = listReads;
    await page.route("**/api/v1/*/*/sync", route => route.fulfill({
      status: 500, json: { error: { code: "internal_error" } },
    }));
    const resumed = Promise.all(["normal-accounts", "mailboxes"].map(source =>
      page.waitForResponse(response => response.url().includes(`/${source}/`) && response.url().endsWith("/sync"))));
    await inbox.getByRole("button", { name: "重试加载", exact: true }).click();
    await resumed;
    await secondRow.waitFor();
    await page.getByText("同步失败，当前显示缓存邮件", { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="刷新会话"]')?.disabled === false);
    assert.equal(syncCalls, previousSyncs + 2);
    assert.equal(listReads, beforeRetry + 1, "Failed automatic sync must not reload the list again");

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await t?.close();
    await pf.close();
  }
});

async function switcherReady(page) {
  const toggle = page.getByRole("button", { name: "切换邮箱或 Agent", exact: true });
  await toggle.click();
  await page.getByRole("listbox").locator(".topbar-pop-item", { hasText: "pending@example.test" }).waitFor();
  await toggle.click();
}
