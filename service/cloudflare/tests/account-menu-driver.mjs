export async function signOutFromMenu(page) {
  await page.locator('.workbench-account').getByRole('button', { name: '账户', exact: true }).click();
  await page.getByRole('region', { name: '当前登录身份', exact: true })
    .getByRole('button', { name: '退出登录', exact: true }).click();
}
