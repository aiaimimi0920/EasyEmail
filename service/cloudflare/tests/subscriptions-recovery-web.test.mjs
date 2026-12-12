import { navigateWorkbench } from "./workbench-navigation-driver.mjs";
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { recoveryFixture, openRecovery, button, region, memberPath, failure, focused, settled, errorVisible } from "./subscriptions-recovery-fixture.mjs";

test("Chrome: subscription first-page failure is not empty and explicit retry restores keyboard access", { timeout: 90000 }, async () => {
  const f = await recoveryFixture(); let session;
  try {
    session = await openRecovery(f); const { page } = session, target = memberPath(f.rows[0]);
    f.faults.fail(target);
    await navigateWorkbench(page, "订阅邮件"); await button(page, "查看订阅 Updates").click();
    const members = region(page, "订阅成员");
    await errorVisible(members);
    assert.equal(await members.getByText("暂无匹配的缓存邮件", { exact: true }).count(), 0);
    assert.equal(await members.getByText("已加载 0 封订阅邮件", { exact: true }).count(), 0);
    assert.equal(f.faults.requests.filter(url => url.pathname === target).length, 1);
    f.faults.fail(target);
    await button(members, "重试读取订阅邮件").press("Enter"); await errorVisible(members);
    assert.equal(await focused(button(members, "重试读取订阅邮件")), true);
    const held = f.faults.hold(target);
    await button(members, "重试读取订阅邮件").evaluate(el => { el.focus(); el.click(); el.click(); });
    await held.entered;
    assert.equal(f.faults.requests.filter(url => url.pathname === target).length, 3);
    held.release(); await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor(); await settled(page);
    assert.equal(await members.getByRole("alert").count(), 0);
    assert.equal(await focused(button(members, "Newsletter 1")), true);
    assert.equal(await members.locator(".message-open").count(), 25);
    await page.setViewportSize({ width: 390, height: 844 });
    await button(members, "Newsletter 1").press("Enter");
    assert.equal(await focused(members.getByTestId("message-reading-pane")), true);
    await button(members, "返回邮件列表").press("Enter");
    assert.equal(await focused(button(members, "Newsletter 1")), true);
    await button(members, "关闭订阅").click();
    f.faults.empty(target); await button(page, "查看订阅 Updates").click();
    await members.getByText("暂无匹配的缓存邮件", { exact: true }).waitFor();
    assert.equal(await members.getByRole("alert").count(), 0);
    assert.equal(await button(members, "重试读取订阅邮件").count(), 0);
    await session.verifyReadOnly();
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: failed subscription pagination retains loaded messages and retries the exact cursor once with keyboard return", { timeout: 90000 }, async () => {
  const f = await recoveryFixture(); let session;
  try {
    session = await openRecovery(f); const { page } = session, target = memberPath(f.rows[0]);
    await navigateWorkbench(page, "订阅邮件"); await button(page, "查看订阅 Updates").click();
    const members = region(page, "订阅成员");
    await button(members, "Newsletter 1").click();
    const heading = members.getByRole("heading", { name: "Newsletter 1", exact: true }); await heading.waitFor();
    f.faults.fail(target, true); await button(members, "加载更多订阅邮件").press("Enter"); await errorVisible(members);
    assert.equal(await members.locator(".message-open").count(), 25); await heading.waitFor();
    assert.equal(await button(members, "Newsletter 1").getAttribute("aria-pressed"), "true");
    assert.equal(await focused(button(members, "重试读取订阅邮件")), true);
    const held = f.faults.hold(target, true);
    await button(members, "重试读取订阅邮件").evaluate(el => { el.focus(); el.click(); el.click(); }); await held.entered;
    assert.equal(await members.locator(".message-open").count(), 25); held.release();
    await members.getByText("已加载 28 封订阅邮件", { exact: true }).waitFor(); await settled(page);
    const reads = f.faults.requests.filter(url => url.pathname === target && url.searchParams.has("cursor"));
    assert.equal(reads.length, 2); assert.equal(reads[0].href, reads[1].href);
    const names = await members.locator(".message-open").allTextContents();
    assert.equal(names.length, 28); assert.equal(new Set(names).size, 28); await heading.waitFor();
    assert.equal(await focused(button(members, "Newsletter 26")), true);
    await page.setViewportSize({ width: 390, height: 844 });
    await button(members, "返回邮件列表").click();
    assert.equal(await focused(button(members, "Newsletter 1")), true);
    await button(members, "Newsletter 26").press("Enter"); await button(members, "返回邮件列表").press("Enter");
    assert.equal(await focused(button(members, "Newsletter 26")), true);
    await session.verifyReadOnly();
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: a failed member refresh keeps the loaded list and reader until a successful empty retry", { timeout: 90000 }, async () => {
  const f = await recoveryFixture(); let session;
  try {
    session = await openRecovery(f); const { page } = session, target = memberPath(f.rows[0]);
    await navigateWorkbench(page, "订阅邮件"); await button(page, "查看订阅 Updates").click();
    const members = region(page, "订阅成员");
    await button(members, "加载更多订阅邮件").click(); await button(members, "Newsletter 28").click();
    const heading = members.getByRole("heading", { name: "Newsletter 28", exact: true }); await heading.waitFor();
    f.faults.fail(target); await button(page, "刷新订阅").click(); await errorVisible(members);
    assert.equal(await members.locator(".message-open").count(), 28); await heading.waitFor();
    f.faults.empty(target); await button(members, "重试读取订阅邮件").press("Enter");
    await members.getByText("暂无匹配的缓存邮件", { exact: true }).waitFor(); await heading.waitFor({ state: "detached" });
    assert.equal(await members.getByRole("alert").count(), 0);
    assert.equal(await members.locator(".message-list").count(), 1);
    assert.equal(await page.evaluate(() => document.activeElement !== document.body), true);
    await session.verifyReadOnly();
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: group first-page failure is not an empty success and existing refresh can recover", { timeout: 90000 }, async () => {
  const f = await recoveryFixture(); let session;
  try {
    session = await openRecovery(f); const { page } = session, target = "/api/v1/subscriptions";
    f.faults.fail(target); await navigateWorkbench(page, "订阅邮件");
    const list = region(page, "订阅管理"); await errorVisible(list);
    assert.equal(await list.getByText("暂无匹配的订阅", { exact: true }).count(), 0);
    assert.equal(await list.getByText("已加载 0 个订阅", { exact: true }).count(), 0);
    await button(list, "刷新订阅").press("Enter"); await button(list, "查看订阅 Updates").waitFor(); await settled(page);
    assert.equal(await focused(button(list, "查看订阅 Updates")), true);
    f.faults.empty(target); await button(list, "刷新订阅").press("Enter");
    await list.getByText("暂无匹配的订阅", { exact: true }).waitFor();
    assert.equal(await list.getByRole("alert").count(), 0);
    await session.verifyReadOnly();
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: group pagination recovery does not unmount the loaded reader but index recheck failures still hide methods", { timeout: 120000 }, async () => {
  const f = await recoveryFixture({ groups: true }); let session;
  try {
    session = await openRecovery(f); const { page } = session, target = "/api/v1/subscriptions";
    await navigateWorkbench(page, "订阅邮件");
    const list = region(page, "订阅管理"), members = region(page, "订阅成员");
    await list.getByText("已加载 25 个订阅", { exact: true }).waitFor();
    const group = list.getByRole("button", { name: /^查看订阅 / }).first(); await group.click();
    const mail = members.locator(".message-open").first(); await mail.click();
    const detail = members.getByRole("article", { name: "邮件详情", exact: true }); await detail.waitFor();
    f.faults.fail(target, true); await button(list, "加载更多订阅").click(); await errorVisible(list);
    assert.equal(await list.getByRole("button", { name: /^查看订阅 / }).count(), 25);
    await detail.waitFor();
    assert.equal(await focused(button(list, "加载更多订阅")), true);
    await button(list, "加载更多订阅").press("Enter");
    await list.getByText("已加载 27 个订阅", { exact: true }).waitFor(); await detail.waitFor();
    const reads = f.faults.requests.filter(url => url.pathname === target && url.searchParams.has("cursor"));
    assert.equal(reads.length, 2); assert.equal(reads[0].href, reads[1].href);
    f.faults.fail(target); await button(list, "刷新订阅").click(); await errorVisible(list);
    assert.equal(await members.count(), 0, "A failed first-page index recheck must still hide stale methods");
    await session.verifyReadOnly();
  } finally { await session?.browser.close(); await f.close(); }
});

test("Chrome: switching same-named folder subscriptions cancels failed-page retries without cross-folder rows or focus theft", { timeout: 180000 }, async () => {
  const f = await recoveryFixture({ folders: true }); let session;
  try {
    const sent = f.rows.find(row => row.latest.serverFolderName === "Sent");
    const archive = f.rows.find(row => row.latest.serverFolderName !== "Sent" && row.latest.serverFolderId);
    assert.ok(sent && archive); session = await openRecovery(f); const { page } = session;
    await navigateWorkbench(page, "订阅邮件");
    const list = region(page, "订阅管理"), members = region(page, "订阅成员");
    const group = name => list.locator("li").filter({ has: page.getByText(name, { exact: true }) }).getByRole("button", { name: "查看订阅 Updates", exact: true });
    for (const more of [false, true]) {
      const target = memberPath(sent);
      if (!more) f.faults.fail(target);
      await group("Sent").click();
      if (more) {
        await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
        f.faults.fail(target, true); await button(members, "加载更多订阅邮件").click();
      }
      await errorVisible(members);
      const held = f.faults.hold(target, more, more ? failure : {});
      await button(members, "重试读取订阅邮件").press("Enter"); await held.entered;
      await group(archive.latest.serverFolderName).click();
      await members.getByText("已加载 25 封订阅邮件", { exact: true }).waitFor();
      const before = await members.locator(".message-open").allTextContents();
      assert.equal(before.length, 25); assert.ok(before.every(name => !name.startsWith("Sent ")));
      const aborted = await page.evaluate(({ target, epochId }) => window.subscriptionReads.filter(r => {
        const url = new URL(r.url, location.href);
        return url.pathname === target && url.searchParams.get("epochId") === epochId;
      }).at(-1)?.aborted, { target, epochId: sent.epochId });
      assert.equal(aborted, true); held.release(); await settled(page);
      assert.deepEqual(await members.locator(".message-open").allTextContents(), before);
      assert.equal(await members.getByRole("alert").count(), 0);
      assert.equal(await focused(group(archive.latest.serverFolderName)), true);
      await button(members, "加载更多订阅邮件").click(); await members.getByText("已加载 26 封订阅邮件", { exact: true }).waitFor();
      const names = await members.locator(".message-open").allTextContents();
      assert.equal(new Set(names).size, 26);
      const reads = f.faults.requests.filter(url => url.pathname === memberPath(archive) && url.searchParams.get("epochId") === archive.epochId);
      assert.equal(reads.length, more ? 4 : 2);
      assert.ok(reads.every(url => url.searchParams.get("epochId") === archive.epochId));
      assert.equal(await members.locator(".message-list").getByText("Sent", { exact: true }).count(), 0);
    }
    await page.screenshot({ path: path.join(f.h.directory, "subscription-recovery-folders.png"), fullPage: true });
    await session.verifyReadOnly(); console.log(`Subscription recovery evidence: ${f.h.directory}`);
  } finally { await session?.browser.close(); await f.close(); }
});
