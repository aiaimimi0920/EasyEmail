export async function signOutFromMenu(page) {
  await page.getByRole('button', { name: '账号菜单', exact: true }).click();
  await page.getByRole('menu', { name: '账号菜单', exact: true })
    .getByRole('menuitem', { name: '退出登录', exact: true }).click();
}
