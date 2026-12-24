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

## 接入新版控制面

仍使用 manifest v3、deployment v2 和 PowerShell/Python 文件入口。平台负责执行许可、实例占用、凭据与检查点持久化；EasyEmail 负责实查绑定、备份、串行迁移、发布与业务验证。先升级控制面和固定执行器，再按下列顺序接入。**当前默认清单采用源码构建，不要求私有制品库。**

### 固定提交预检

1. 审阅[专用工作流](../.github/workflows/sba-preflight.yml)、脚本和固定依赖。在 SpringBok 的 `SBA_PREFLIGHT_POLICY` 登记 `aiaimimi0920/EasyEmail`、真实 `repositoryId`、`workflowId` 和 `git rev-parse <approved-sha>:.github/workflows/sba-preflight.yml` 得到的 `workflowBlobSha`。工作流变更须重新审核。可先用 `selected` 限定试点环境；预检策略独立于 `pipeline`。
2. 只对已审阅提交创建受保护、不可移动的轻量标签 `sba-preflight-<40位小写SHA>`，以该标签触发 `workflow_dispatch`，不传参数。默认由运维独立派发。仅当管理站已明确启用 `ENABLE_SBA_PREFLIGHT_DISPATCH=yes` 且 GitHub 连接有 Actions 写权限时，才可用 `api.post('/deployments/preflight', {github, repository, sourceSha})`。调用可能实际派发，响应丢失先核对原运行。
3. 确认同仓库、同工作流和同 SHA 的最新匹配运行在 24 小时内创建、首次尝试且成功；普通 CI、重跑或较早的绿灯不能替代。失败要审查，证明变化要重新计划。只在预检通过后按原实例生成计划，核对目标、版本、资源及确认内容后再提交。

### 可选的可信制品部署

1. 先配置私有 `SBA_BUILDS` 和独立受信发布器。确认所有拟部署环境都已纳入预检，未覆盖环境不能部署带 `pipeline` 的候选。不要给应用工作流 OIDC、生产密钥、发布器调用权或桶写权限。
2. 在新候选中递增应用版本，运行 `python -B .sba/pipeline.py --enable` 写入清单，审阅差异；依赖、工具、迁移或版本改变后重新生成。将完整变更固定为提交后，按上一节预检该 SHA。`python -B .sba/pipeline.py` 不写文件，可验证已声明的合同。
3. 发布器独立核对仓库及 ID、提交、工作流 ID 和 blob、首轮 run、构建输入与产物来源，校验长度和摘要。仅把该 run 的 `module-email`、`module-platform` 原始字节按 `email`、`platform` 交给 SpringBok `sdk/builds.mjs` 的 `publishBuild`，不得使用 latest 或上传整个输出目录。完成入库后才生成正式计划。
4. 固定执行器下载制品；应用按顺序校验模块、长度、SHA-256、源码 SHA 和文件白名单。SQL 来自固定源码；运行配置、发布标记和 Wrangler 校验在目标侧完成，仍需要固定设计库和平台工具依赖。两个入口都绑定本次 SHA 和配置摘要，当前不支持跳过任一模块。缺件、漂移或 `skip` 非空均停止，不回退到源码重编。
5. 发布后分别下载两个 Worker 对照本次 dry-run 字节，并按本地封存清单校验公开标记和 Web 文件。只有完成这些检查才报告 `plan-applied`、`modules-verified`。预览、清理、修复和独立验证不消费这两份制品。

## 一次 update 的实际顺序

[update_deploy.py](../.sba/update_deploy.py) 先复核原发布证据和运行设置，创建备份并持久化引用，重新核对实例状态后才迁移平台。随后先发布邮件 Worker 并迁移邮件库，再发布平台 Worker。验证数据库初始化与运行设置后，执行[数据保全](../.sba/update_preservation.py)、附加路由绑定、管理员与自营供应商认证，最后做[公开验真](../.sba/public_verify.py)。

查看回执时分别检查 `backup-created`、`data-preserved`、`administrator-login-verified`、`self-provider-authenticated` 和公开验真结果。隔离实例还检查 `side-effects-isolated`。不要把某一项已通过写成整个任务成功。

新版连接执行器下，正式 `deploy` / `update` 在关键写阶段前后等待平台确认。通过原任务 `state` 或 `service-state` 核查 `checkpoints`，结合认证回执 `diagnostics.stages` 判断停在哪一步。写前无确认不开始该阶段；写后失联按 `unknown` 核对，不能据此解锁或重放。未接入独立业务锁转交和版本核验服务，不声明 `recover`；原 `repair` 限定条件不变。

- `succeeded`：本次动作完成，仍需按变更范围做[业务验收](cloudflare-production.md)。
- `deployed-unverified`：源码升级的保全及内部检查已完成，但最后的公开验真未通过。制品模式缺少最终证明时返回 `unknown`。
- `failed` / `unknown`：依据原任务的错误码、检查项和写入状态判断。尤其是 `unknown`，不要自动重放、重建实例或用备份覆盖正在运行的数据。
