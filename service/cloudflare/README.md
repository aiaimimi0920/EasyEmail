# Cloudflare 平台开发

这个包同时构建平台 API 和 React Web。它不启动 `service/base` 的 HTTP 进程，也不会构建自营收信 Worker。首次安装按[根 README](../../README.md#本地启动)准备同级 NeuroDesign 仓库。

## 配置放在哪里

| 来源 | 用途 |
| --- | --- |
| [wrangler.toml](wrangler.toml) | 本地 Worker 入口、静态资源目录、定时器、D1 绑定及 `APP_ORIGIN`。数据库 ID 是本地占位值。 |
| [`.dev.vars.example`](.dev.vars.example) → `.dev.vars` | 本地秘密和可选配置。示例里的空值不是可用凭据。 |
| [src/contracts.ts](src/contracts.ts) | Worker 可接收的环境变量、对象存储等绑定的类型。 |
| [SpringBok 配置校验](../../.sba/configuration.py) | 部署时允许的公开输入。不能把本地配置文件原样提交给部署器。 |

**只看界面**不需要生产账号。要在本地保存外部邮箱凭据，需要有效的 `MAILBOX_KEYRING`。它是包含 `active` 和 `keys` 的 JSON 对象，`active` 指向当前密钥 ID，`keys` 把 ID 映射到 64 位小写十六进制字符串。用独立随机值，不要复制生产密钥；更换活动密钥时保留解密旧数据需要的条目。具体校验见 [mailbox-vault.ts](src/mailbox-vault.ts)。

**测试邮件来源**时，普通邮箱使用内置或显式配置的 `IMAP_ENDPOINTS`、`SMTP_ENDPOINTS`；临时地址使用 `PROVIDER_CONFIG` 和按 ID 关联的 `PROVIDER_SECRETS`。`--local` 只说明 Worker 和本地绑定的运行方式，不会阻止真实外连。调试优先使用测试夹具，不要把真实收件地址、令牌或正文写入日志。

本地 `wrangler.toml` 只绑定了 D1 和静态资源，未配置生产的私有对象桶。普通邮箱收件需要 `INBOX`，发件附件需要 `OUTBOX`。只想验证这些链路时，使用带本地对象存储的运行时夹具，不要连接生产桶。

## 常见故障

| 现象 | 先检查 |
| --- | --- |
| npm 找不到 `@neuro/ui` | 从本目录沿 `../../../NeuroDesign` 能否找到已构建的设计库；使用 npm 11，保留 `install-links=true`。 |
| 页面空白或仍是旧界面 | `npm run build` 是否成功，`dist/web` 是否存在。`npm run dev` 读取静态目录，不启动前端热更新。 |
| 登录时报数据库表不存在 | 在本目录执行 `npm exec -- wrangler d1 migrations apply DB --local`，确认启动与迁移使用同一本地状态目录。 |
| `registration_closed` / `invalid_invite` | 确认 `REGISTRATION_TOKEN` 和注册表单的邀请口令。NAccount 模式不开放本地注册。 |
| `session_user_changed` | 当前登录身份已与发起操作的标签页不同。先重新加载身份，不要以新用户重放原写请求。 |

## 开发索引

- [Web 状态归属](../../docs/cloudflare-web-workbench.md) · [Neuro UI 集成](../../docs/cloudflare-neuro-ui.md)
- [登录与身份](../../docs/cloudflare-identity.md) · [Google 授权](../../docs/cloudflare-google-oauth-slice.md)
- [普通邮箱、临时地址与任务链路](../../docs/cloudflare-feature-scope.md) · [供应商适配](../../docs/cloudflare-provider-coverage.md)
- [测试分组](../../docs/cloudflare-test-gate.md) · [迁移检查](../../docs/cloudflare-migration.md) · [生产验收](../../docs/cloudflare-production.md)
