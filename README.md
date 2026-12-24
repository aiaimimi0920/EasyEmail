# EasyEmail

**一个收件箱，管理普通邮箱和临时地址。** EasyEmail 的 Web 工作台（页面标题为 `NMail`）按会话整理邮件，可以在同一处阅读、回复、撰写邮件，并把需要跟进的事情放到任务看板。

[本地启动](#本地启动) · [代码导航](#代码导航) · [开发与测试](docs/development-workflow.md) · [部署与升级](docs/cloudflare-springbok.md) · [贡献指南](CONTRIBUTING.md)

## 先选入口

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 在浏览器里改收件箱、写信、任务或设置 | 按下方步骤运行 [Cloudflare Web](service/cloudflare/README.md) |
| 给普通邮箱接入 IMAP / SMTP，或增加临时邮箱供应商 | [邮件处理链路](docs/cloudflare-feature-scope.md) · [供应商能力](docs/cloudflare-provider-coverage.md) |
| 部署一套包含自营域名收信的服务，或升级现有实例 | [SpringBok 适配器](.sba/README.md) |
| 调试独立 HTTP 服务、桌面端或客户端 | [其他运行方式](docs/quickstart.md) · [HTTP API](docs/http-api.md) |

Web 应用由一个平台 Worker 提供页面和 API，使用 D1 保存业务数据。自营域名收信另有邮件 Worker。**本地查看 Web 不需要部署两个 Worker，也不需要 Cloudflare 生产凭据。** 普通邮箱的远端操作取决于服务器能力；临时地址能收信不等于可以发信。

## 本地启动

以下命令使用 PowerShell。准备 Git、Node.js **22.22.2**（见 [.nvmrc](.nvmrc)）和 npm **11**。从两个仓库的共同父目录开始。Web 通过本地文件依赖使用 `@neuro/ui`，所以 `NeuroDesign` 与 `EasyEmail` 必须同级，且当前账号需要能读取两个仓库。

### 1. 构建 UI 依赖

```powershell
git clone https://github.com/aiaimimi0920/EasyEmail.git
git clone https://github.com/aiaimimi0920/NeuroDesign.git
cd NeuroDesign
git checkout 7e36ef4287f53208073ae305020537b6c2847171
npm ci
node scripts/build.mjs --library --theme neuro
cd ../EasyEmail/service/cloudflare
```

已有工作区可跳过克隆。上面的设计库提交与 [Cloudflare CI](.github/workflows/validate-cloudflare-sba.yml) 对齐；不要在有未保存修改的设计库里切换版本。

### 2. 构建页面并初始化本地数据库

```powershell
npm ci
npm run build
npm exec -- wrangler d1 migrations apply DB --local
npm run dev
```

打开 **[http://localhost:8787/app](http://localhost:8787/app)**。使用 `localhost`，不要随意换成 IP：登录请求会校验 `APP_ORIGIN`。`dev` 只启动 Wrangler，修改 Web 后需要重新构建静态资源。

### 3. 确认服务可用

在另一个终端执行：

```powershell
Invoke-RestMethod http://localhost:8787/healthz
Invoke-RestMethod http://localhost:8787/api/v1/auth/config
```

健康检查应返回 `service: easyemail-cloudflare` 和 `status: alive`。默认本地认证模式为 `local`。这两项只验证服务和认证配置，不证明能够收发真实邮件。

**需要登录？** 首次开发时把 [`.dev.vars.example`](service/cloudflare/.dev.vars.example) 复制为同目录的 `.dev.vars`，给 `REGISTRATION_TOKEN` 设置独立的随机邀请口令（32–256 个字符），重启 `npm run dev`，用该口令注册。不要覆盖已有配置或提交真实密钥。接入外部邮箱还需配置凭据加密和邮件端点，见 [配置与排错](service/cloudflare/README.md)。

## 代码导航

```text
service/cloudflare/web/app.tsx      React 页面入口，组织会话、任务、设置与写信窗口
service/cloudflare/src/worker.ts    平台请求路由、认证和定时任务入口
service/cloudflare/migrations/      平台 D1 迁移，按顺序向前应用
upstreams/cloudflare_temp_email/    自营邮件 Worker、数据库脚本和上游前端
.sba/                               SpringBok 应用契约、部署与数据保全检查
service/base/                       独立 HTTP 服务及共享领域代码
apps/desktop/                       桌面应用
clients/typescript/                 TypeScript 客户端
```

想追一次“点击同步”请求？先看 [普通邮箱同步请求](service/cloudflare/src/normal-sync-requests.ts)，再读 [同步执行](service/cloudflare/src/normal-inbox-sync.ts) 和 [写入前的归属检查](service/cloudflare/src/normal-inbox-claim.ts)。服务器文件夹使用独立状态，不能直接套用收件箱游标。

## 开发与检查

在 `service/cloudflare` 下：

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 分别检查 Worker 和 Web 的 TypeScript |
| `npm run build` | 生成 `dist/worker.mjs` 和 `dist/web/` |
| `npm run ui:sync` | 设计库更新后同步本地包，再做类型检查和构建 |
| `node scripts/run-tests.mjs web --list` | 查看浏览器测试清单，不执行测试 |

运行测试前先设置[隔离目录和浏览器路径](docs/cloudflare-test-gate.md)。提交前按[贡献指南](CONTRIBUTING.md)检查文档链接、有效代码行和相关测试。发布、真实收发和保数据升级需要独立验收，不能用本地构建代替。

## 许可证

仓库根目录采用 [MIT 许可证](LICENSE)。复用上游项目时也请查看其[独立许可证](upstreams/cloudflare_temp_email/LICENSE)。
