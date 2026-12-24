# 在 Web 中使用 Neuro UI

平台 Web 消费 NeuroDesign 的 `@neuro/ui` 包。[package.json](../service/cloudflare/package.json) 通过 `file:../../../NeuroDesign/packages/react/neuro-ui` 引用本地构建，[.npmrc](../service/cloudflare/.npmrc) 设置 `install-links=true`。不要复制组件源码、深层导入内部模块或为标准控件再写一套外观。

## 安装和更新

首次安装见[根 README](../README.md#本地启动)。修改共享呈现或交互前，阅读同级 NeuroDesign 仓库的 `docs/INTEGRATION.md` 与 `design-md/neuro/DESIGN.zh-CN.md`。完成设计库改动后，从 EasyEmail 根目录执行：

```powershell
cd service/cloudflare
npm run ui:sync
npm ls @neuro/ui react react-dom
npm run typecheck
npm run build
```

使用 npm 11 或更高版本。核对安装结果、锁文件和宿主提供的 React，避免多份运行时。发布还需核对[设计库输入](../service/cloudflare/scripts/neuro-ui-inputs.mjs)与 [CI 固定的提交](../.github/workflows/validate-cloudflare-sba.yml)，本机包可用不代表其他机器可重复构建。

## 组件边界

- 在 [app.tsx](../service/cloudflare/web/app.tsx) 统一加载标准样式并提供 `NeuroProvider`。业务状态、API、权限、恢复和邮件特有布局属于 EasyEmail。
- [ConfirmationProvider 和 useConfirmation](../service/cloudflare/web/Confirmation.tsx) 管理业务确认。声明用户或草稿归属，等待布尔结果，再次检查可变条件后才执行。外链在确认按钮的直接点击回调中打开。
- 不以 `window.confirm` 替代异步确认，不把 Promise 当作布尔值。错误应在对应操作处呈现，不给静态界面增加教程段落。

交互变更需要[浏览器回归](cloudflare-test-gate.md)，不能只看类型检查。早期[设计迁移记录](cloudflare-neuro-ui-release.md)保留当时的验收范围，不代表线上版本。
