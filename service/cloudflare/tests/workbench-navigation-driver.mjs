import assert from "node:assert/strict";

const nav = page => page.getByRole("navigation", { name: "邮件工作台", exact: true });

export async function navigateWorkbench(page, name) {
  if (name === "设置") {
    await page.getByRole("button", { name: "设置", exact: true }).click();
    return;
  }
  if (name === "AI 与翻译设置" || name === "API Key") {
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await page.getByRole("tab", { name, exact: true }).click();
    return;
  }
  if (name === "账户") {
    await page.locator(".workbench-account").getByRole("button", { name: "账户", exact: true }).click();
    return;
  }
  if (name === "任务" || name === "Agent" || name === "全部任务") {
    await nav(page).getByRole("button", { name: /^任务/ }).click();
    return;
  }
  if (name === "聚合收件箱" || name === "收件箱") {
    await nav(page).getByRole("button", { name: /^收件箱/ }).click();
    return;
  }
  await nav(page).getByRole("button", { name, exact: true }).click();
}

export async function checkAdminEntry(page, allowed) {
  assert.equal(await page.getByRole("button", { name: "更多", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "平台管理", exact: true }).count(), allowed ? 1 : 0);
}
