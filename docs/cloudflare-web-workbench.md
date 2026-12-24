# Web 工作台：状态放在哪里

入口 [app.tsx](../service/cloudflare/web/app.tsx)组合用户身份、工作台导航、同步和弹窗。[WorkbenchShell](../service/cloudflare/web/WorkbenchShell.tsx)负责外层布局。页面来自平台 Worker 的 `ASSETS`，不是上游临时邮箱前端，也不是桌面端的 Vite 应用。

| 改动 | 优先查看 |
| --- | --- |
| 启动、切换身份、会话过期 | [useAppBootstrap](../service/cloudflare/web/useAppBootstrap.ts)、[session-transport](../service/cloudflare/web/session-transport.ts) |
| 侧栏和手动同步 | [useMailSidebar](../service/cloudflare/web/useMailSidebar.ts)、[useInboxSync](../service/cloudflare/web/useInboxSync.ts) |
| 会话列表与阅读 | [ConversationInbox](../service/cloudflare/web/ConversationInbox.tsx) → [ConversationThreadReader](../service/cloudflare/web/ConversationThreadReader.tsx) → [ConversationMailReader](../service/cloudflare/web/ConversationMailReader.tsx) |
| 快速回复与独立写信 | [ConversationReplyDock](../service/cloudflare/web/ConversationReplyDock.tsx)、[UnifiedComposeModal](../service/cloudflare/web/UnifiedComposeModal.tsx)、[useOutboxUpload](../service/cloudflare/web/useOutboxUpload.ts) |
| 任务与设置 | [TaskSwimlaneBoard](../service/cloudflare/web/TaskSwimlaneBoard.tsx)、[SettingsWorkspace](../service/cloudflare/web/SettingsWorkspace.tsx)、[ExternalMailBindings](../service/cloudflare/web/ExternalMailBindings.tsx) |

设置、任务看板、独立写信和绑定弹窗使用动态导入。排查首次打开失败时要看 `dist/web/assets` 下的分块请求，不能只检查 `app.js`。发送后通过现有刷新回调更新数据，不依赖侧栏渲染次数。

回归时分别覆盖：切换身份后旧请求不能写回、切换会话时草稿归属不变、附件仍在上传时不能误发、发送成功后刷新、失败后保留可恢复内容。涉及弹窗和外链时遵循 [Neuro UI 集成约定](cloudflare-neuro-ui.md)。
