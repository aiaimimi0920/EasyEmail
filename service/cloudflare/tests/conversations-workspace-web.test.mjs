import assert from "node:assert/strict";
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { PASSWORD } from "./runtime-harness.mjs";
import { conversationFixture, threadMail, sync } from "./conversations-fixture.mjs";

const button = (p, name) => p.getByRole("button", { name, exact: true });
async function open(f) {
  const browser = await chromium.launch({ executablePath: process.env.EASYEMAIL_CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(10000);
  await page.route("**/*", route => new URL(route.request().url()).origin === f.h.baseUrl.origin ? route.continue() : route.abort());
  await page.goto(f.h.baseUrl.href);
  await page.getByLabel("用户名", { exact: true }).fill(f.alice.username);
  await page.getByLabel("密码", { exact: true }).fill(PASSWORD); await button(page, "登录").click();
  return { browser, page };
}
async function populate(f) {
  f.f.messages.set(f.box.address, Array.from({ length: 28 }, (_, i) => threadMail(f.box, i + 1, `<layout${i}@example.test>`, "<layout-root@example.test>", `Member ${i}`)));
  for (let p = 1; p <= 3; p++) await sync(f, f.box, p);
}

test("Chrome: conversation members share the bounded reader layout and mobile keyboard return", { timeout: 90000 }, async () => {
  const f = await conversationFixture(true); let browser, page;
  try {
    await populate(f); ({ browser, page } = await open(f));
    await button(page, "聚合收件箱").click(); await button(page, "会话视图").click();
    await button(page, "打开会话 Member 27").click();
    const members = page.getByRole("region", { name: "会话邮件", exact: true });
    await members.getByText("已加载 25 封会话邮件", { exact: true }).waitFor();
    await button(members, "Member 0").click();
    const detail = members.getByRole("article", { name: "邮件详情", exact: true });
    await detail.getByRole("heading", { name: "Member 0", exact: true }).waitFor();
    const listBox = await members.locator(".message-list").boundingBox(), detailBox = await detail.boundingBox();
    await page.screenshot({ path: path.join(f.h.directory, "conversation-desktop.png"), fullPage: true });
    console.log(`Conversation layout evidence: ${f.h.directory}; list=${JSON.stringify(listBox)}; reader=${JSON.stringify(detailBox)}`);
    assert.ok(detailBox.x >= listBox.x + listBox.width, "Reader must sit beside the member list, not below all 25 rows");
    assert.equal(await button(members, "Member 0").getAttribute("aria-pressed"), "true");
    const metrics = await members.getByTestId("message-list-pane").evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight, overflow: getComputedStyle(el).overflowY }));
    assert.equal(metrics.overflow, "auto"); assert.ok(metrics.content > metrics.height);
    await page.setViewportSize({ width: 390, height: 844 });
    await button(members, "返回邮件列表").click();
    assert.equal(await button(members, "Member 0").evaluate(el => el === document.activeElement), true);
    await button(members, "Member 0").press("Enter");
    assert.equal(await members.getByTestId("message-reading-pane").evaluate(el => el === document.activeElement), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(f.h.directory, "conversation-mobile-reader.png"), fullPage: true });
    await button(members, "返回邮件列表").click();
    await button(members, "加载更多会话邮件").click();
    await members.getByText("已加载 28 封会话邮件", { exact: true }).waitFor();
  } finally { await browser?.close(); await f.close(); }
});

test("Chrome: leaving list views cancels obsolete first-page and pagination fetches", { timeout: 90000 }, async () => {
  const f = await conversationFixture(true); let browser, page;
  const held = [];
  try {
    await populate(f); ({ browser, page } = await open(f));
    await page.evaluate(() => {
      const original = window.fetch;
      window.listReads = [];
      window.fetch = (input, init) => {
        const url = String(input);
        if (/\/api\/v1\/(messages\?|conversations[/?])/.test(url)) {
          const entry = { url, aborted: init?.signal?.aborted ?? false };
          window.listReads.push(entry);
          init?.signal?.addEventListener("abort", () => { entry.aborted = true; }, { once: true });
        }
        return original(input, init);
      };
    });
    let hold = "", onHeld;
    function delay(name) { hold = name; return new Promise(resolve => { onHeld = resolve; }); }
    await page.route("**/api/v1/**", route => {
      const url = new URL(route.request().url()), cursor = url.searchParams.has("cursor");
      const matches = (hold === "messages-first" && url.pathname === "/api/v1/messages" && !cursor)
        || (hold === "messages-more" && url.pathname === "/api/v1/messages" && cursor)
        || (hold === "conversations-first" && url.pathname === "/api/v1/conversations")
        || (hold === "members-more" && /\/conversations\/[^/]+\/messages$/.test(url.pathname) && cursor);
      if (matches) { held.push(route); hold = ""; onHeld(); } else return route.fallback();
    });
    const observed = {};
    async function record(name) {
      observed[name] = await page.evaluate(() => window.listReads.at(-1)?.aborted);
      const route = held.pop(); assert.ok(route, `Missing delayed request for ${name}`);
      await route.fulfill({ json: { items: [], nextCursor: null } });
    }
    let received = delay("messages-first");
    await button(page, "聚合收件箱").click();
    await received;
    // Observe the signal before releasing each delayed response; no fake successful navigation.
    await button(page, "会话视图").click();
    observed["messages-first"] = await page.evaluate(() => window.listReads.find(r => r.url.startsWith("/api/v1/messages?"))?.aborted);
    await held.pop().fulfill({ json: { items: [], nextCursor: null } });
    await button(page, "打开会话 Member 27").waitFor();
    await button(page, "逐封视图").click(); await button(page, "加载更多聚合邮件").waitFor();
    received = delay("messages-more");
    await button(page, "加载更多聚合邮件").click();
    await received;
    await button(page, "会话视图").click();
    observed["messages-more"] = await page.evaluate(() => window.listReads.find(r => r.url.startsWith("/api/v1/messages?") && r.url.includes("cursor="))?.aborted);
    await held.pop().fulfill({ json: { items: [], nextCursor: null } });
    await button(page, "打开会话 Member 27").waitFor();
    await button(page, "逐封视图").click(); await button(page, "加载更多聚合邮件").waitFor();
    received = delay("conversations-first"); await button(page, "会话视图").click(); await received;
    await page.getByText("读取会话…", { exact: true }).waitFor();
    await button(page, "逐封视图").click();
    observed["conversations-first"] = await page.evaluate(() => window.listReads.filter(r => r.url.startsWith("/api/v1/conversations?")).at(-1)?.aborted);
    await held.pop().fulfill({ json: { items: [], nextCursor: null } });
    await button(page, "会话视图").click(); await button(page, "打开会话 Member 27").click();
    const members = page.getByRole("region", { name: "会话邮件", exact: true });
    await button(members, "加载更多会话邮件").waitFor();
    received = delay("members-more"); await button(members, "加载更多会话邮件").click(); await received;
    await button(members, "关闭会话").click(); await members.waitFor({ state: "detached" });
    await record("members-more");
    await writeFile(path.join(f.h.directory, "cancellation.json"), JSON.stringify(observed, null, 2));
    console.log(`Cancellation evidence: ${f.h.directory}; ${JSON.stringify(observed)}`);
    assert.deepEqual(observed, { "messages-first": true, "messages-more": true, "conversations-first": true, "members-more": true });
  } finally { for (const route of held) await route.abort().catch(() => {}); await browser?.close(); await f.close(); }
});
