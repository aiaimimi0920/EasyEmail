# NAccount 显式所有权绑定与发布门禁

## 集成来源

- 主干基线：`b611f6f`；保留发布分支 `5f10a1c` 的收件箱、会话导航和 RFC 5545 时区处理。
- 所有权绑定：独立候选 `40af73034a0b55ac0597536af63d5a82d635baf8`。
- 从独立候选只读导入已有的 `naccount-auth.ts`、`app.tsx`、`naccount-auth-web.test.mjs` 补丁；不改写原工作树。
- 另增 `naccount-callback.test.mjs`，覆盖授权 URL、S256、精确 callback、state/issuer/过期/重复字段拒绝及一次性换码。

## 保持的身份与数据契约

普通 NAccount 登录只能使用已验证的 `(issuer, sub)` 绑定；显示名、昵称、邮箱和 `locale`/`org` 不能作为邮箱所有权证明。不自动创建同名用户，不替换旧密码哈希。不认识的身份统一返回 `naccount_binding_required`，不区分是否存在同名账号。

首次绑定必须先通过原 EasyEmail 密码建立有效本地会话，再在“账号安全”确认绑定自己的 NAccount。服务端重新校验 session、Origin、目标 user_id、明确 consent 和已验证的 issuer/sub；API key 不能充当绑定会话。数据库唯一约束处理并发和跨用户重复绑定。

`0062_naccount_owner_bindings.sql` 只新增表和约束，不回填旧的 subject-only 关系。保留 users、password_hash、mailbox、session、API key 原数据。SBA 要求完整 62 项迁移集合和两个数据库完整性检查；不降低快照、备份、保数据或回滚门禁。

未绑定旧用户仍可用原密码登录；绑定后在 NAccount 模式使用 NAccount 登录。关闭 NAccount 模式时保留的旧密码仍可使用，这是本地回退测试，不等同于旧生产制品回滚演练。旧 `user_naccount_identities` 或 `naccount$managed` 账号不自动转成可信绑定，若部署目标存在这类数据，需要单独的所有权恢复计划。

## OIDC 与恢复

- 登录及绑定使用同 issuer 的 `/oauth2/v1/authorize`，`response_type=code`、S256 PKCE、随机 state 和精确 `/auth/callback`。
- `/login` 带完整授权参数和 `screen=reset`，仅用于托管找回密码流程，不作为默认登录授权端点。
- Hosted callback 的单值 `locale`/`org` 允许但不参与身份判断。未知/重复参数、错误 state/issuer、过期事务在换码前拒绝。
- 登录配置暂不可用时展示重试，不假定已进入本地登录模式；取消绑定后恢复已有 EasyEmail 会话。
- Token 请求保持原有 public-client 形式：`client_id`、`code_verifier`，不发送 client secret。不自动切换认证方法，不读取真实密钥。

## 可复跑本地验证

PowerShell；使用现有安装依赖，不在测试中连真实邮箱。临时根必须是本机绝对路径。

```powershell
$env:EASYEMAIL_TEST_ROOT='C:/Users/Public/nas_home/AI/GameEditor/linshi/easyemail-owner-check'
New-Item -ItemType Directory -Force $env:EASYEMAIL_TEST_ROOT | Out-Null
Set-Location service/cloudflare
npx --offline npm@11.21.1 run typecheck
node --test --test-concurrency=1 tests/naccount-auth-runtime.test.mjs tests/naccount-auth-security.test.mjs tests/naccount-ownership.test.mjs tests/naccount-auth-web.test.mjs tests/naccount-callback.test.mjs tests/test-runner.test.mjs
node --test --test-concurrency=1 tests/auth-runtime.test.mjs tests/conversations-workspace-web.test.mjs tests/omnimail-workbench-runtime.test.mjs
node --test --test-concurrency=1 tests/release-artifacts.test.mjs tests/release-runtime.test.mjs
Set-Location ../..
python -m unittest discover -s .sba/tests -p 'test_*.py'
$env:TZ='UTC'
npx --offline npm@11.21.1 --prefix service/base test -- --run tests/mail-ics-timezone.test.ts
node --test scripts/tests/effective-code-lines.test.mjs
node scripts/effective-code-lines.mjs --mode ratchet
git diff --check
```

Chrome 测试使用真实浏览器和本机 Worker，但身份服务及全站退出页面是合成拦截；它证明 EasyEmail 行为，不证明真实 IdP 会话已结束。双 Worker release 测试仅 build、Wrangler dry-run、合成数据隔离运行，不部署云资源。

## 上线前必须单独通过

1. 2026-12-11 通过 TLS 校验读回 NAccount 3.5.1 正式发现文档和 JWKS，正式 issuer 为 `https://auth.aiaimimi.com`，旧域 TLS 握手失败，不回退。基于 `easyemail-web` 和生产回调的匿名 authorize（含绑定的 `prompt=select_account`）到达托管页面；带完整参数的 `/login?screen=reset` 返回 HTTP 200，匿名退出重定向到生产首页。未使用真实凭据或令牌。
2. Owner 仍需核对 `easyemail-web` 已启用且登记为独立 `spa` 客户端，或用实际授权码验明可按 `none` 换码。发现文档支持 `none` 不等于该 client 已实际完成换码。
3. 生产登记核对 `https://mail.aiaimimi.com/auth/callback` 和退出返回 `https://mail.aiaimimi.com`；匿名入口通过不替代真实会话从退出返回、刷新仍未登录的验收。SpringBok 保数据预升级副本禁止向 IdP 出网，不应放开该限制；真实 IdP 联测须使用单独登记的隔离客户端和精确回调，不能继承生产登记。
4. 对最终提交重新执行精确 CI、SBA 封存制品校验、旧 1.0.18 → 新候选 → 同旧包的同存储回滚演练。不能挪用 `40af730` 的旧演练作为当前新集成制品证据。
5. 在正常注册的隔离账号执行真实新版 IdP 登录、绑定、全站退出、返回和刷新仍未登录的联测。
6. SpringBok 仅更新已核实的既有实例；确认身份、快照/备份、资源不变及回滚就绪后才继续，不新建实例。
