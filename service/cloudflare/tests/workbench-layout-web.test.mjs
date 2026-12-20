import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createHarness, PASSWORD } from './runtime-harness.mjs';
import { providerFixture } from './provider-fixture.mjs';
import { navigateWorkbench, openTools } from './workbench-navigation-driver.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const views = ['聚合收件箱', '设置', 'Agent 服务', 'Agent 任务', 'Agent 线程', '账户'];
const moreItems = ['Agent 服务', 'Agent 任务', 'Agent 线程'];
const removedMoreItems = [
  '订阅邮件', '收件规则', '联系人', '普通邮箱', '账户', '平台管理',
  'AI 与翻译设置', 'API Key', 'Agent 邮箱', 'WorkBuddy 邮箱',
];

test('Workbench: responsive sections and keyboard accessible account menu for long identities', { timeout: 180000 }, async () => {
  const fixture = await providerFixture();
  let browser, h;
  try {
    h = await createHarness(fixture.bindings, true);
    const user = await h.register('long-account-' + 'x'.repeat(51));
    await h.db.prepare('INSERT INTO platform_admins(user_id, created_at) VALUES (?, unixepoch())').bind(user.id).run();
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    const page = await browser.newPage();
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
    const primary = ['聚合收件箱', '设置'];
    assert.equal(await button(nav, '聚合收件箱').getAttribute('aria-current'), 'page');
    await button(nav, '已加星标').waitFor();
    await button(nav, '草稿箱').waitFor();
    await button(nav, '已发送').waitFor();
    await button(nav, '发送队列').waitFor();
    assert.equal(await nav.getByRole('button', { name: '写信', exact: true }).count(), 0, 'Compose CTA moved out of left sidebar');
    await button(page, '写信').click();
    const composeDock = page.getByRole('region', { name: '写信窗口', exact: true });
    await composeDock.waitFor();
    await button(composeDock, '最小化写信窗口').click();
    await button(composeDock, '还原写信窗口').click();
    await button(composeDock, '关闭写信窗口').click();
    await composeDock.waitFor({ state: 'hidden' });
    await button(page, '创建邮箱').click();
    const createDialog = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    await createDialog.waitFor();
    await button(createDialog, '创建邮箱').waitFor();
    await page.keyboard.press('Escape');
    await createDialog.waitFor({ state: 'hidden' });
    await button(nav, '更多').press('Enter');
    const tools = page.getByRole('dialog', { name: '更多功能' });
    await tools.waitFor();
    for (const name of moreItems) await button(tools, name).waitFor();
    for (const removed of removedMoreItems) {
      assert.equal(await button(tools, removed).count(), 0, `${removed} must be removed from More dialog`);
    }
    await shot('rail-tools');
    await page.keyboard.press('Escape');
    await tools.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '更多');
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [i, name] of views.entries()) {
        if (primary.includes(name)) await button(nav, name).click();
        else await navigateWorkbench(page, name);
        await page.getByRole('heading', { name: name + '工作区', exact: true }).waitFor();
        if (name === '账户') {
          assert.equal(await trigger.getAttribute('aria-current'), 'page');
          assert.equal(await nav.locator('[aria-current="page"]').count(), 0);
        } else {
          const selected = primary.includes(name) ? name : '更多';
          assert.equal(await button(nav, selected).getAttribute('aria-current'), 'page');
          assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
        }
        if (name === '设置') {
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
        } else {
          await page.locator('#workspace-content h2:visible').first().waitFor();
        }
        const admin = page.getByRole('region', { name: '平台管理', exact: true });
        assert.equal(await admin.count(), 0, name + ' must not retain an orphan admin panel');
        if (name === '聚合收件箱') {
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
        if (tooWide.length) overflows.push({ width, name, tooWide });
      }
    }
    assert.deepEqual(overflows, []);
    for (const width of [320, 360, 390, 540]) {
      await page.setViewportSize({ width, height: 800 });
      await shot('compact-' + width);
      assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'No clipped shortcuts at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 900 });
    await openTools(page);
    await shot('mobile-navigation');
    await page.keyboard.press('Escape');
    await tools.waitFor({ state: 'hidden' });
    await button(nav, '聚合收件箱').click();
    assert.equal(await page.getByRole('button', { name: '新增供应商', exact: true }).count(), 0);
    assert.equal(await button(nav, '更多').getAttribute('aria-expanded'), 'false');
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
    await navigateWorkbench(page, 'Agent 任务');
    await openTools(page);
    assert.equal(await button(tools, 'Agent 任务').getAttribute('aria-current'), 'page');
    await page.keyboard.press('Escape');
    await tools.waitFor({ state: 'hidden' });
    await trigger.click();
    await accountRegion.waitFor();
    await button(accountRegion.getByRole('region', { name: '当前登录身份', exact: true }), '退出登录').click();
    await button(page, '登录').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await h?.close(); await fixture.close(); }
});
