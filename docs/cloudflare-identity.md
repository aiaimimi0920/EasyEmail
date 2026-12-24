# 平台认证与账号归属

## 从登录请求开始

1. 浏览器读取 `GET /api/v1/auth/config`。[认证组件](../service/cloudflare/web/Authentication.tsx)按模式选择本地表单或 NAccount 跳转。
2. 本地登录与注册分别调用 `POST /api/v1/auth/login` 和 `POST /api/v1/auth/register`。[服务端](../service/cloudflare/src/auth.ts)校验来源、限流并核验凭据。注册需要 `invite`；未配置至少 32 个字符的 `REGISTRATION_TOKEN` 时返回 `registration_closed`。
3. NAccount 模式拒绝本地注册，只有配置的引导管理员可走本地密码入口。页面回调 `/auth/callback` 与 API `/api/v1/auth/naccount/complete` 分工见 [NAccount 路由](../service/cloudflare/src/naccount-routes.ts)。迁移已有用户前先核对[账号绑定](naccount-owner-migration.md)，不能仅凭同名邮箱认领数据。

## 请求与标签页切换

[Worker](../service/cloudflare/src/worker.ts)对受保护请求先认证，再检查会话请求可选的 `x-expected-user`。它只表达发起操作时的预期用户，**不是凭据，也不能用来选择用户**。不匹配时返回 `409 session_user_changed`。排查时同时查看[浏览器会话传输](../service/cloudflare/web/session-transport.ts)和[服务端权限检查](../service/cloudflare/src/identity.ts)。API Key 必须满足路由要求的权限范围。

账号密码、平台 API Key、外部邮箱授权和 SpringBok 部署令牌用途不同。`/oauth/google/callback` 是[邮箱授权回调](cloudflare-google-oauth-slice.md)，不是平台登录回调。撤销平台会话也不代表第三方已撤销 OAuth 授权。
