import assert from "node:assert/strict";

const rail = page => page.getByRole("navigation", { name: "邮件工作台", exact: true });

export async function navigateWorkbench(page, name) {
  if (name === "设置") {
    await rail(page).getByRole("button", { name: "设置", exact: true }).click();
    return;
  }
  if (name === "AI 与翻译设置" || name === "API Key") {
    await rail(page).getByRole("button", { name: "设置", exact: true }).click();
    await page.getByRole("tab", { name, exact: true }).click();
    return;
  }
  if (name === "账户") {
    await page.locator(".workbench-account").getByRole("button", { name: "账户", exact: true }).click();
    return;
  }
  if (name === "Agent" || name === "全部任务" || name === "进行中" || name === "已完成") {
    const target = name === "Agent" ? "全部任务" : name;
    await rail(page).getByRole("button", { name: target, exact: true }).click();
    return;
  }
  await rail(page).getByRole("button", { name, exact: true }).click();
}

export async function checkAdminEntry(page, allowed) {
  assert.equal(await rail(page).getByRole("button", { name: "更多", exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "平台管理", exact: true }).count(), allowed ? 1 : 0);
}
