import assert from "node:assert/strict";

const rail = page => page.getByRole("navigation", { name: "邮件工作台", exact: true });

export async function navigateWorkbench(page, name) {
  const menu = /^(Agent |WorkBuddy )/.test(name) ? "Agent" : "设置";
  await rail(page).getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menu", { name: menu, exact: true }).getByRole("menuitem", { name, exact: true }).click();
}

export async function checkAdminEntry(page, allowed) {
  await rail(page).getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.getByRole("menu", { name: "设置", exact: true });
  await settings.waitFor();
  assert.equal(await settings.getByRole("menuitem", { name: "平台管理", exact: true }).count(), allowed ? 1 : 0);
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
}
