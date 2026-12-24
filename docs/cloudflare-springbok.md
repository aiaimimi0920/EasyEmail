# 用 SpringBok 部署和升级 EasyEmail

平台通过 [manifest.json](../.sba/manifest.json) 选择应用版本、入口、动作和可用修复路径，由 [springbok.ps1](../.sba/springbok.ps1) 启动。版本以候选 SHA 中的清单为准，不取 `service/cloudflare/package.json` 的开发包版本。GitHub Actions 的上游邮件部署不能代替双 Worker 保数据升级。

| 目的 | 动作 | 前提 |
| --- | --- | --- |
| 新建实例 | `deploy` | 新资源和首次初始化，不能代替旧实例升级。 |
| 保留同一实例的数据 | `update` | 确认原实例、原版本、候选 SHA、账号、绑定与密钥延续一致。 |
| 复核公开发布结果 | `verify` | 对预期版本检查对外响应，不替代私有数据保全。 |
| 建立或清理隔离副本 | `preview` / `destroy-preview` | 核对来源与目标；清理只适用于有来源证明的预览。 |
| 处理特定失败 | `repair` | 核对原任务、动作、错误码与清单中的对应修复项，不因界面允许继续就重放。 |

## 升级前

从本机使用 SpringBok 管理 API 时，用其 `src/management-client.mjs` 的 `openManagementClient` 读取由调用方提供的 `origin`、`ownerId` 和 `apiKey`。管理密钥只用于控制面，不放入 EasyEmail 的 `.sba`、应用保险库、命令行或日志。不要把管理密钥交给部署执行器。

1. 通过 `GET /api/v1/admin/deployments/services` 按 `summary.application.repository`、应用 ID 和目标域名定位正式实例，排除预览副本。
2. 向 `POST /api/v1/admin/deployments/service-state` 传入 `{instanceId, reconcile: false}`，核对当前任务、认证回执和 `canUpdate`。任务状态不明时先核实原任务，不重新提交。
3. 同实例 `update` 要求清单的 `version` 严格递增且 `sourceSha` 不同，单独推送新提交不够。保留原运行环境、资源身份和绑定。可从 SpringBok 仓库运行 `node pages/check-example.mjs <EasyEmail 仓库绝对路径>` 离线校验声明与入口；它不检查线上版本或执行部署。

从已固定提交、干净源码和匹配的设计库准备候选，先通过[本地检查](../.sba/README.md)。确认没有同一实例的其他运行任务，保留原 SHA、版本、任务 ID 和私有备份定位信息。生产秘密由保险库提供，不写进文档或 workflow。站点能打开不足以证明实例归属和备份可恢复。

## 一次 update 的实际顺序

[update_deploy.py](../.sba/update_deploy.py) 先复核原发布证据和运行设置，创建备份并持久化引用，重新核对实例状态后才迁移平台。随后先发布邮件 Worker 并迁移邮件库，再发布平台 Worker。验证数据库初始化与运行设置后，执行[数据保全](../.sba/update_preservation.py)、附加路由绑定、管理员与自营供应商认证，最后做[公开验真](../.sba/public_verify.py)。

查看回执时分别检查 `backup-created`、`data-preserved`、`administrator-login-verified`、`self-provider-authenticated` 和公开验真结果。隔离实例还检查 `side-effects-isolated`。不要把某一项已通过写成整个任务成功。

- `succeeded`：本次动作完成，仍需按变更范围做[业务验收](cloudflare-production.md)。
- `deployed-unverified`：上述保全及内部检查已完成，最后的公开验真未通过。先找出具体公开检查失败项。
- `failed` / `unknown`：依据原任务的错误码、检查项和写入状态判断。尤其是 `unknown`，不要自动重放、重建实例或用备份覆盖正在运行的数据。
