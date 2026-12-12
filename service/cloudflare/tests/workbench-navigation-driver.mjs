import assert from "node:assert/strict";

const rail = page => page.getByRole("navigation", { name: "邮件工作台", exact: true });

export async function openTools(page) {
  await rail(page).getByRole("button", { name: "更多", exact: true }).click();
  const tools = page.getByRole("dialog", { name: "更多功能", exact: true });
  await tools.waitFor();
  return tools;
}

export async function navigateWorkbench(page, name) {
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
