import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { createHarness, PASSWORD } from "./runtime-harness.mjs";
import { providerFixture } from "./provider-fixture.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });

test("Workbench: Plan B zero-sidebar NMail topbar, 3-color switcher, 4-lane swimlane, FAB modal, and responsive layout", { timeout: 180000 }, async () => {
  const fixture = await providerFixture();
  let browser, h;
  try {
    h = await createHarness(fixture.bindings, true);
    const user = await h.register("long-account-" + "x".repeat(51));
    await h.db.prepare("INSERT INTO platform_admins(user_id, created_at) VALUES (?, unixepoch())").bind(user.id).run();
    browser = await chromium.launch({
      executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));

    await page.goto(h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(user.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await button(page, "登录").click();

    const nav = page.getByRole("navigation", { name: "邮件工作台", exact: true });
    await nav.waitFor();

    // Plan B: Zero left sidebar, NMail brand button, segmented 收件箱 / 任务, no legacy folder items
    assert.equal(await page.locator("aside.workbench-rail").count(), 0);
    const brandBtn = button(page, "NMail");
    await brandBtn.waitFor();
    assert.equal((await brandBtn.innerText()).trim(), "NMail");
    assert.equal(await nav.getByRole("button", { name: /^收件箱/ }).getAttribute("aria-current"), "page");
    assert.equal(await page.getByRole("button", { name: "已加星标", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "草稿箱", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "回收站", exact: true }).count(), 0);

    // Switcher button shows 全部邮箱 with NO dot before it; zero counts are hidden on segmented nav
    const switcher = button(page, "切换邮箱或 Agent");
    assert.equal((await switcher.innerText()).trim(), "全部邮箱");
    assert.equal(await switcher.locator(".nm-dot").count(), 0);
    assert.equal((await nav.getByRole("button", { name: "任务", exact: true }).innerText()).trim(), "任务");

    // Topbar consolidates Create & Bind actions inside the Switcher popover instead of standalone icon clutter
    assert.equal(await page.locator(".workbench-topbar").getByRole("button", { name: "创建邮箱", exact: true }).count(), 0);
    assert.equal(await page.locator(".workbench-topbar").getByRole("button", { name: "绑定外部邮箱或 Agent", exact: true }).count(), 0);

    await switcher.click();
    const switcherPop = page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true });
    await switcherPop.getByRole("button", { name: "创建邮箱", exact: true }).click();
    const createDialog = page.getByRole("dialog", { name: "创建邮箱", exact: true });
    await createDialog.waitFor();
    await page.keyboard.press("Escape");
    await createDialog.waitFor({ state: "hidden" });
    assert.equal(await switcher.evaluate(el => getComputedStyle(el).outlineStyle), "none");

    // Clicking search input with mouse must not draw a 2px outer neon outline ring
    const searchInput = page.getByLabel("搜索会话", { exact: true });
    await searchInput.click();
    assert.equal(await searchInput.evaluate(el => getComputedStyle(el).outlineStyle), "none");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(await searchInput.evaluate(el => document.activeElement === el && getComputedStyle(el).outlineStyle !== "none"), true);
    const emptyState = page.getByText("尚无收信邮箱", { exact: true });
    await emptyState.waitFor();
    const [listBox, emptyBox] = await Promise.all([page.getByTestId("message-list-pane").boundingBox(), emptyState.boundingBox()]);
    assert.ok(Math.abs(emptyBox.y - (listBox.y + listBox.height / 2)) < 75, "An empty list should not push actions below the fold");

    // Bind External Mail & Bind External Agent via Switcher popover actions
    await switcher.click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "绑定外部邮箱", exact: true }).click();
    const mailBindDialog = page.getByRole("dialog", { name: "绑定外部邮箱", exact: true });
    await mailBindDialog.waitFor();
    await page.keyboard.press("Escape");
    await mailBindDialog.waitFor({ state: "hidden" });

    await switcher.click();
    await page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true }).getByRole("button", { name: "绑定外部 Agent", exact: true }).click();
    const agentBindDialog = page.getByRole("dialog", { name: "绑定外部 Agent", exact: true });
    await agentBindDialog.waitFor();
    await agentBindDialog.getByLabel("Agent 名称", { exact: true }).fill("Meta Muse Ops");
    await agentBindDialog.getByLabel("Agent 邮箱", { exact: true }).fill("ops@muse.ai");
    await agentBindDialog.getByRole("button", { name: "保存绑定", exact: true }).click();
    await agentBindDialog.waitFor({ state: "hidden" });

    // Switcher dropdown now includes Agent category
    await switcher.click();
    const pop = page.getByRole("listbox", { name: "邮箱与 Agent 筛选", exact: true });
    await pop.getByText("Meta Muse Ops", { exact: true }).waitFor();
    await page.keyboard.press("Escape");

    // Switch to Tasks 4-lane swimlane: NO ✦ create button, same + dual bind menu, 4 lanes visible
    await navigateWorkbench(page, "任务");
    await page.getByRole("region", { name: "任务泳道", exact: true }).waitFor();
    assert.equal(await button(page, "创建邮箱").count(), 0, "Tasks topbar must not include Create Mailbox button");
    await page.getByRole("region", { name: "待派发", exact: true }).waitFor();
    await page.getByRole("region", { name: "执行中", exact: true }).waitFor();
    await page.getByRole("region", { name: "待确认", exact: true }).waitFor();
    await page.getByRole("region", { name: "已完成", exact: true }).waitFor();

    // Top-right 发信 button sits inside .topbar-right to the left of 设置 (non-floating) and opens unified modal
    const composeBtn = page.locator(".topbar-right").getByRole("button", { name: "发信", exact: true });
    const settingsBtn = page.locator(".topbar-right").getByRole("button", { name: "设置", exact: true });
    const [composeRect, settingsRect] = await Promise.all([composeBtn.boundingBox(), settingsBtn.boundingBox()]);
    assert.ok(composeRect && settingsRect && composeRect.x + composeRect.width <= settingsRect.x, "发信 must sit to the left of 设置 in the top-right bar");
    assert.notEqual(await composeBtn.evaluate(el => getComputedStyle(el).position), "fixed");
    await composeBtn.click();
    const composeDialog = page.getByRole("dialog", { name: "发信", exact: true });
    await composeDialog.waitFor();
    assert.equal(await composeDialog.getByRole("radio", { name: "编写任务", exact: true }).isChecked(), true);
    await composeDialog.getByRole("radiogroup", { name: "发信类型", exact: true }).getByText("编写邮件", { exact: true }).click();
    await composeDialog.getByLabel("收件人", { exact: true }).waitFor();
    const activeSegSpan = composeDialog.locator(".n-segment input:checked + span").first();
    assert.notEqual(await activeSegSpan.evaluate(el => getComputedStyle(el).color), "rgb(217, 255, 56)");
    await page.keyboard.press("Escape");
    await composeDialog.waitFor({ state: "hidden" });
    assert.equal(await composeBtn.evaluate(el => getComputedStyle(el).outlineStyle), "none");

    // Settings view: NO 发信 FAB, Gateway tabs work
    await navigateWorkbench(page, "设置");
    const settingsRegion = page.getByRole("region", { name: "设置", exact: true });
    await settingsRegion.waitFor();
    assert.equal(await button(page, "发信").count(), 0, "Settings page must hide 发信 FAB");
    await settingsRegion.getByRole("tab", { name: "API Key", exact: true }).click();
    await button(settingsRegion, "新建密钥").waitFor();

    // Account view: NO 发信 FAB, shows External Mail & External Agent auth
    await navigateWorkbench(page, "账户");
    const accountRegion = page.getByRole("region", { name: "账户", exact: true });
    await accountRegion.waitFor();
    assert.equal(await button(page, "发信").count(), 0, "Account page must hide 发信 FAB");
    const agentAuth = accountRegion.getByRole("region", { name: "外部 Agent 认证", exact: true });
    await agentAuth.getByText("Meta Muse Ops", { exact: true }).waitFor();

    // Desktop & Mobile overflow checks across all views
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      for (const viewName of ["收件箱", "任务", "设置", "账户"]) {
        await navigateWorkbench(page, viewName);
        if (viewName === "收件箱") {
          const bar = await page.locator(".workbench-topbar").boundingBox();
          assert.ok(bar.height <= 104, `Header wrapped beyond two rows at ${width}px`);
        }
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
          true,
          `Overflow at ${width}px on ${viewName}`,
        );
      }
    }
    if (process.env.EASYEMAIL_LAYOUT_SHOTS === "1") {
      await page.setViewportSize({ width: 1440, height: 900 });
      await navigateWorkbench(page, "收件箱");
      await page.screenshot({ path: path.join(h.directory, "plan-b-inbox.png") });
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await h?.close();
    await fixture.close();
  }
});
