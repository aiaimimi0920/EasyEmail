# 从功能定位 Cloudflare 代码

以下路径以[平台 Worker](../service/cloudflare/src/worker.ts)实际分派和[浏览器入口](../service/cloudflare/web/app.tsx)为准。API 存在、界面提供操作、部署已配置、真实服务已验收是四件不同的事。

## 邮件怎样进入收件箱

| 来源 | 调用链 | 排错要点 |
| --- | --- | --- |
| 普通邮箱 INBOX | [浏览器调度](../service/cloudflare/web/useInboxSync.ts) → [请求与幂等](../service/cloudflare/src/normal-sync-requests.ts) → [收件执行](../service/cloudflare/src/normal-inbox-sync.ts) | 校验用户、账号修订号、启用状态和端点指纹；确认有 `INBOX` 绑定。 |
| 服务器文件夹 | [文件夹请求](../service/cloudflare/src/normal-folder-sync-requests.ts) → [文件夹收件](../service/cloudflare/src/normal-folder-inbox-sync.ts) | 按服务器文件夹取状态和租约，不与平台的组织文件夹混用。 |
| 临时地址 | [邮箱路由](../service/cloudflare/src/mail-routes.ts) → [同步](../service/cloudflare/src/mailbox-sync.ts) → [供应商](cloudflare-provider-coverage.md) | 先查供应商启用状态、域名、凭据和分页类型，再看远端响应。 |
| Agent 邮箱 | [收件路由](../service/cloudflare/src/agent-inbox-routes.ts) → [同步](../service/cloudflare/src/agent-inbox-sync.ts) → [人工复核](../service/cloudflare/src/agent-review-routes.ts) | 任务关联和账号授权独立于普通邮箱；不能用发件人地址替代归属校验。 |

普通邮箱处理一批邮件时先领取[同步租约](../service/cloudflare/src/normal-inbox-claim.ts)，再读取 IMAP、生成[写入计划](../service/cloudflare/src/normal-inbox-plan.ts)、暂存、条件写入对象并[提交索引](../service/cloudflare/src/normal-inbox-store.ts)。`normal_account_changed` 应刷新账号，不能把旧修订号改成新值后盲目重试。重放相同请求键时还要匹配原账号修订号。

## 阅读、整理与发送

- [会话](../service/cloudflare/src/conversation-routes.ts)负责聚合；[标签](../service/cloudflare/src/label-routes.ts)、[文件夹](../service/cloudflare/src/folder-routes.ts)、[联系人](../service/cloudflare/src/contact-routes.ts)和[收件规则](../service/cloudflare/src/inbox-rules-routes.ts)分别有自己的路由。平台整理不代表远端 IMAP 已移动或删除。远端写入另查[操作记录](../service/cloudflare/src/normal-remote-mutations.ts)和[协议执行](../service/cloudflare/src/normal-imap-mutations.ts)。
- 编辑时看[草稿](../service/cloudflare/src/draft-routes.ts)和[私有发件附件](../service/cloudflare/src/outbox-routes.ts)。附件上传成功不等于发送成功。普通邮箱与临时邮箱分别走[普通发送](../service/cloudflare/src/normal-send-routes.ts)和[临时邮箱路由](../service/cloudflare/src/mail-routes.ts)。
- 计划发送从[队列执行器](../service/cloudflare/src/send-job-runner.ts)追踪到具体来源。入队、远端接受和最终投递不是同一个状态；遇到不确定结果，先检查原任务，避免重复发信。

## 任务与维护

[看板任务](../service/cloudflare/src/board-task-routes.ts)与 [Agent 任务](../service/cloudflare/src/agent-task-routes.ts)由不同路由处理。Agent 还包括[服务目录](../service/cloudflare/src/agent-service-routes.ts)、[线程](../service/cloudflare/src/agent-thread-routes.ts)、[入站处理](../service/cloudflare/src/agent-inbound-routes.ts)和[跟进](../service/cloudflare/src/agent-followup-routes.ts)。

[本地配置](../service/cloudflare/wrangler.toml)声明两条 cron。每分钟分支依次尝试发送队列、Agent 任务、看板调度、跟进和 Agent 自动收件。另一条每 15 分钟执行[维护](../service/cloudflare/src/scheduled-maintenance.ts)，包括身份、授权、附件、数据保留与收件清理。维护不是每分钟轮询所有普通邮箱；线上触发器应核对实际部署配置。
