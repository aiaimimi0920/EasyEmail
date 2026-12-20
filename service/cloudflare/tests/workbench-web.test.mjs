import { navigateWorkbench, checkAdminEntry } from "./workbench-navigation-driver.mjs";
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createHarness, PASSWORD } from './runtime-harness.mjs';
import { allocate, cfMail, providerFixture } from './provider-fixture.mjs';

test('Web workbench: real owned cache, split reading, scoped settings, retained draft and narrow navigation', { timeout: 120000 }, async () => {
  const fixture = await providerFixture();
  let h, browser, page;
  try {
    h = await createHarness(fixture.bindings, true);
    const user = await h.register('workbench-alice');
    const box = (await allocate(h, user.cookie)).body.mailbox;
    const time = minutes => new Date(Date.now() - minutes * 60000).toISOString().slice(0, 19).replace('T', ' ');
    const samples = [
      ['lin@example.test', '下周设计评审 · 议程与材料'],
      ['studio@example.test', '工作室周报：从草图到原型'],
      ['mira@example.test', 'Re: 新版图标确认'],
      ['calendar@example.test', '日程提醒：周五团队例会'],
      ['hello@example.test', '十二月的阅读清单'],
      ['events@example.test', '线下分享会报名成功'],
    ];
    fixture.messages.set(box.address, [cfMail(box.address, 1, 'Your verification code is 724681.', time(0)),
      ...samples.map(([sender, subject], i) => ({
        ...cfMail(box.address, i + 2, '大家好，\n\n下周的评审安排在周二下午三点，地点是二楼会议室。\n\n我们会先看新版收件箱，再一起确认移动端的阅读体验。请在周一前把需要讨论的问题发给我。\n\n林', time(20 + i * 58)),
        sender, subject, html: '', attachments: [],
      }))]);
    assert.equal((await h.request(`/api/v1/mailboxes/${box.id}/sync`, { cookie: user.cookie, method: 'POST', body: {} })).status, 200);
    const other = await h.register('workbench-bob');
    await allocate(h, other.cookie);
    const calls = fixture.calls.length;
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH
      ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(h.baseUrl.href);
    await page.getByLabel('用户名', { exact: true }).fill(user.username);
    await page.getByLabel('密码', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('navigation', { name: '邮件工作台', exact: true }).waitFor();
    await checkAdminEntry(page, false);
    assert.equal(await page.getByRole('heading', { name: 'API Key', exact: true }).isVisible(), false);
    const action = name => page.getByRole('button', { name, exact: true });
    const inbox = page.getByRole('region', { name: '聚合邮件' });
    await inbox.getByText('已加载 7 封', { exact: true }).waitFor();
    assert.equal(await inbox.getByTestId('mail-body').count(), 0);
    assert.equal(await inbox.getByTestId('message-reading-pane').isVisible(), true);
    await inbox.getByRole('heading', { name: '选择一封邮件', exact: true }).waitFor();
    await page.screenshot({ path: path.join(h.directory, 'home.png') });
    await action('更多筛选').click();
    await inbox.getByLabel('阅读状态', { exact: true }).selectOption('false');
    await action('应用筛选').click();
    await inbox.getByText('已加载 7 封', { exact: true }).waitFor();
    await action('更多筛选').click();
    await inbox.getByLabel('星标筛选', { exact: true }).selectOption('true');
    await action('应用筛选').click();
    await inbox.getByText('已加载 0 封', { exact: true }).waitFor();
    await action('清除筛选').click();
    await action(samples[0][1]).click();
    await inbox.getByTestId('mail-body').waitFor();
    await inbox.getByRole('button', { name: '转给 Agent', exact: true }).click();
    const handoffDialog = page.getByRole('dialog', { name: '派发任务给 Agent', exact: true });
    await handoffDialog.waitFor();
    assert.ok((await handoffDialog.getByLabel('任务主题', { exact: true }).inputValue()).includes(samples[0][1]));
    await page.keyboard.press('Escape');
    await handoffDialog.waitFor({ state: 'hidden' });
    assert.equal(await inbox.getByRole('button', { name: '生成要点摘要与待办' }).count(), 0);
    await page.screenshot({ path: path.join(h.directory, 'home-reading.png') });
    await inbox.getByText('AI 摘要与回复', { exact: true }).click();
    assert.equal(await action('生成要点摘要与待办').isDisabled(), true);
    await inbox.getByText('AI 摘要与回复', { exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await action('搜索邮件').isVisible(), false, 'Mobile reader shows the letter instead of list filters');
    assert.ok((await inbox.getByTestId('mail-body').boundingBox()).y < 430, 'Keep the letter above the fold on mobile');
    await page.screenshot({ path: path.join(h.directory, 'home-reader-mobile.png') });
    await action('返回邮件列表').click();
    await action('搜索邮件').waitFor();
    assert.equal(await action(samples[0][1]).evaluate(element => element === document.activeElement), true);
    await page.screenshot({ path: path.join(h.directory, 'home-mobile.png') });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole('link', { name: '跳到工作区', exact: true }).focus(); await page.keyboard.press('Enter');
    assert.equal(await page.locator('#workspace-content').evaluate(element => element === document.activeElement), true);
    await action('创建邮箱').click();
    const createDialog = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    await createDialog.waitFor();
    await createDialog.getByRole('button', { name: /已创建邮箱/ }).click();
    await createDialog.getByRole('list', { name: '已创建邮箱列表', exact: true }).getByText(box.address, { exact: true }).waitFor();
    assert.equal(fixture.calls.length, calls);
    await createDialog.getByRole('button', { name: '写信', exact: true }).click();
    await createDialog.waitFor({ state: 'hidden' });
    const composeDock = page.getByRole('region', { name: '写信窗口', exact: true });
    await composeDock.waitFor();
    await composeDock.getByLabel('邮件主题', { exact: true }).fill('Retained local workbench draft');
    await composeDock.getByLabel('纯文本正文', { exact: true }).fill('Never send this UI test draft.');
    await composeDock.getByRole('button', { name: '关闭写信窗口', exact: true }).click();
    await composeDock.waitFor({ state: 'hidden' });
    await navigateWorkbench(page, "全部任务");
    await page.getByRole('heading', { name: 'Agent工作区', exact: true }).waitFor();
    await action('聚合收件箱').click();
    await page.getByRole('button', { name: '写信', exact: true }).click();
    await composeDock.waitFor();
    assert.equal(await composeDock.getByLabel('邮件主题', { exact: true }).inputValue(), 'Retained local workbench draft');
    await composeDock.getByRole('button', { name: '关闭写信窗口', exact: true }).click();
    await composeDock.waitFor({ state: 'hidden' });
    await navigateWorkbench(page, 'API Key');
    await page.getByRole('tab', { name: 'API Key', selected: true, exact: true }).waitFor();
    await action('新建密钥').waitFor();
    await action('聚合收件箱').click();
    await action('Verify your account').click();
    await inbox.getByTestId('mail-body').waitFor();
    const list = await inbox.getByTestId('message-list-pane').boundingBox();
    const reading = await inbox.getByTestId('message-reading-pane').boundingBox();
    assert.ok(list && reading && reading.x >= list.x + list.width - 2, 'Desktop must show side-by-side reading');
    assert.ok(reading.width >= 720, 'Keep the reading area wider than half the screen');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await action('返回邮件列表').click();
    await action('Verify your account').waitFor();
    assert.equal(await action('Verify your account').evaluate(element => element === document.activeElement), true);
    assert.equal(fixture.calls.length, calls, 'Opening cached mail must not sync providers');
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE mailbox_id=? AND is_read=1').bind(box.id).first()).n, 0);
    assert.deepEqual(errors, []);
    assert.equal(fixture.calls.filter(call => call.path.includes('send_mail')).length, 0);
    console.log(`Web workbench evidence: ${h.directory}`);
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(h.directory, 'workbench-failure.png'), fullPage: true });
    throw error;
  } finally { await browser?.close(); await h?.close(); await fixture.close(); }
});
