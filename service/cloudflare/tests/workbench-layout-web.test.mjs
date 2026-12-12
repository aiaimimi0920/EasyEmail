import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createHarness, PASSWORD } from './runtime-harness.mjs';
import { providerFixture } from './provider-fixture.mjs';
import { navigateWorkbench, openTools } from './workbench-navigation-driver.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const views = ['邮箱管理', '聚合收件箱', '写信与发送记录', '联系人', '订阅邮件', '收件规则', '普通邮箱',
  'Agent 服务', 'Agent 邮箱', 'Agent 任务', 'Agent 线程', 'WorkBuddy 邮箱', 'AI 与翻译设置', 'API Key', '账号安全', '平台管理'];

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
    const trigger = button(page, '账号菜单');
    const popup = page.getByRole('menu', { name: '账号菜单' });
    const logout = page.getByRole('menuitem', { name: '退出登录', exact: true });
    const primary = ['写信与发送记录', '聚合收件箱', '邮箱管理'];
    const entries = [...primary, '更多'];
    assert.deepEqual(await nav.getByRole('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))), entries);
    assert.equal(await button(nav, '聚合收件箱').getAttribute('aria-current'), 'page');
    await button(page, '添加或同步邮箱').click();
    await button(page, '分配随机邮箱').waitFor();
    await button(nav, '更多').press('Enter');
    const tools = page.getByRole('dialog', { name: '更多功能' });
    await tools.waitFor();
    for (const name of views.filter(value => !primary.includes(value))) await button(tools, name).waitFor();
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
        const selected = primary.includes(name) ? name : '更多';
        assert.equal(await button(nav, selected).getAttribute('aria-current'), 'page');
        assert.equal(await nav.locator('[aria-current="page"]').count(), 1);
        await page.locator('#workspace-content h2:visible').first().waitFor();
        const admin = page.getByRole('region', { name: '平台管理', exact: true });
        assert.equal(await admin.count(), name === '平台管理' ? 1 : 0, name + ' must not retain an orphan admin panel');
        if (name === '邮箱管理') {
          await button(page, '分配随机邮箱').waitFor();
          const options = button(page, '分配选项');
          await options.click();
          await page.getByLabel('命名方式', { exact: true }).waitFor();
          await options.click();
          assert.equal(await page.getByLabel('命名方式', { exact: true }).isVisible(), false);
          assert.equal(await page.locator('.empty-directory').count(), 0);
          assert.equal(await page.getByLabel('已有邮箱地址', { exact: true }).isVisible(), false);
        }
        if (name === '写信与发送记录') {
          const entry = button(nav, name);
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
          assert.ok(contrast >= 4.5, 'The active compose label must stay readable on hover');
        }
        if (name === '聚合收件箱') {
          assert.equal(await button(page, '批量归档').isVisible(), false);
          const sender = page.getByLabel('发件人筛选', { exact: true });
          assert.equal(await sender.isVisible(), false);
          assert.equal(await page.getByLabel('邮件来源', { exact: true }).isVisible(), false);
          await button(page, '更多筛选').click();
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
    await button(nav, '邮箱管理').click();
    assert.equal(await page.getByRole('button', { name: '新增供应商', exact: true }).count(), 0);
    assert.equal(await button(nav, '更多').getAttribute('aria-expanded'), 'false');
    for (const width of [390, 1440, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.getByText('退出登录', { exact: true }).count(), 0);
      await trigger.press('Enter');
      await popup.waitFor();
      await logout.waitFor();
      assert.ok((await popup.innerText()).includes(user.username));
      assert.ok(await popup.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && el.scrollWidth <= el.clientWidth;
      }));
      await shot('menu-' + width);
      await page.keyboard.press('Escape');
      await popup.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '账号菜单');
    }
    await navigateWorkbench(page, 'Agent 任务');
    await openTools(page);
    assert.equal(await button(tools, 'Agent 任务').getAttribute('aria-current'), 'page');
    await page.keyboard.press('Escape');
    await trigger.click();
    await popup.getByRole('menuitem', { name: /账号安全/ }).click();
    await page.getByRole('region', { name: '账号安全' }).waitFor();
    await trigger.click();
    await logout.click();
    await button(page, '登录').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await h?.close(); await fixture.close(); }
});
