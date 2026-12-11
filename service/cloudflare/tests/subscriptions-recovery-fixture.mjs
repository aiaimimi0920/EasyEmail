import assert from "node:assert/strict";
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { subscriptionsFixture, listMail, listHeaders, sync, subscriptions, expect } from "./subscriptions-fixture.mjs";
import { folderProjectionFixture, projectionMailboxes } from "./normal-folder-projection-fixture.mjs";

export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const region = (page, name) => page.getByRole("region", { name, exact: true });
export const memberPath = row => `/api/v1/${row.sourceKind === "normal" ? `normal-subscriptions/${row.accountId}` : `subscriptions/${row.mailboxId}`}/${row.id}/messages`;
export const failure = { status: 503, body: { error: { code: "synthetic_subscription_read_failed" } } };
const empty = { status: 200, body: { items: [], nextCursor: null } };

async function faultService() {
  const rules = [], requests = [], releases = new Set();
  const server = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    const url = new URL(raw); requests.push(url);
    const index = rules.findIndex(rule => rule.path === url.pathname && rule.more === url.searchParams.has("cursor"));
    let result = {};
    if (index >= 0) {
      const rule = rules.splice(index, 1)[0]; rule.enter?.();
      if (rule.wait) await rule.wait;
      result = rule.result;
    }
    response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify(result));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    bindings: { TEST_SUBSCRIPTION_READS: `http://127.0.0.1:${server.address().port}` }, requests,
    fail(path, more = false) { rules.push({ path, more, result: failure }); },
    empty(path, more = false) { rules.push({ path, more, result: empty }); },
    hold(path, more = false, result = {}) {
      let enter, release;
      const entered = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Subscription gate not reached: ${path}`)), 15000);
        timer.unref(); enter = () => { clearTimeout(timer); resolve(); };
      });
      const wait = new Promise(resolve => { release = () => { releases.delete(release); resolve(); }; });
      releases.add(release); rules.push({ path, more, result, enter, wait });
      return { entered, release };
    },
    async close() {
      for (const release of releases) release();
      server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    },
  };
}

export async function recoveryFixture({ folders = false, groups = false } = {}) {
  const faults = await faultService(); let f;
  try {
    if (folders) {
      f = await folderProjectionFixture({ browser: true, mailboxes: projectionMailboxes(26),
        bindings: faults.bindings, testEntry: "./subscriptions-recovery-worker.ts" });
      for (const folder of ["INBOX", "Sent", "&Ti1lhw-"]) {
        await f.h.resetLimits();
        for (let i = 0; i < Math.ceil(26 / 3); i++) assert.equal(expect(await f.receive(folder)).request.state, "committed");
      }
    } else {
      f = await subscriptionsFixture(true, null, faults.bindings, new URL("./subscriptions-recovery-worker.ts", import.meta.url));
      const messages = Array.from({ length: 28 }, (_, i) => listMail(f.box, i + 1));
      if (groups) messages.push(...Array.from({ length: 26 }, (_, i) => listMail(f.box, i + 29, {
        subscription_headers: listHeaders({ listId: `List${i} <list${i}.example.test>` }),
      })));
      f.f.messages.set(f.box.address, messages);
      for (let p = 1; p <= Math.ceil(messages.length / 10); p++) await sync(f, f.box, p);
    }
    const rows = expect(await subscriptions(f.h, f.alice, "sources=all&folder=all")).items;
    faults.requests.length = 0;
    return { ...f, faults, rows, async close() { await faults.close(); await f.close(); } };
  } catch (error) { await faults.close(); await f?.close(); throw error; }
}

export async function openRecovery(f) {
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(10000);
    const external = [], writes = [], errors = [];
    await page.route("**/*", route => {
      if (new URL(route.request().url()).origin === f.h.baseUrl.origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await page.addInitScript(() => {
      const original = window.fetch; window.subscriptionReads = [];
      window.fetch = (input, init) => {
        const url = String(input);
        if (/\/api\/v1\/(?:normal-)?subscriptions[/?]/.test(url)) {
          const entry = { url, aborted: init?.signal?.aborted ?? false }; window.subscriptionReads.push(entry);
          init?.signal?.addEventListener("abort", () => { entry.aborted = true; }, { once: true });
        }
        return original(input, init);
      };
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(f.h.baseUrl.href);
    await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
    await page.getByLabel("密码", { exact: true }).fill(PASSWORD);
    await button(page, "登录").click(); await button(page, "退出登录").waitFor();
    page.on("request", request => { if (request.method() !== "GET") writes.push(request.url()); });
    return { browser, page,
      async verifyReadOnly() {
        assert.deepEqual(external, []); assert.deepEqual(writes, []); assert.deepEqual(errors, []);
        assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      },
    };
  } catch (error) { await browser.close(); throw error; }
}

export async function focused(locator) {
  return locator.evaluate(el => el === document.activeElement);
}
export async function settled(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
export async function errorVisible(scope) {
  await scope.getByRole("alert").filter({ hasText: "synthetic_subscription_read_failed" }).waitFor();
}
