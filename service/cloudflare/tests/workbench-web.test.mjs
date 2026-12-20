import { navigateWorkbench, checkAdminEntry } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, PASSWORD } from "./runtime-harness.mjs";
import { allocate, cfMail, providerFixture } from "./provider-fixture.mjs";

test("Web workbench: conversation-mode inbox, switcher filter, thread reader, handoff to task, and responsive layout", { timeout: 120000 }, async () => {
  const fixture = await providerFixture();
  let h, browser, page;
  try {
    h = await createHarness(fixture.bindings, true);
    const user = await h.register("workbench-alice");
    const box = (await allocate(h, user.cookie)).body.mailbox;
    const time = minutes => new Date(Date.now() - minutes * 60000).toISOString().slice(0, 19).replace("T", " ");
    const samples = [
      ["lin@example.test", "下周设计评审 · 议程与材料"],
      ["studio@example.test", "工作室周报：从草图到原型"],
      ["mira@example.test", "Re: 新版图标确认"],
    ];
    fixture.messages.set(box.address, [
      cfMail(box.address, 1, "Your verification code is 724681.", time(0)),
      ...samples.map(([sender, subject], i) => ({
        ...cfMail(box.address, i + 2, "大家好，下周的评审安排在周二下午三点。", time(20 + i * 58)),
        sender,
        subject,
        html: "",
        attachments: [],
      })),
    ]);
    assert.equal((await h.request(`/api/v1/mailboxes/${box.id}/sync`, { cookie: user.cookie, method: "POST", body: {} })).status, 200);

    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));

    await page.goto(h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(user.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByRole("navigation", { name: "邮件工作台", exact: true }).waitFor();
    await checkAdminEntry(page, false);

    const inbox = page.getByRole("region", { name: "聚合邮件", exact: true });
    await inbox.getByRole("heading", { name: "选择一个会话", exact: true }).waitFor();

    // Open conversation and verify side-by-side reader + OTP + inline reply + task handoff
    await inbox.getByRole("button", { name: samples[0][1], exact: true }).click();
    await inbox.getByTestId("mail-body").waitFor();
    const listBox = await inbox.getByTestId("message-list-pane").boundingBox();
    const readBox = await inbox.getByTestId("message-reading-pane").boundingBox();
    assert.ok(listBox && readBox && readBox.x >= listBox.x + listBox.width - 2, "Desktop must show side-by-side conversation reading");
    assert.ok(readBox.width >= 900, "Zero-sidebar Plan B gives full width to reader");

    // Handoff to Task opens unified 发信 modal on 编写任务 tab with prefilled title
    await inbox.getByRole("button", { name: "转给任务委派", exact: true }).click();
    const composeDialog = page.getByRole("dialog", { name: "发信", exact: true });
    await composeDialog.waitFor();
    assert.equal(await composeDialog.getByRole("radio", { name: "编写任务", exact: true }).isChecked(), true);
    assert.ok((await composeDialog.getByLabel("任务标题", { exact: true }).inputValue()).includes(samples[0][1]));
    await page.keyboard.press("Escape");
    await composeDialog.waitFor({ state: "hidden" });

    // Search filters conversation list
    const search = page.getByLabel("搜索会话", { exact: true });
    await search.fill("724681");
    await inbox.getByRole("button", { name: "Verify your account", exact: true }).waitFor();
    await search.fill("");

    // Mobile narrow layout switches cleanly between list and thread reader
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await inbox.getByRole("button", { name: "返回会话列表", exact: true }).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await inbox.getByRole("button", { name: "返回会话列表", exact: true }).click();
    await inbox.getByRole("button", { name: samples[0][1], exact: true }).waitFor();

    // Settings API Key tab navigation
    await page.setViewportSize({ width: 1440, height: 960 });
    await navigateWorkbench(page, "API Key");
    await page.getByRole("tab", { name: "API Key", selected: true, exact: true }).waitFor();
    await page.getByRole("button", { name: "新建密钥", exact: true }).waitFor();
    await page.screenshot({ path: path.join(h.directory, "home.png") });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await h?.close();
    await fixture.close();
  }
});
