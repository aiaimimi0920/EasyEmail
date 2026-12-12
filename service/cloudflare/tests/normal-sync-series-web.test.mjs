import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { normalAccessFixture } from "./normal-access-fixture.mjs";
import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import { PASSWORD } from "./runtime-harness.mjs";

const series = "连续同步（最多 15 封）";
function scenario(count) {
  const messages = new Map(Array.from({ length: count }, (_, i) => [i + 1, new TextEncoder().encode(
    "From: sender@example.test\r\nTo: alice@example.test\r\nSubject: series-" + (i + 1) + "\r\n\r\nSynthetic mail " + (i + 1))]));
  return { messages, uidNext: count + 1 };
}
function check(name, count, run, options = {}) {
  test("Chrome: personal sync series " + name, { timeout: 90000 }, async () => {
    const t = await normalAccessFixture({ browser: true, ...scenario(count), ...options });
    let browser;
    try {
      browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
      const page = await browser.newPage(); page.setDefaultTimeout(12000);
      const errors = [], keys = [], queries = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("request", r => {
        if (r.url().endsWith(t.base + "/sync")) keys.push(r.headers()["idempotency-key"]);
        if (r.url().includes(t.base + "/sync-requests/")) queries.push(r.url().split("/").at(-1));
      });
      await page.goto(t.h.baseUrl.href); await page.getByLabel("用户名", { exact: true }).fill(t.alice.username);
      await page.getByLabel("密码", { exact: true }).fill(PASSWORD); await page.getByRole("button", { name: "登录", exact: true }).click();
      const open = async () => {
        await page.getByRole("button", { name: "邮箱管理", exact: true }).click();
        await page.getByRole("button", { name: "alice@example.test", exact: true }).click();
      };
      await open();
      const region = page.getByRole("region", { name: "普通邮箱收件", exact: true });
      const button = name => region.getByRole("button", { name, exact: true });
      const status = text => region.getByRole("status").filter({ hasText: text }).waitFor();
      await region.getByText(/优先同步最近/).waitFor();
      assert.equal(t.opens.length, 0);
      assert.equal(await button(series).count(), 1, "personal INBOX should offer an explicit bounded sync");
      await run({ t, page, open, keys, queries, button, status, region });
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      assert.deepEqual(errors, []);
    } finally { await browser?.close(); await t.close(); }
  });
}

check("caps each mobile run and finishes remaining history on demand", 17, async ({ t, page, button, status, keys }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await button(series).click();
  await status(/已同步 5 批 · 保存 15 封 · 跳过 0 封.*本轮已达上限/);
  await button("series-3").waitFor();
  assert.equal(await button("series-2").count(), 0);
  assert.equal(t.opens.length, 5); assert.equal(keys.length, 5);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await button(series).click(); await status(/已同步 1 批 · 保存 2 封.*已检查完本次收件箱/);
  await button("series-1").waitFor();
  assert.equal(t.opens.length, 6); assert.equal(new Set(keys).size, 6);
  await button("打开聚合收件箱").click(); await page.getByRole("button", { name: "series-17", exact: true }).waitFor();
  assert.equal(keys.length, 6);
});

check("continues through skipped batches without hiding earlier misses", 7, async ({ t, region, button, status }) => {
  await button(series).click(); await status(/已同步 3 批 · 保存 0 封 · 跳过 7 封.*已检查完本次收件箱/);
  await region.getByText("UID 7：超过单封大小限制", { exact: true }).waitFor();
  assert.equal(t.opens.length, 3);
}, { reportedSize: 3 * 1024 * 1024 });

for (const mode of ["stop", "navigate", "pagehide"]) {
  check("finishes only the in-flight batch on " + mode, 10, async ({ t, page, button, status, keys }) => {
    const gate = t.holdCommand(/ EXAMINE /);
    try {
      await button(series).click(); await gate.entered;
      assert.equal(await button("同步普通邮箱").isDisabled(), true);
      if (mode === "stop") await button("本批后停止").click();
      if (mode === "navigate") { await navigateWorkbench(page, "联系人"); await navigateWorkbench(page, "普通邮箱"); }
      if (mode === "pagehide") await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
      await status(/本批结束后停止/);
      assert.equal(keys.length, 1);
    } finally { gate.release(); }
    await status(/已同步 1 批 · 保存 3 封.*已停止/);
    await button("series-10").waitFor();
    assert.equal(t.opens.length, 1); assert.equal(keys.length, 1);
  });
}

