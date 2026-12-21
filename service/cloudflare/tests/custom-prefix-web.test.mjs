import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { mailboxDeleteFixture } from './mailbox-delete-fixture.mjs';
import { PASSWORD } from './runtime-harness.mjs';

async function setup(remoteOptions = {}) {
  const t = await mailboxDeleteFixture(true, null, remoteOptions); let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } }); page.setDefaultTimeout(10000);
    const errors = [], external = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => { if (!request.url().startsWith(t.h.baseUrl.origin)) external.push(request.url()); });
    await page.goto(t.h.baseUrl.href);
    await page.getByLabel('用户名', { exact: true }).fill(t.alice.username); await page.getByLabel('密码', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: '创建邮箱', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    await dialog.getByRole('button', { name: '自定义前缀', exact: true }).click();
    return { ...t, page, dialog, errors, external,
      writes: () => t.f.calls.filter((call) => call.path === '/cf/admin/custom_address' && call.method === 'POST'),
      async create() {
        const pending = page.waitForResponse((res) => res.url().endsWith('/api/v1/mailboxes') && res.request().method() === 'POST');
        await dialog.getByRole('button', { name: '创建邮箱', exact: true }).click(); return pending;
      },
      async close() { await browser.close(); await t.close(); } };
  } catch (error) { await browser?.close(); await t.close(); throw error; }
}

test('Chrome: exact custom address, invalid input, persistent unknown and read-only recovery reuse the existing creation guard', { timeout: 90000 }, async () => {
  const t = await setup(), { page, dialog } = t;
  try {
    await dialog.getByRole('combobox', { name: '域名', exact: true }).selectOption('cf.example.test');
    await dialog.getByLabel('邮箱前缀', { exact: true }).fill('Upper');
    assert.equal(await dialog.getByRole('button', { name: '创建邮箱', exact: true }).isDisabled(), true);
    assert.equal(t.writes().length, 0);
    await dialog.getByLabel('邮箱前缀', { exact: true }).fill('webchosen');
    const response = await t.create(); assert.equal(response.status(), 201);
    const box = (await response.json()).mailbox; assert.equal(box.address, 'webchosen@cf.example.test');
    await dialog.getByText('webchosen@cf.example.test', { exact: true }).waitFor();
    await dialog.getByLabel('邮箱前缀', { exact: true }).fill('weblost');
    t.f.modes.set('/cf/admin/custom_address', 'lose-response');
    assert.equal((await t.create()).status(), 202);
    await dialog.getByRole('status').filter({ hasText: '创建结果待确认：unknown' }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: '自定义前缀', exact: true }).isDisabled(), true);
    assert.equal(await dialog.getByLabel('邮箱前缀', { exact: true }).isDisabled(), true);
    const row = await t.h.db.prepare("SELECT * FROM mailbox_creations WHERE state='unknown'").first();
    await page.reload();
    await page.getByRole('button', { name: '切换邮箱或 Agent', exact: true }).click();
    await page.getByRole('listbox', { name: '邮箱与 Agent 筛选', exact: true }).getByRole('button', { name: '创建邮箱', exact: true }).click();
    const reopened = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    await reopened.getByRole('status').filter({ hasText: 'weblost@cf.example.test' }).waitFor();
    const checked = page.waitForResponse((res) => res.url().endsWith(`/mailbox-creations/${row.mailbox_id}`) && res.request().method() === 'GET');
    await reopened.getByRole('button', { name: '检查创建结果', exact: true }).click(); assert.equal((await checked).status(), 200);
    assert.equal(t.writes().length, 2); assert.equal(t.f.calls.some((call) => call.path === '/cf/admin/new_address'), false);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(t.h.directory, 'custom-prefix-mobile.png'), fullPage: true });
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.deepEqual(t.errors, []); assert.deepEqual(t.external, []);
    console.log(`Custom prefix Chrome evidence: ${t.h.directory}`);
  } catch (error) { console.error(await page.locator('body').ariaSnapshot()); throw error; }
  finally { await t.close(); }
});

test('Chrome: automatic selection supports custom names without silently choosing random allocation', { timeout: 90000 }, async () => {
  const t = await setup(), { dialog } = t;
  try {
    await dialog.getByRole('button', { name: /自动分配/ }).click();
    await dialog.getByLabel('邮箱前缀', { exact: true }).fill('autoemail');
    await dialog.getByLabel('指定域名', { exact: true }).fill('cf.example.test');
    const response = await t.create(); assert.equal(response.status(), 201);
    assert.equal((await response.json()).mailbox.address, 'autoemail@cf.example.test'); assert.equal(t.writes().length, 1);
    assert.deepEqual(t.errors, []); assert.deepEqual(t.external, []);
  } finally { await t.close(); }
});

test('Chrome: real disabled capability blocks custom creation while random allocation remains available', { timeout: 90000 }, async () => {
  const t = await setup({ customBindings: { DISABLE_CUSTOM_ADDRESS_NAME: 'true' } }), { page, dialog } = t;
  try {
    await dialog.getByRole('status').filter({ hasText: '此供应商已关闭自定义前缀' }).waitFor();
    await dialog.getByLabel('邮箱前缀', { exact: true }).fill('notallowed');
    assert.equal(await dialog.getByRole('button', { name: '创建邮箱', exact: true }).isDisabled(), true);
    assert.equal(t.writes().length, 0);
    await dialog.getByRole('button', { name: '随机前缀', exact: true }).click();
    await dialog.getByRole('combobox', { name: '域名', exact: true }).selectOption('cf.example.test');
    const response = page.waitForResponse((res) => res.url().endsWith('/api/v1/mailboxes') && res.request().method() === 'POST');
    await dialog.getByRole('button', { name: '创建邮箱', exact: true }).click(); assert.equal((await response).status(), 201);
    assert.equal(t.writes().length, 0); assert.deepEqual(t.errors, []); assert.deepEqual(t.external, []);
  } finally { await t.close(); }
});
