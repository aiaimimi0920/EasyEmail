# 开发和持续集成

## 先用最小环境复现

- 平台 Web / Worker：按[本地启动](../README.md#本地启动)构建，按[测试分组](cloudflare-test-gate.md)选择夹具。设计库有改动时在 `service/cloudflare` 执行 `npm run ui:sync`，一并检查锁文件。
- Node 服务、客户端和桌面：按[组件入口](quickstart.md)安装对应依赖。服务测试为 `npm --prefix service/base test`，桌面综合检查为 `npm --prefix apps/desktop run verify`。
- 部署器：改动 `.sba`、自营邮件 Worker、备份格式或迁移时，除业务回归外执行 [SBA 测试](../.sba/README.md)。本地验证不需要提供生产密钥。

先写能复现错误的用例。移除模块前检查静态导入、动态加载、文件路径读取、测试夹具和打包脚本；未进入 Web 包本身不构成删除理由。文档中的路径使用仓库相对链接，示例使用占位值，不记录个人目录、令牌或生产账号。

## GitHub Actions 做什么

| 入口 | 触发与职责 |
| --- | --- |
| [Validate](../.github/workflows/validate.yml) | 主干推送、PR、手动；委托[可复用验证](../.github/workflows/reusable-validate.yml)。 |
| [Cloudflare SBA Local Contract](../.github/workflows/validate-cloudflare-sba.yml) | 相关路径的 PR、非纯说明文档的主干推送、手动。构建设计库，安装两个 Worker 的依赖，检查平台类型并跑 SBA 合同，不写云端。 |
| [EasyEmail SBA Preflight](../.github/workflows/sba-preflight.yml) | 仅在固定提交的受保护标签上派发首轮运行；验证生产构建和双模块装配，只保留两个原始制品。不是部署任务。 |
| [Release EasyEmail](../.github/workflows/release-easyemail.yml) | 标签或手动发布，统一预检后按目标调用分发流程；桌面发布单独选择 `desktop-ui`。不等于 SpringBok 对现有实例做 `update`。 |

同一 PR 的新提交会取消较早的同类验证。主干与发布不采用此取消策略。`Validate` 的[快速路径](../scripts/validation-scope.mjs)仅适用于可确定差异且只改根 `README.md`、`CONTRIBUTING.md` 或 `docs/` 下 Markdown 的 PR / 主干推送。修改 JSON 合同、移动代码到文档目录、无法读取基准或手动运行均走完整检查。两条路径都校验发布合同。

## 本地复核

[贡献指南](../CONTRIBUTING.md)列出通用检查。`node scripts/verify-docs-fast.mjs` 检查相对文件链接和有效行数，不验证外站、标题锚点或指令真实性。更新操作说明时还应在隔离环境实际走一遍关键步骤。

需要复现完整 `Validate` 时，按可复用工作流准备 Windows、Node、Python、Rust、Corepack、各子项目依赖和测试配置，在干净的测试工作区执行 `./scripts/test-all.ps1`。该脚本不是 Cloudflare 全部分组的别名。发布前另读[发布合同](release-contract.md)。
