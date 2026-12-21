import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import PostalMime from "postal-mime";
import { createHarness, PASSWORD } from "./runtime-harness.mjs";
import { allocate, cfMail } from "./provider-fixture.mjs";
import { normalSendFixture, smtpEndpoint, SMTP_PASSWORD } from "./normal-send-fixture.mjs";
import { sendFixture, sendCalls } from "./send-fixture.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });

test("Chrome: unified FAB compose modal (mail + task), inline conversation reply, and task swimlane workflow", { timeout: 120000 }, async () => {
  const f = await sendFixture();
  let h, browser;
  try {
    h = await createHarness(f.bindings, true);
    const alice = await h.register("dock-compose-alice");
    const created = await allocate(h, alice.cookie);
    assert.equal(created.status, 201, created.text);
    const box = created.body.mailbox;
    await h.db.prepare(`INSERT INTO messages
      (id,user_id,mailbox_id,remote_id,fingerprint,sender,recipient,subject,text_body,html_body,attachments,received_at,observed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'[]',?,?)`)
      .bind(
        "00000000-0000-4000-8000-0000000000a1", alice.id, box.id, "rem-dock-1", "fp-dock-1",
        '"支持团队" <support@example.test>', box.address, "Verify your account",
        "Your verification code is 847291.", "<p>847291</p>", 1000, 1000,
      ).run();
    f.messages.set(box.address, [{ ...cfMail(box.address, 1), sender: '"支持团队" <support@example.test>' }]);

    // Bind one external Agent for Alice
    const agRes = await h.request("/api/v1/agent-services", {
      cookie: alice.cookie,
      method: "POST",
      headers: { "idempotency-key": crypto.randomUUID() },
      body: {
        displayName: "Meta Muse Ops",
        emailAddress: "ops@muse.ai",
        description: null,
        serviceKind: "muse",
        trustLevel: "trusted",
        status: "active",
      },
    });
    assert.equal(agRes.status, 201, agRes.text);

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10000);

    await page.goto(h.baseUrl.href);
    await field(page, "用户名").fill(alice.username);
    await field(page, "密码").fill(PASSWORD);
    await button(page, "登录").click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();

    // 1. Open conversation, expand progressive quick-reply bar, and send inline reply directly
    await button(page, "Verify your account").click();
    await page.getByTestId("mail-body").waitFor();
    await button(page, "展开快捷回复").click();
    await field(page, "直接回复会话").fill("收到，已核对验证码。");
    await button(page, "发送回复").click();
    await page.getByText("回复已发送", { exact: true }).waitFor();
    assert.equal(sendCalls(f).length, 1);

    // 2. Click floating bottom-right 发信 FAB -> send a new email via 编写邮件
    await button(page, "发信").click();
    const modal = page.getByRole("dialog", { name: "发信", exact: true });
    await modal.waitFor();
    await field(modal, "收件人").fill("partner@example.test");
    await field(modal, "邮件主题").fill("合作进展确认");
    await field(modal, "邮件正文").fill("请查收最新排期。");
    await button(modal, "发送邮件").click();
    await modal.waitFor({ state: "hidden" });
    await page.getByText("邮件已发送", { exact: true }).waitFor();
    assert.equal(sendCalls(f).length, 2);

    // Regression: sending mail & showing toast must never push down or halve .conv-inbox-grid height
    const [topbarBox, inboxBox] = await Promise.all([
      page.locator(".workbench-topbar").boundingBox(),
      page.locator(".conv-inbox-grid").boundingBox(),
    ]);
    assert.ok(topbarBox && inboxBox, "Topbar and inbox grid must be visible");
    assert.ok(inboxBox.y <= topbarBox.y + topbarBox.height + 2, `Expected inbox flush below topbar, got y=${inboxBox.y}`);
    assert.ok(inboxBox.height >= 900 - topbarBox.height - 2, `Expected full viewport height inbox, got height=${inboxBox.height}`);

    // 3. Switch to Tasks -> click 发信 FAB -> create & dispatch a task to Meta Muse Ops
    await navigateWorkbench(page, "任务");
    await button(page, "发信").click();
    await modal.waitFor();
    await field(modal, "任务标题").fill("巡检 10 个自建域名路由");
    await field(modal, "任务指令").fill("请检查 MX 与 Catch-All 状态并回信报告。");
    await button(modal, "派发任务").click();
    await modal.waitFor({ state: "hidden" });
    assert.equal(sendCalls(f).length, 3);

    // Task appears in 执行中 lane; open drawer and move to 已完成
    const runningLane = page.getByRole("region", { name: "执行中", exact: true });
    await runningLane.getByText("巡检 10 个自建域名路由", { exact: true }).click();
    const drawer = page.getByRole("dialog", { name: /任务详情 #T-1001/ });
    await drawer.waitFor();
    await drawer.getByRole("radiogroup", { name: "任务状态", exact: true }).getByText("已完成", { exact: true }).click();
    await button(drawer, "关闭任务详情").click();
    await page.getByRole("region", { name: "已完成", exact: true }).getByText("巡检 10 个自建域名路由", { exact: true }).waitFor();

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await h?.close();
    await f.close();
  }
});

test("Chrome: pre-existing and newly bound external mailboxes are selectable in 发件邮箱, batch-enable SMTP, and send", { timeout: 120000 }, async () => {
  const corpImap = { id: "corp", label: "企业邮箱", hostname: "imap.corp.example", port: 993 };
  const corpSmtp = { id: "corp", label: "企业 SMTP", hostname: "smtp.corp.example", port: 465, recipients: ["*"] };
  const t = await normalSendFixture(true);
  let browser;
  try {
    await t.h.restart({
      IMAP_ENDPOINTS: JSON.stringify([{ id: "example", label: "Test IMAP", hostname: "imap.example.test", port: 993 }, corpImap]),
      SMTP_ENDPOINTS: JSON.stringify([smtpEndpoint, corpSmtp]),
      ENABLE_BUILTIN_MAIL_ENDPOINTS: "true",
    });
    // Update first pre-bound account password to match synthetic SMTP auth, and bind a second pre-bound account without SMTP
    assert.equal((await t.h.request(t.path, {
      method: "PUT",
      cookie: t.alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: {
        expectedRevision: 1,
        emailAddress: "alice@example.test",
        displayName: "Alice Main",
        endpointId: "example",
        username: "Alice",
        password: SMTP_PASSWORD,
        enabled: true,
      },
    })).status, 200);
    const secondId = crypto.randomUUID();
    assert.equal((await t.h.request(`/api/v1/normal-accounts/${secondId}`, {
      method: "PUT",
      cookie: t.alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: {
        expectedRevision: 0,
        emailAddress: "ops@corp.example",
        displayName: "Ops Corp",
        endpointId: "corp",
        username: "Alice",
        password: SMTP_PASSWORD,
        enabled: true,
      },
    })).status, 201);

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10000);

    await page.goto(t.h.baseUrl.href);
    await field(page, "用户名").fill(t.alice.username);
    await field(page, "密码").fill(PASSWORD);
    await button(page, "登录").click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();

    // 1. Open 发信 modal: both pre-bound external accounts appear in 发件邮箱 as 待启用发信 (no empty-state dead end)
    await button(page, "发信").click();
    const modal = page.getByRole("dialog", { name: "发信", exact: true });
    await modal.waitFor();
    assert.equal(await modal.getByText("暂无可发信邮箱", { exact: true }).count(), 0);
    const senderSelect = field(modal, "发件邮箱");
    assert.equal(await senderSelect.isEnabled(), true);
    await senderSelect.locator(`option[value="activate:${t.id}"]`).waitFor({ state: "attached" });
    await senderSelect.locator(`option[value="activate:${secondId}"]`).waitFor({ state: "attached" });

    // 2. Batch-enable SMTP for all pre-bound accounts in one click, select ops@corp.example, and send mail
    await button(modal, "全部启用发信 (2)").click();
    await senderSelect.locator(`option[value="normal:${secondId}"]`).waitFor({ state: "attached" });
    await senderSelect.selectOption(`normal:${secondId}`);
    await field(modal, "收件人").fill("partner@example.test");
    await field(modal, "邮件主题").fill("系列外部邮箱发信验证");
    await field(modal, "邮件正文").fill("已一键启用发信并选择第二个外部邮箱发出。");
    await button(modal, "发送邮件").click();
    await modal.waitFor({ state: "hidden" });
    assert.equal(t.messages.length, 1);
    const parsed = await PostalMime.parse(t.messages[0].replace(/\r\n\.\r\n$/, "\r\n"));
    assert.equal(parsed.from.address, "ops@corp.example");
    assert.equal(parsed.subject, "系列外部邮箱发信验证");

    // 3. Newly bound external mailbox via Switcher -> 绑定外部邮箱 auto-enables SMTP and appears immediately in 发件邮箱
    await button(page, "切换邮箱或 Agent").click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    const bindDialog = page.getByRole("dialog", { name: "绑定外部邮箱", exact: true });
    await bindDialog.waitFor();
    await bindDialog.getByRole("complementary", { name: "外部邮箱服务商目录", exact: true }).getByRole("button", { name: /QQ 邮箱/ }).click();
    assert.equal(await bindDialog.getByLabel("同时启用 SMTP 发信", { exact: true }).isChecked(), true);
    await bindDialog.getByText("smtp.qq.com:465", { exact: true }).waitFor();
    await bindDialog.getByLabel("外部邮箱地址", { exact: true }).fill("founder@qq.com");
    await bindDialog.getByLabel("16 位授权码", { exact: true }).fill("abcd efgh ijkl mnop");
    await bindDialog.getByRole("button", { name: "确认绑定邮箱", exact: true }).click();
    await bindDialog.waitFor({ state: "hidden" });

    await button(page, "发信").click();
    await modal.waitFor();
    const qqRow = await t.h.db.prepare("SELECT id FROM normal_accounts WHERE email_address = ?").bind("founder@qq.com").first();
    await senderSelect.locator(`option[value="normal:${qqRow.id}"]`).waitFor({ state: "attached" });
    await senderSelect.selectOption(`normal:${qqRow.id}`);
    assert.equal(await senderSelect.inputValue(), `normal:${qqRow.id}`);
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await t.close();
  }
});

