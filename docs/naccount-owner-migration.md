# NAccount 显式所有权绑定与发布门禁

## 集成来源

- 主干基线：`b611f6f`；保留发布分支 `5f10a1c` 的收件箱、会话导航和 RFC 5545 时区处理。
- 所有权绑定：独立候选 `40af73034a0b55ac0597536af63d5a82d635baf8`。
- 从独立候选只读导入已有的 `naccount-auth.ts`、`app.tsx`、`naccount-auth-web.test.mjs` 补丁；不改写原工作树。
- 另增 `naccount-callback.test.mjs`，覆盖授权 URL、S256、精确 callback、state/issuer/过期/重复字段拒绝及一次性换码。

## 保持的身份与数据契约

普通 NAccount 登录以已验证的 `(issuer, sub)` 为唯一身份。已绑定身份登录原账号；首次登录为该身份创建独立空账号，用户名使用随机 `na_<uuid>`，不采用显示名、昵称、邮箱或 `locale`/`org`，也不按这些字段认领任何旧数据。新用户、绑定和会话在同一个 D1 batch 内写入；并发首次登录复用同一绑定，写入失败整体回滚，不留下孤立用户。已绑定但停用的账号仍拒绝登录，不重新创建账号绕过停用。

需要保留旧数据时，必须在首次 NAccount 登录前通过原 EasyEmail 密码建立有效本地会话，再在“账号安全”确认绑定自己的 NAccount。登录页明确提示两条路径的区别。服务端重新校验 session、Origin、目标 user_id、明确 consent 和已验证的 issuer/sub；API key 不能充当绑定会话。数据库唯一约束处理并发和跨用户重复绑定。已经创建独立账号的 NAccount 不会通过后续绑定自动合并或转移旧账号数据。

`0062_naccount_owner_bindings.sql` 只新增表和约束，不回填旧的 subject-only 关系。保留 users、password_hash、mailbox、session、API key 原数据。SBA 要求完整 62 项迁移集合和两个数据库完整性检查；不降低快照、备份、保数据或回滚门禁。

未绑定旧用户仍可用原密码登录；绑定后在 NAccount 模式使用 NAccount 登录。关闭 NAccount 模式时保留的旧密码仍可使用，这是本地回退测试，不等同于旧生产制品回滚演练。新账号的密码标记为 `naccount$managed`，不能用本地密码登录。旧 `user_naccount_identities` 或其他 issuer 的关系不自动转成当前 issuer 的可信绑定：当前身份可以建立独立空账号，但旧账号及其数据保持原样，恢复旧数据仍须单独证明所有权。此修复不清空数据库、不增加迁移、不修改现有密码、会话或 API key。

## OIDC 与恢复

- 登录及绑定使用同 issuer 的 `/oauth2/v1/authorize`，`response_type=code`、S256 PKCE、随机 state 和精确 `/auth/callback`。
- `/login` 带完整授权参数和 `screen=reset`，仅用于托管找回密码流程，不作为默认登录授权端点。
- Hosted callback 的单值 `locale`/`org` 允许但不参与身份判断。未知/重复参数、错误 state/issuer、过期事务在换码前拒绝。
- 登录配置暂不可用时展示重试，不假定已进入本地登录模式；取消绑定后恢复已有 EasyEmail 会话。
- Token 请求保持原有 public-client 形式：`client_id`、`code_verifier`，不发送 client secret。不自动切换认证方法，不读取真实密钥。

## 首次登录修复的验证边界

2026-12-11 只读核对生产 marker：`1.0.19` / `4486a77b69445dbfb42acec4a155f0832431b686`，公开登录配置已使用 `https://auth.aiaimimi.com`。原实现只查询现有绑定，缺少首次登录开户路径；新增并发首次登录回归在原实现返回 `403 naccount_binding_required`，修正后通过。清空数据库不能解决这个逻辑缺口。

本地 33 项认证、所有权、回调、测试清单和 Chrome 回归通过，覆盖首次开户、重复/并发登录、会话写失败原子回滚、旧账号显式绑定、同名数据隔离、跨 issuer 隔离、停用拒绝及刷新/退出重登。服务端和 Web 类型检查通过；检查器 19 项通过，`ratchet` 扫描 2424 文件，三个超限档位均为 0，无剩余超限基线债务，未运行 `strict`。测试使用真实本机 Worker/D1/Chrome，但 NAccount 是合成 IdP，不是生产真实账号联测。

本地验证不等于已上线。用户已批准将此修复以 SBA `1.0.20` 提交推送并更新现有 SpringBok 实例，不清空数据、不增加资源、不包含工作区其他订阅功能改动。线上完成状态以固定 SHA 的发布回执和公开版本读回为准，真实 NAccount 登录须单独验证。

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
