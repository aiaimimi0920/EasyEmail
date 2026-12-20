import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, PASSWORD } from "./runtime-harness.mjs";
import { allocate, cfMail } from "./provider-fixture.mjs";
import { sendFixture, sendCalls } from "./send-fixture.mjs";

const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });

test("Chrome: unified inbox docked composer supports direct send, minimize/expand, and rail drafts/sent views", { timeout: 120000 }, async () => {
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

    // Open email in inbox and click 回复 without leaving inbox
    await button(page, "Verify your account").click();
    await page.getByTestId("mail-body").waitFor();
    await button(page, "回复").click();
    const dock = page.getByRole("region", { name: "写信窗口", exact: true });
    await dock.waitFor();
    await field(dock, "发件邮箱").locator(`option[value="${box.id}"]`).waitFor({ state: "attached" });
    assert.equal(await page.getByTestId("mail-body").isVisible(), true, "Original message stays open behind docked reply");
    assert.equal(await field(dock, "发件邮箱").inputValue(), box.id);
    assert.equal(await field(dock, "收件地址").inputValue(), "support@example.test");
    assert.equal(await field(dock, "邮件主题").inputValue(), "Re: Verify your account");

    // Save cloud draft, minimize, verify in left rail 草稿箱, reopen via 继续编辑
    await field(dock, "纯文本正文").fill("这是保存在云端的一体化草稿");
    await button(dock, "保存云端草稿").click();
    await dock.getByRole("status").filter({ hasText: "已保存到云端 · 版本 1" }).waitFor();
    await button(dock, "最小化写信窗口").click();
    assert.equal(await field(dock, "纯文本正文").isVisible(), false);

    await page.getByRole("button", { name: /草稿箱/ }).click();
    const draftsRegion = page.getByRole("region", { name: "云端草稿", exact: true });
    await button(draftsRegion, "Re: Verify your account").click();
    await button(draftsRegion, "继续编辑").click();
    await field(dock, "纯文本正文").waitFor({ state: "visible" });
    assert.equal(await field(dock, "纯文本正文").inputValue(), "这是保存在云端的一体化草稿");

    // Expand to focus mode, restore, and direct-send without any mandatory pre-send checkbox
    await button(dock, "展开专注写信").click();
    await button(dock, "还原停靠写信").click();
    await button(dock, "发送").click();
    await dock.getByRole("status").filter({ hasText: "渠道已接受（未确认送达）" }).waitFor();
    assert.equal(sendCalls(f).length, 1);

    // Check sent receipt directly inside left rail 已发送
    await button(dock, "关闭写信窗口").click();
    await page.getByRole("button", { name: /已发送/ }).click();
    const sentRegion = page.getByRole("region", { name: "发送记录", exact: true });
    await button(sentRegion, "Re: Verify your account").click();
    await sentRegion.getByRole("article", { name: "发送详情", exact: true }).getByText("这是保存在云端的一体化草稿", { exact: true }).waitFor();

    // Mobile full-screen compose check
    await button(page, "写信").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await dock.waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await h?.close();
    await f.close();
  }
});