check("never resumes after a lost second response, wrong receipt or denied retry", 9, async ({ t, page, button, status, region, keys, queries }) => {
  let writes = 0, reads = 0;
  await page.route("**" + t.base + "/sync", async route => {
    if (++writes === 1) return route.continue();
    if (writes === 2) { await route.fetch(); return route.abort("failed"); }
    return route.fulfill({ status: 429, json: { error: { code: "rate_limited" } } });
  });
  await page.route("**" + t.base + "/sync-requests/*", async route => {
    if (++reads > 1) return route.continue();
    const response = await route.fetch(), json = await response.json();
    json.request.result.accountRevision++;
    return route.fulfill({ response, json });
  });
  await button(series).click(); await status(/已同步 1 批 · 保存 3 封.*请核对/);
  assert.equal(await button(series).count(), 0);
  await navigateWorkbench(page, "联系人"); await navigateWorkbench(page, "普通邮箱");
  await button("核对本次同步").click(); await region.getByRole("alert").filter({ hasText: "回执与原操作不匹配" }).waitFor();
  await button("重试原同步").click(); await region.getByRole("alert").filter({ hasText: "过于频繁" }).waitFor();
  await button("核对本次同步").click(); await status(/已同步 2 批 · 保存 6 封.*已停止/);
  await button("series-4").waitFor();
  assert.equal(keys.length, 3); assert.notEqual(keys[0], keys[1]); assert.equal(keys[1], keys[2]);
  assert.deepEqual(queries, [keys[1], keys[1]]); assert.equal(t.opens.length, 2);
});

check("shows committed mail when the next admission is rate limited", 8, async ({ t, page, button, region, status, keys }) => {
  let posts = 0;
  await page.route("**" + t.base + "/sync", route => ++posts === 1 ? route.continue()
    : route.fulfill({ status: 429, json: { error: { code: "rate_limited" } } }));
  await button(series).click(); await status(/已同步 1 批 · 保存 3 封.*已中断/);
  await button("series-8").waitFor(); await region.getByRole("alert").filter({ hasText: "过于频繁" }).waitFor();
  assert.equal(await button("核对本次同步").count(), 0);
  assert.equal(keys.length, 2); assert.equal(t.opens.length, 1);
});

check("stops on a new UID epoch without adding obsolete counts", 10, async ({ t, page, button, status, keys }) => {
  let posts = 0;
  await page.route("**" + t.base + "/sync", route => {
    if (++posts === 2) t.scenario({ ...scenario(8), validity: "43" });
    return route.continue();
  });
  await button(series).click(); await status(/已同步 1 批 · 保存 3 封.*邮箱已重置/);
  await button("series-8").waitFor(); assert.equal(await button("series-10").count(), 0);
  assert.equal(t.opens.length, 2); assert.equal(keys.length, 2);
});

check("checks pending server history after reload without reconnecting", 7, async ({ t, page, open, button, status, keys }) => {
  const gate = t.holdCommand(/ EXAMINE /), receive = t.receive();
  try {
    await gate.entered; await page.reload(); await open();
    await status(/有同步仍在处理/);
    assert.equal(await button(series).isDisabled(), true);
    assert.equal(await button("同步普通邮箱").isDisabled(), true);
  } finally { gate.release(); await receive; }
  await button("刷新缓存邮件").click(); await button("series-7").waitFor();
  assert.equal(await button(series).isEnabled(), true);
  assert.deepEqual(keys, []); assert.equal(t.opens.length, 1);
});

check("blocks a new series on malformed history and stops after the start deadline", 7, async ({ t, page, open, button, region, status, keys }) => {
  await page.route("**" + t.base + "/sync-requests", route => route.fulfill({ json: { items: [
    { id: "unknown", accountId: t.id, accountRevision: 1, state: "committed", result: null },
  ] } }), { times: 1 });
  await page.reload(); await open();
  await region.getByRole("alert").filter({ hasText: "同步记录暂不可用" }).waitFor();
  assert.equal(await button(series).isDisabled(), true);
  await button("刷新缓存邮件").click(); await region.getByText(/优先同步最近/).waitFor();
  await page.route("**" + t.base + "/sync", async route => {
    const response = await route.fetch();
    await page.evaluate(() => {
      const now = performance.now.bind(performance);
      performance.now = () => now() + 91000;
    });
    await route.fulfill({ response });
  }, { times: 1 });
  await button(series).click(); await status(/已同步 1 批 · 保存 3 封.*本轮已达上限/);
  await button("series-7").waitFor();
  assert.equal(keys.length, 1); assert.equal(t.opens.length, 1);
});

check("treats a processing receipt as unresolved and never continues on a successful lookup", 7, async ({ t, page, button, status, keys, queries }) => {
  await page.route("**" + t.base + "/sync", async route => {
    const response = await route.fetch(), json = await response.json();
    Object.assign(json.request, { state: "pending", finishedAt: null, result: null });
    await route.fulfill({ response, json });
  }, { times: 1 });
  await button(series).click(); await status(/已同步 0 批.*请核对/);
  assert.equal(await button(series).count(), 0);
  await button("核对本次同步").click(); await status(/已同步 1 批 · 保存 3 封.*已停止/);
  await button("series-7").waitFor();
  assert.deepEqual(queries, keys); assert.equal(keys.length, 1); assert.equal(t.opens.length, 1);
});
