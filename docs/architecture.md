# EasyEmail 的运行边界

## 浏览器访问的服务

```text
浏览器 ── HTTP ──▶ 平台 Worker ──▶ 平台 D1 / 私有对象存储
                    │
                    ├── IMAP / SMTP ──▶ 普通邮箱服务器
                    └── 供应商适配器 ──▶ 自营邮件 Worker 或第三方临时邮箱
                                            ↑
                                自营域名的入站邮件
```

[平台入口](../service/cloudflare/src/worker.ts)把页面请求交给 `ASSETS`，把业务请求分派到对应路由。平台的 [D1 迁移](../service/cloudflare/migrations/)管理用户、账号、邮件索引、操作记录等。附件对象和数据库中的引用是两类数据，备份数据库不等于备份了附件。

[自营邮件 Worker](../upstreams/cloudflare_temp_email/worker/)有自己的[数据库脚本](../upstreams/cloudflare_temp_email/db/)。它与平台 Worker 不是同一进程，也不共用平台用户表。开发平台 Web 可以只启动平台 Worker；需要接收自营域名的真实邮件时，还要检查邮件路由、邮件 Worker 和平台的供应商配置。

[SpringBok 适配器](../.sba/README.md)负责部署、升级和验真，不在每次页面请求的调用链上。部署凭据与用户邮箱凭据分别管理。

## 独立服务和桌面应用

[service/base](../service/base/) 有自己的 [Node 入口](../service/base/src/runtime/main.ts)与 [HTTP 合同](http-api.md)。平台 Worker 复用其中部分领域代码，例如[发信策略](../service/base/src/domain/cloudflare-send-policy.ts)，不代表启动 Web 要先启动 Node 服务。

[桌面应用](../apps/desktop/)的本地进程生命周期见[内置运行时](ui-bundled-runtime.md)。[TypeScript 客户端](../clients/typescript/)和[用户脚本](../runtimes/userscript/)有各自的构建与分发入口。不要把本地服务的 `config.yaml`、OpenAPI 或桌面凭据桥当成 Cloudflare Web 的配置和认证方式。

查看具体功能时从[邮件处理链路](cloudflare-feature-scope.md)进入；查设计决策看 [ADR](adr/)。带日期的运维记录描述当时的环境，不代表当前生产状态。
