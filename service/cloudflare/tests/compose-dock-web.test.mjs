import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, PASSWORD } from "./runtime-harness.mjs";
import { allocate, cfMail } from "./provider-fixture.mjs";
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

    // 1. Open conversation and send inline reply directly
    await button(page, "Verify your account").click();
    await page.getByTestId("mail-body").waitFor();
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
    assert.equal(sendCalls(f).length, 2);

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