test("Chrome: >100 platform mailboxes paginate into 发件邮箱 without truncation and newly created mailbox composes immediately", { timeout: 120000 }, async () => {
  const f = await sendFixture();
  let h, browser;
  try {
    h = await createHarness(f.bindings, true);
    const alice = await h.register("many-boxes-alice");

    // Seed 105 receive-only temporam mailboxes with low UUIDs so multi-page cursor pagination (>100) is required to reach tailBoxId
    for (let i = 1; i <= 105; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      await h.db.prepare(
        "INSERT INTO mailboxes (id, user_id, provider_id, remote_id, address, credential_cipher, status, created_at, expires_at) VALUES (?, ?, 'temporam', ?, ?, 'synthetic', 'active', 1000, 4102444800)",
      ).bind(id, alice.id, `tm-${i}`, `temp-${i}@temp.example.test`).run();
    }
    const tailBoxId = "ffffffff-ffff-4fff-8fff-fffffffffff9";
    await h.db.prepare(
      "INSERT INTO mailboxes (id, user_id, provider_id, remote_id, address, credential_cipher, status, created_at) VALUES (?, ?, 'self', 'self-tail', 'tail-sender@cf.example.test', 'synthetic', 'active', 1000)",
    ).bind(tailBoxId, alice.id).run();

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.setDefaultTimeout(10000);

    await page.goto(h.baseUrl.href);
    await field(page, "用户名").fill(alice.username);
    await field(page, "密码").fill(PASSWORD);
    await button(page, "登录").click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();

    await button(page, "发信").click();
    const modal = page.getByRole("dialog", { name: "发信", exact: true });
    await modal.waitFor();
    const senderSelect = field(modal, "发件邮箱");
    await senderSelect.locator(`option[value="platform:${tailBoxId}"]`).waitFor({ state: "attached" });
    assert.equal(await senderSelect.inputValue(), `platform:${tailBoxId}`);
    assert.equal(
      await senderSelect.locator(`option[value="ro:00000000-0000-4000-8000-000000000001"]`).evaluate(el => el.disabled),
      true,
    );
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });

    // Create another self mailbox via Switcher -> 创建邮箱 and click 写信 immediately
    await button(page, "切换邮箱或 Agent").click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "创建邮箱", exact: true }).click();
    const createDialog = page.getByRole("dialog", { name: "创建邮箱", exact: true });
    await createDialog.waitFor();
    await createDialog.getByRole("button", { name: "创建邮箱", exact: true }).click();
    await createDialog.getByRole("button", { name: "写信", exact: true }).click();
    await modal.waitFor();
    assert.notEqual(await senderSelect.inputValue(), `platform:${tailBoxId}`);
    assert.match(await senderSelect.inputValue(), /^platform:/);
    await field(modal, "收件人").fill("verify@example.test");
    await field(modal, "邮件主题").fill("新建邮箱立即发信");
    await field(modal, "邮件正文").fill("无需刷新即可选中发送。");
    await button(modal, "发送邮件").click();
    await modal.waitFor({ state: "hidden" });
    assert.equal(sendCalls(f).length, 1);

    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await h?.close();
    await f.close();
  }
});
