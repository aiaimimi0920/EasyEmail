import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { mime } from './upstream-fixture.mjs';
import { releaseRuntimeFixture, RELEASE_PASSWORD } from './release-runtime-fixture.mjs';
import { acceptanceDeploymentFixture } from './deployment-config-fixture.mjs';

for (const isolated of [false, true]) test(`Chrome ${isolated ? 'planned workers.dev' : 'custom domain'}: relocated release uses HTTPS Secure cookies to create, receive, read and extract without external access`, { timeout: 180000 }, async () => {
  const f = await releaseRuntimeFixture(isolated ? acceptanceDeploymentFixture(true) : undefined); let browser, page;
  const external = [], errors = [], requests = [];
  try {
    const user = await f.register('release-web-user');
    browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    // Preserve the exact planned HTTPS Origin and __Host Secure-cookie semantics. Only transport is local.
    await context.route('**/*', async route => {
      const request = route.request();
      if (new URL(request.url()).origin !== f.target.platform.origin) { external.push(request.url()); return route.abort('blockedbyclient'); }
      requests.push({ method: request.method(), path: new URL(request.url()).pathname });
      try {
        const response = await f.dispatch(request.url(), { method: request.method(), headers: await request.allHeaders(), body: request.postDataBuffer() ?? undefined });
        const headers = Object.fromEntries(response.headers); delete headers['content-length']; delete headers['content-encoding'];
        await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
      } catch (error) { errors.push(`Local transport ${request.method()} ${new URL(request.url()).pathname}: ${error.message}`); await route.abort('failed'); }
    });
    page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    await page.goto(f.target.platform.origin); await page.getByLabel('用户名', { exact: true }).fill(user.username);
    await page.getByLabel('密码', { exact: true }).fill(RELEASE_PASSWORD); await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: '账户', exact: true }).waitFor();
    const button = (root, name) => root.getByRole('button', { name, exact: true });
    await button(page, '创建邮箱').click();
    const dialog = page.getByRole('dialog', { name: '创建邮箱', exact: true });
    const cookie = (await context.cookies()).find(row => row.name === '__Host-ee_session');
    assert.ok(cookie); assert.equal(cookie.secure, true); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, 'Strict');
    await dialog.getByRole('combobox', { name: '域名', exact: true }).selectOption(f.target.email.domains[0]);
    await button(dialog, '创建邮箱').click();
    await button(dialog, '复制地址').waitFor();
    const box = await f.db.prepare('SELECT id,address FROM mailboxes WHERE user_id=?').bind(user.id).first(); assert.ok(box);
    await dialog.getByText(box.address, { exact: true }).waitFor();
    await button(dialog, '取消').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal((await f.deliver(box.address, mime(box.address, '724681'))).rejectReason, undefined);
    await button(page, '刷新会话').click();
    const row = button(page.getByRole('region', { name: '聚合邮件' }), 'Verify complete worker');
    const readMail = async () => {
      await row.waitFor();
      assert.equal(await row.locator('..').getByTitle('点击复制验证码').textContent(), '724681');
      await row.click();
      await button(page, '纯文本').click();
      assert.match(await page.getByTestId('mail-body').textContent(), /724681/);
    };
    await readMail();
    const extraction = await page.evaluate(async id => {
      const response = await fetch(`/api/v1/mailboxes/${id}/extractions?since=1&sender=noreply&subject=verify`);
      if (!response.ok) throw new Error(`Extraction failed: ${response.status}`);
      return response.json();
    }, box.id);
    assert.equal(extraction.items[0].otp.code, '724681');
    await page.screenshot({ path: path.join(f.directory, 'release-mail-mobile.png'), fullPage: true });
    await page.reload();
    await row.waitFor();
    // The cached list can paint before the selected mailbox refresh finishes. Drain it before disposing the local Workers.
    await page.waitForLoadState('networkidle');
    await f.restart();
    await page.reload();
    await readMail();
    const text = await page.locator('body').innerText(); assert.equal(text.includes('synthetic-release-'), false);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(external, []); assert.deepEqual(errors, []); await f.checkIntegrity();
    await page.screenshot({ path: path.join(f.directory, 'release-restarted-mobile.png'), fullPage: true });
    await fs.writeFile(path.join(f.directory, 'browser-audit.json'), JSON.stringify({ status: 'passed', origin: f.target.platform.origin,
      viewport: { width: 390, height: 844 }, secureCookie: { secure: cookie.secure, httpOnly: cookie.httpOnly, sameSite: cookie.sameSite },
      requests, external, errors, localStorageAndSessionStorageEmpty: true, remoteMailDelivery: false }, null, 2) + '\n', 'utf8');
    console.log(`Packaged Chrome evidence: ${f.directory}`);
  } catch (error) {
    if (page) { console.error(await page.locator('body').ariaSnapshot()); await page.screenshot({ path: path.join(f.directory, 'release-web-failure.png'), fullPage: true }); }
    throw error;
  } finally { try { await browser?.close(); } finally { await f.close(); } }
});
