# EasyEmail 的 SpringBok 适配器

[应用清单](manifest.json)声明动作、运行环境、超时和可接受的修复来源。[入口脚本](springbok.ps1)接收平台任务，操作前先看[部署与升级步骤](../docs/cloudflare-springbok.md)。不要手工拼出来源记录或绕过干净源码校验。

## SpringBok v3 接口

- [预检](preflight.mjs)用合成生产配置构建，随后用[模块读写器](modules.mjs)从两个制品重新装配，对比运行文件和 Web 清单。`module-email` 仅含邮件入口，`module-platform` 含平台入口及 Web。制品绑定源码提交，不含实例描述、数据库、备份、密钥或独立 source map。
- [构建合同](pipeline.py)从锁文件、工具和构建脚本、资源声明、迁移及兼容输入计算摘要。默认清单不声明 `pipeline`；启用顺序见[运维步骤](../docs/cloudflare-springbok.md)。声明后只有 `deploy`、`update` 必须收到完整的 `executionPlan`、`SBA_BUILD_DIR` 和 `SBA_CHECKPOINT_DIR`。不得在公开配置里提供目录或制品 URL。
- [检查点](progress.py)由正式新建和升级入口使用。写阶段按顺序上报 `started` 和结束事件，每次最多等 30 秒并为退出预留时间。只上传资源键和版本摘要；D1 是结构见证而非全表内容证明，R2 备份包含已回读对象的版本见证。保全验证和本地防重放日志仍独立执行。旧执行器没有邮箱目录时，仅非制品模式维持旧回执。

## 部署输入

[构建器](release.py)核对应用与设计库的提交，并在源码树外准备候选。[公开配置](configuration.py)与[保险库秘密](deployment_secrets.py)分开校验。以下五项是单行输入，每项最多 512 个 UTF-8 字节：

| 名称 | 约束和用途 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 部署账号的 API 令牌，不是邮箱登录密码。 |
| `EE_MASTER_KEY` | 64 位小写十六进制；派生密钥与资源身份关联，升级必须保留，不能直接替换。 |
| `EE_REGISTRATION_TOKEN` | 32–256 字符的邀请口令。 |
| `EE_ADMIN_PASSWORD` | 15–128 字符的平台管理员密码。 |
| `EE_PROVIDER_SECRETS` | 按外部供应商 ID 映射的 JSON；隔离模式使用 `{}`。`self` 由适配器派生。 |

不要上传完整构建目录、秘密文件、认证回执或备份作为公开 artifact。配置限制以选定提交为准，不能假定本地 `.dev.vars` 中的变量均可通过清单传入。

## 数据保全与恢复

[备份流程](snapshot_lifecycle.py)涉及两个 D1 和业务对象。跨数据库和对象存储没有全局写冻结；遇到并发变化应依照原任务结果处理，而不是把多次采样拼成同一个时间点。`update` 比对旧记录和对象，不用恢复导入覆盖运行实例。

| 限制 | 实现 |
| --- | --- |
| 单库 SQL、单个对象各不超过 256 MiB | [D1 导出](d1_snapshot.py)、[对象快照](object_snapshot.py) |
| 业务对象合计最多 1 GiB，最多 50,000 个；归档上限 1,792 MiB，另有清单与开销限制 | [归档约束](snapshot_bundle.py) |
| 分片明文上限 32 MiB，最多 64 片 | [分片约束](snapshot_parts.py) |

这些限制同时生效，不能用分片数乘以片大小推算可用业务容量。恢复还要核对认证归档、来源和[附件引用](snapshot_links.py)。备份成功不证明恢复可用。

预览副本和正式实例是不同目标。清理前核对[来源证明](preview_provenance.py)、资源引用与[清理日志](cleanup_journal.py)。清理中断只走清单允许的[恢复路径](cleanup_resume.py)，不得改为无条件重删；正式实例不属于 `destroy-preview` 的目标。

## 本地检查

先按[首次安装](../README.md#本地启动)准备平台依赖和固定版本的 Neuro UI，再从仓库根运行。使用 Python 3.12、Node 22.22.2 和 pnpm 10.10.0；临时目录必须在源码树外。

```powershell
pnpm --dir upstreams/cloudflare_temp_email/worker install --frozen-lockfile
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:EASYEMAIL_TEST_ROOT = Join-Path $env:TEMP ("easyemail-sba-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:EASYEMAIL_TEST_ROOT | Out-Null
npm --prefix service/cloudflare run typecheck
python -B .sba/pipeline.py
python -m unittest discover -s .sba/tests -p 'test_*.py' -v
node --test --test-concurrency=1 ".sba/tests/*.test.mjs"
```

[CI](../.github/workflows/validate-cloudflare-sba.yml) 使用本地夹具和打包运行时，不配置云端秘密。干净候选可另运行 `node .sba/preflight.mjs (git rev-parse HEAD) (Join-Path $env:EASYEMAIL_TEST_ROOT 'preflight')`，输出目录必须尚不存在。此命令不生成平台预检证明。真实云资源、公开访问和邮件投递仍需[分别验收](../docs/cloudflare-production.md)。
