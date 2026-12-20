import assert from "node:assert/strict";

const rail = page => page.getByRole("navigation", { name: "邮件工作台", exact: true });

export async function openTools(page) {
  await rail(page).getByRole("button", { name: "更多", exact: true }).click();
  const tools = page.getByRole("dialog", { name: "更多功能", exact: true });
  await tools.waitFor();
  return tools;
}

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
  const tools = await openTools(page);
  await tools.getByRole("button", { name, exact: true }).click();
  await tools.waitFor({ state: "hidden" });
}

export async function checkAdminEntry(page, allowed) {
  const settings = await openTools(page);
  assert.equal(await settings.getByRole("button", { name: "平台管理", exact: true }).count(), allowed ? 1 : 0);
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
}
