import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createHarness, PASSWORD } from './runtime-harness.mjs';
import { providerFixture } from './provider-fixture.mjs';
import { navigateWorkbench } from './workbench-navigation-driver.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const views = [
  { nav: '聚合收件箱', heading: '聚合收件箱工作区', primary: true },
  { nav: '全部任务', heading: 'Agent工作区', primary: true },
  { nav: '设置', heading: '设置工作区', primary: true },
  { nav: '账户', heading: '账户工作区', primary: false },
];

test('Workbench: two-zone Mail/Agent rail, Account Agent auth, and responsive layout', { timeout: 180000 }, async () => {
  const fixture = await providerFixture();
  let browser, h;
  try {
    h = await createHarness(fixture.bindings, true);
    const user = await h.register('long-account-' + 'x'.repeat(51));
    await h.db.prepare('INSERT INTO platform_admins(user_id, created_at) VALUES (?, unixepoch())').bind(user.id).run();
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [], overflows = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    const shot = async name => {
      if (process.env.EASYEMAIL_LAYOUT_SHOTS === '1') await page.screenshot({ path: path.join(h.directory, name + '.png') });
    };
    console.log('Workbench layout evidence:', h.directory);
    await page.goto(h.baseUrl.href);
    await page.getByLabel('用户名', { exact: true }).fill(user.username);
    await page.getByLabel('密码', { exact: true }).fill(PASSWORD);
    await button(page, '登录').click();
    const nav = page.getByRole('navigation', { name: '邮件工作台' });
    await nav.waitFor();
    const trigger = button(page.locator('.workbench-account'), '账户');

    // Verify Two-Zone Sidebar structure: Mail zone (✦ +) and Agent zone (+), no top Create button, no More dialog.
    assert.equal(await page.locator('.workbench-brand').getByRole('button', { name: '创建邮箱', exact: true }).count(), 0);
    assert.equal(await nav.getByRole('button', { name: '更多', exact: true }).count(), 0);
    assert.equal(await nav.getByRole('button', { name: 'Agent 管理', exact: true }).count(), 0);
    assert.equal(await nav.getByRole('button', { name: '写信', exact: true }).count(), 0);
    const mailZone = nav.getByRole('region', { name: '邮箱', exact: true });
    const agentZone = nav.getByRole('region', { name: 'Agent', exact: true });
    await mailZone.waitFor();
    await agentZone.waitFor();
    assert.equal(await button(mailZone, '聚合收件箱').getAttribute('aria-current'), 'page');
    await button(mailZone, '已加星标').waitFor();
    await button(mailZone, '草稿箱').waitFor();
    await button(mailZone, '已发送').waitFor();
    await button(mailZone, '发送队列').waitFor();
    await button(agentZone, '全部任务').waitFor();
    await button(agentZone, '进行中').waitFor();
    await button(agentZone, '已完成').waitFor();

    // Compose dock open/minimize/restore/close
    await button(page, '写信').click();
    const composeDock = page.getByRole('region', { name: '写信窗口', exact: true });
    await composeDock.waitFor();
    await button(composeDock, '最小化写信窗口').click();
    await button(composeDock, '还原写信窗口').click();
    await button(composeDock, '关闭写信窗口').click();
    await composeDock.waitFor({ state: 'hidden' });

    // Zone 1 actions: Sparkles (创建邮箱) & Plus (绑定外部邮箱)
    await button(mailZone, '创建邮箱').click();
    const createDialog = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    await createDialog.waitFor();
    await button(createDialog, '创建邮箱').waitFor();
    await page.keyboard.press('Escape');
    await createDialog.waitFor({ state: 'hidden' });

    await button(mailZone, '绑定外部邮箱').click();
    const mailBindDialog = page.getByRole('dialog', { name: '绑定外部邮箱', exact: true });
    await mailBindDialog.waitFor();
    await page.keyboard.press('Escape');
    await mailBindDialog.waitFor({ state: 'hidden' });

    // Zone 2 action: Plus (绑定外部 Agent) -> bind Meta Muse Ops -> immediately appears under 我的 Agent
    await button(agentZone, '绑定外部 Agent').click();
    const agentBindDialog = page.getByRole('dialog', { name: '绑定外部 Agent', exact: true });
    await agentBindDialog.waitFor();
    await agentBindDialog.getByLabel('Agent 名称', { exact: true }).fill('Meta Muse Ops');
    await agentBindDialog.getByLabel('Agent 邮箱', { exact: true }).fill('ops@muse.ai');
    await agentBindDialog.getByRole('button', { name: '保存绑定', exact: true }).click();
    await agentBindDialog.waitFor({ state: 'hidden' });
    const myAgents = nav.getByRole('region', { name: '我的 Agent', exact: true });
    await myAgents.getByRole('button', { name: /Meta Muse Ops/ }).click();
    await page.getByRole('heading', { name: 'Agent工作区', exact: true }).waitFor();
    assert.equal(await button(page, '写信').count(), 0, 'Agent workspace must not render a Compose button');
    await button(page, '派发任务').click();
    const dispatchDialog = page.getByRole('dialog', { name: '派发任务给 Agent', exact: true });
    await dispatchDialog.waitFor();
    await page.keyboard.press('Escape');
    await dispatchDialog.waitFor({ state: 'hidden' });

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [i, item] of views.entries()) {
        if (item.primary) await button(nav, item.nav).click();
        else await navigateWorkbench(page, item.nav);
        await page.getByRole('heading', { name: item.heading, exact: true }).waitFor();
        if (item.nav === '账户') {
          assert.equal(await trigger.getAttribute('aria-current'), 'page');
          assert.equal(await nav.locator('[aria-current="page"]').count(), 0);
          assert.equal(await button(page, '写信').count(), 0, 'Account page must not render a Compose button');
          const accountRegion = page.getByRole('region', { name: '账户', exact: true });
          await accountRegion.getByRole('region', { name: '外部邮箱认证', exact: true }).waitFor();
          const agentAuth = accountRegion.getByRole('region', { name: '外部 Agent 认证', exact: true });
          await agentAuth.waitFor();
          await agentAuth.getByText('Meta Muse Ops', { exact: true }).waitFor();
          await agentAuth.getByText('ops@muse.ai', { exact: true }).waitFor();
        } else {
          assert.equal(await button(nav, item.nav).getAttribute('aria-current'), 'page');
          assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
        }
        if (item.nav === '设置') {
          const settingsRegion = page.getByRole('region', { name: '设置', exact: true });
          await settingsRegion.waitFor();
          assert.equal(await button(page, '写信').count(), 0, 'Settings page must not render a Compose button');
          const header = settingsRegion.locator('header.workbench-heading');
          const aiTab = header.getByRole('tab', { name: 'AI 与翻译设置', exact: true });
          const keysTab = header.getByRole('tab', { name: 'API Key', exact: true });
          await aiTab.waitFor();
          await keysTab.waitFor();
          await aiTab.click();
          await settingsRegion.getByText('AI 助手', { exact: true }).waitFor();
          await settingsRegion.getByText('邮件翻译', { exact: true }).waitFor();
          await keysTab.click();
          await button(settingsRegion, '新建密钥').click();
          const keyDialog = page.getByRole('dialog', { name: '新建密钥', exact: true });
          await keyDialog.waitFor();
          assert.equal(await keyDialog.getByRole('radio', { name: '全部权限', exact: true }).isChecked(), true);
          await keyDialog.getByRole('radiogroup', { name: '权限', exact: true }).getByText('自定义', { exact: true }).click();
          await keyDialog.getByRole('checkbox', { name: '邮件只读', exact: true }).waitFor();
          await keyDialog.getByRole('checkbox', { name: 'Agent 自动化', exact: true }).waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
          await keyDialog.getByRole('button', { name: '取消', exact: true }).click();
          await keyDialog.waitFor({ state: 'hidden' });
          await aiTab.click();
        }
        const admin = page.getByRole('region', { name: '平台管理', exact: true });
        assert.equal(await admin.count(), 0, item.nav + ' must not retain an orphan admin panel');
        if (item.nav === '聚合收件箱') {
          const entry = button(page, '写信');
          await entry.hover();
          const contrast = await entry.evaluate(async element => {
            await Promise.all(element.getAnimations().map(animation => animation.finished));
            const style = getComputedStyle(element);
            const ctx = document.createElement('canvas').getContext('2d');
            const luminance = color => {
              ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
              const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, value => {
                const v = value / 255;
                return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              });
              return .2126 * r + .7152 * g + .0722 * b;
            };
            const bg = luminance(style.backgroundColor), fg = luminance(style.color);
            return (Math.max(bg, fg) + .05) / (Math.min(bg, fg) + .05);
          });
          assert.ok(contrast >= 4.5, 'The compose trigger label must stay readable on hover');
          assert.equal(await button(page, '批量归档').isVisible(), false);
          assert.equal(await page.getByRole('button', { name: '未读', exact: true }).count(), 0);
          assert.equal(await page.getByRole('button', { name: '星标', exact: true }).count(), 0);
          const listPane = page.getByTestId('message-list-pane');
          const beforeBox = await listPane.boundingBox();
          const sender = page.getByLabel('发件人筛选', { exact: true });
          assert.equal(await sender.isVisible(), false);
          assert.equal(await page.getByLabel('邮件来源', { exact: true }).isVisible(), false);
          await button(page, '更多筛选').click();
          const afterBox = await listPane.boundingBox();
          assert.ok(beforeBox && afterBox && Math.abs(beforeBox.y - afterBox.y) <= 1, 'Filter popover must not shift inbox layout');
          await sender.fill('news@example.test');
          await button(page, '收起筛选').click();
          assert.equal(await sender.inputValue(), 'news@example.test');
        }
        await shot(`view-${width}-${i}`);
        const tooWide = await page.evaluate(() => ['html', '.workbench-rail', '#workspace-content'].filter(selector => {
          const node = document.querySelector(selector);
          return node.scrollWidth > node.clientWidth + 1;
        }));
        if (tooWide.length) overflows.push({ width, name: item.nav, tooWide });
      }
    }
    assert.deepEqual(overflows, []);
    for (const width of [320, 360, 390, 540]) {
      await page.setViewportSize({ width, height: 800 });
      await shot('compact-' + width);
      assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'No clipped shortcuts at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await button(page, '展开邮箱列表').click();
    await page.getByRole('region', { name: '我的 Agent', exact: true }).getByRole('button', { name: /Meta Muse Ops/ }).waitFor();
    await shot('mobile-navigation');
    await button(page, '关闭邮箱列表').click();
    await button(nav, '聚合收件箱').click();
    assert.equal(await page.getByRole('button', { name: '新增供应商', exact: true }).count(), 0);
    assert.equal(await page.getByText('退出登录', { exact: true }).count(), 0);
    await trigger.press('Enter');
    const accountRegion = page.getByRole('region', { name: '账户', exact: true });
    await accountRegion.waitFor();
    assert.equal(await page.getByRole('menu').count(), 0);
    assert.equal(await trigger.getAttribute('aria-current'), 'page');
    for (const width of [390, 1440, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok((await accountRegion.innerText()).includes(user.username));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await shot('account-direct-' + width);
    }
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await button(accountRegion.getByRole('region', { name: '当前登录身份', exact: true }), '退出登录').click();
    await button(page, '登录').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await h?.close(); await fixture.close(); }
});
