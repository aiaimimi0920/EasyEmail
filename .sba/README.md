# EasyEmail SBA 适配器

本目录最初在 `migration/cloudflare-web` 分支完成独立开发与正式验收，现已随 `1.0.15` 合入 `main` 主干；它仅负责 Cloudflare 双 Worker 新产品（`service/cloudflare` 与 `upstreams/cloudflare_temp_email`）的 SpringBok 生命周期管理，不负责本地 `service/base` 或桌面客户端发布。
平台合同通过、产物能运行和 SpringBok 真实部署成功是三个独立结论。

## 当前入口与边界

1.0.82 同实例保数据升级按账号核验普通收件箱的连续提交批次，允许与临时邮箱同步同时发生。仅在升级窗口内，同一来源、纪元、账号修订和 UIDVALIDITY 下，逐批验证 `version`、`after_uid`、`updated_at`，附 `normal-inbox-sync-verified`。新增邮件须与数据库记录、原文和解析对象的键、字节数和回读 SHA-256 一致；旧业务列和对象仍逐项核验。未完成租约、重置、缺批、未知对象变更均不放行。精确备份、预览和恢复不使用该例外。

1.0.81 同实例升级和续更核验并发收件箱同步：仅当同一活动邮箱在升级窗口内同步成功、无租约与错误、`synced_at` 和 `sync_revision` 同时前进且增量符合分钟配额时，按主键验证这两个字段。其他旧列（含凭据、归属、分页和生命周期）及邮件仍须原值保留。通过该路径时附 `mailbox-sync-progress-verified`，不更改精确备份、恢复或预览校验。

1.0.80 同实例升级和续更遇到邮件地址行变化时，按整数主键验证 `address.updated_at`：只接受升级采样开始至复核期间（最多一小时）向前推进的标准 UTC 访问时间。所有其他旧列仍逐行按类型校验，缺失地址、密码或来源变更、时间回退均失败。该路径通过时回执附 `address-activity-verified`。不改变备份一致性、恢复、预览及其他表的验证，不修改线上数据结构或权限。

1.0.79 更新共享服务及上游 E2E 邮件测试依赖，保持生产双 Worker 依赖不变。保数据升级与续更在 D1 核验异常时新增失败检查 `preserve-<库角色>-<预定义表标识或 other>-<table|columns|rows>`，分别表示缺表、缺列或旧行多重集不匹配。不回传业务值、任意表名、摘要或记录数，保留原错误码和失败门槛。无新增迁移或权限。

1.0.78 修复会话阅读视图中深色正文叠在深底上、通知表格短列逐字断行的问题。按清洗后的正文和样式选择阅读底色，保留邮件自带色块；表格按单词计算列宽，长链接和代码仍可折行。无新增迁移、权限或部署配置变更。

1.0.77 缩短一致性采样窗口。对象读取后先复核清单，再按邮件库、平台库、平台库、邮件库的顺序独立完成四次原生导出，随后下载并回放。仍严格比较双库完整 witness、自增序列和前后对象清单，不忽略定时任务写入或任何业务行变化，备份持久化和回读门槛不变。

1.0.76 将快照阶段的云请求失败标为固定操作及 HTTP 状态或网络错误，不回传响应、URL 或凭据。只对 R2 列表 GET 和只读自增序列 SELECT 的瞬态错误最多额外尝试两次，不重试 D1 导出、轮询或写入。通用 `EASYEMAIL_CLOUD_REQUEST_FAILED` 的保数据升级仅接受锁定的 1.0.75 父提交及实测 1.0.72 线上提交；仍需无父备份、双端验真及新备份回读成功。

1.0.75 离线回放 D1 导出时，仅将包含 NUL 的完整单引号文本值无损转成 UTF-8 十六进制 TEXT 表达式。原始导出和归档摘要不变，结构、注释、标识符中的 NUL 仍拒绝。`EASYEMAIL_PLATFORM_SQL_NUL` 仅允许下述写前修复，仍须重新备份并验真。

1.0.74 将 D1 离线 SQL 回放改为按完整语句分块，保持显式事务、原始换行与完整性检查。原生导出错误仅回传库角色及固定错误类别。业务对象备份与发布后核验最多并行 8 个 GET，写入仍串行。`EASYEMAIL_SNAPSHOT_SQL_INVALID` 仅可走独立的写前修复：双端必须仍为一致的旧版且无父任务备份，重新生成、持久化并独立回读验证备份后才允许迁移和发布；不跳过任何失败语句。

1.0.73 优化普通邮箱聚合查询：从已授权账号和当前邮件批次范围读取邮件，再按 ID 关联同步回执，避免历史空回执放大查询量；会话按窄行排序分页后再读取摘要。首屏成功后再自动同步，合并短时间内的多源刷新，区分加载失败与空列表并支持重试。构建时预加载入口的静态模块，不提前加载其他工作区。无新增 D1 迁移、权限或部署配置变更。

1.0.72 升级 SBA 备份打包与分片传输以支持多外部邮箱真实容量，并开放 `EASYEMAIL_SNAPSHOT_TOO_LARGE` 的写前修复恢复：原 `easyemail-snapshot-v1` 将全实例 R2 业务对象总量限制在 `128 MiB`（与单外部邮箱上限 `128 MiB` 冲突）、单 D1 SQL 限制在 `64 MiB` 且未压缩单对象上传；现新增 `snapshot_parts.py` 与 `easyemail-snapshot-v2` 压缩分片格式——小快照继续使用原单文件 `v1`，大快照自动改用 `ZIP_DEFLATED` 压缩并按每片 `<= 32 MiB` 切分后以独立上下文绑定（`sha256(id + ":part:" + index)`）AES-256-GCM 逐片加密上传至 `OUTBOX/_easyemail-sba/backups/<id>.part-NNNN.eesba`、最后写入带 `task` 元数据的加密描述符 `<id>.eesba`，并逐片独立回读解密重组核验全部 D1 witness 与 R2 链接（`preview_repair_state.py` 同步支持 `v1`/`v2` 回读，完全兼容既有 `object-control.mjs` 与 Cloudflare 单请求体上限）；同步将总对象上限提升至 `1 GiB`（最多 50,000 对象）、`MAX_SQL` 提升至 `256 MiB`（单表最多 500,000 行）并严防压缩炸弹（流式逐字节核验解压长度）；将写前零变更中止码 `EASYEMAIL_SNAPSHOT_TOO_LARGE` 加入 `complete-prewrite-update` 修复允许名单（继续严格核验原运行版本与无父任务备份写入）。无新增 D1 迁移或运行时配置变更。

1.0.71 修复 NMail 会话阅读器 HTML 对比度渲染异常与页面视觉重量失衡，并同步清洗列表截断标签摘要与误检群号验证码：在 `mail-safe-css-engine.ts` 新增 `detectMailReaderScheme` 与 `document-light` 浅色阅读画布模式（自动为含浅色背景、深色字色、表格卡片或品牌图片的富 HTML 邮件提供完整浅色纸面 `#FFFFFF` / `#1F2328`，纯语义 HTML 与支持 `prefers-color-scheme: dark` 的邮件保持与工作台一致的 `#0E1218` 深色画布），基础样式改用零优先级 `:where(...)` 避免覆盖邮件自身 `body`/`a` 样式，保留安全校验后的 `<font color/face/size>` 与 `<center>` 并在深色模式下对浅色表面单元格加装 `data-ee-surface="light"` 对比度兜底；保持严格 `sandbox=""` 隔离的同时移除失效的 `520px` 固定高度，改为 Flex 撑满可用阅读高度并匹配主题细滚动条；移除阅读区头部、辅助栏、正文画布与底部回复栏的多处左对齐 `780px` 截断，统一 `24px` 左右对齐基准、居中独立固定宽度邮件卡片、将纯文本邮件面板化并将桌面列表宽度调整为 `clamp(320px, 25vw, 396px)`；同时在 `message-preview.ts` 与前端清洗被截断的未闭合 HTML 标签摘要，并在 `otp.ts` 过滤 9 位 QQ 群号等无语境长数字误判。无新增 D1 迁移或部署配置变更。

1.0.70 进一步精简 NMail 会话阅读器并升级 AI 摘要与多语言翻译双屏对照及持久化缓存：删除右侧会话阅读区顶部的重复验证码横条（仅保留左侧会话列表胶囊一键复制），并移除辅助栏中 `外链`、`加载图片`、`纸张浅底` 三项低频开关，辅助栏仅保留左侧 `[✦ AI 摘要] [翻译 ▾]` 与右侧 `[阅读视图 | 纯文本]`；在会话阅读器中默认加载常规邮件图片（Worker 顶层 CSP 放行 `img-src 'self' blob: data: https: http:`，同时继续自动剥离 1×1 追踪像素）并自适应 HTML 阅读高度；`otp.ts` 排除 `#` 前缀十六进制色值（如 `#151515`）误判；全量邮件开放用户显式点击的 `AI 摘要` 与 `翻译 ▾` 悬浮目标语言菜单（取消本地验证码邮件拦截，仍保留外发 PII 脱敏与起草草稿拦截），点击后展开左右 50/50 互斥双屏对照（左原文、右摘要或译文，右上角 `✕` 一键关闭还原全宽）；新增只增表的平台 D1 迁移 `0069_mail_ai_result_cache.sql`（`mail_ai_result_cache`，使用 `MAILBOX_KEYRING` 按用户与缓存键绑定加密）与 `GET /api/v1/ai/cache` + 前端内存双层缓存，确保同一邮件的 AI 摘要与各目标语言译文仅请求一次、零重复消耗 Token。

1.0.69 全面精简 NMail 收件箱信息密度、阅读器辅助栏排版与快捷回复交互：在共享提码核心 `otp.ts` 中剥离 HTML `<style>/<script>/<head>` 非正文块并过滤 CSS 尺寸单位（如 `600px`）、系统/架构词（如 `Win64`）与 ISO 日期等误检，配合 `message-preview.ts` 清洗摘要中的 `[image: ...]` 占位前缀；顶栏计数为 `0` 时自动隐藏，并将新建邮箱与绑定外部邮箱/Agent 入口收纳至邮箱筛选下拉菜单底部；左侧会话列表收敛至 `340px`、按筛选上下文智能隐藏重复来源标签并拉开未读/已读三级字阶；右侧阅读区对单封会话去除外层卡片框与冗余 `[1 封]` 胶囊、合并发件/收件就地复制信息行，统一单行 `28px` 阅读辅助栏（`AI 摘要 / 翻译 / 外链` 按需独立抽屉展开，固定右侧 `[阅读视图 | 纯文本]` 不掉行），将纯文本超长裸链转为紧凑域名核验芯片、消除正文 `<pre>` 嵌套滚动条，并将底部回复区收敛为默认单行轻触展开栏（自动识别 `noreply` 弱化提示）。无新增 D1 迁移或部署配置变更。

1.0.68 消除 Cloudflare Workers 定时任务重复扫描 D1 `sqlite_master` 的无效行读取开销：移除 `runAgentFollowups`（`agent-followup-runner.ts`）、`runAgentAutoInbox`（`agent-auto-inbox-runner.ts`）与 `cleanupIdentity`（`rate-limits.ts`）进入前的独立 `sqlite_master` 表存在探测查询（68 项迁移下每次无索引全表扫描约 482 个 schema 对象），统一通过封闭白名单 `isMissingTableError`（`schema-capabilities.ts`）直接执行首条业务索引查询并在旧库缺表时按精确表名安全跳过（同步覆盖 `runBoardTaskSchedules` 预迁移缺表保护）。冷启动与热实例下两条每分钟 `sqlite_master` 探测均降为 `0` 次调用、`0` 行读取；旧库缺表安全跳过、原地迁移后零重启即时恢复、跨库隔离与瞬态 D1 错误透传保持不变。不改变 Cron 触发频率、执行顺序、重试、租约、幂等、索引或部署配置，无新增 D1 迁移。

1.0.67 修复 NMail 收件箱无法拉取外部绑定邮箱（如 Gmail/QQ/163 IMAP 与 OAuth2）及自建/临时平台邮箱新收验证码邮件的问题：新增统一收信同步控制器 `useInboxSync`（支持进入收件箱首屏自动同步、绑定新邮箱即刻同步、切换单邮箱筛选同步、切回浏览器标签页与 30 秒前台静默轮询同步，以及顶栏 `↻` 按钮与空状态「同步收信」显式全量同步，按并发与限流边界调用 `POST /api/v1/normal-accounts/:id/sync` 与 `POST /api/v1/mailboxes/:id/sync`）；在顶栏筛选下拉与空状态中明确区分「待授权」外部邮箱并引导认证；`useConversationPage` 新增会话/检索索引构建中（`*_index_pending`）自动重试与同路径无闪烁刷新；统一会话接口（`sources=*`）为平台邮箱补齐正文预览 `snippet` 与 `otpCode` 自动提取，使验证码胶囊与阅读器验证码复制横幅全渠道一致展示。无新增 D1 迁移或部署配置变更。

1.0.66 全站逐界面交互与激活态精细优化（消除鼠标点击后残留的大片荧光描边）：新增全局指针/键盘输入模态追踪（`data-modality="pointer"` 下抑制鼠标点击、二级弹窗开闭焦点回退及 `#workspace-content` 容器产生的荧光外轮廓，按 `Tab` 键时完整保留无障碍键盘焦点环）；移除全站输入框、下拉框与多行文本框点击时的双层 2px 荧光外框，收敛为柔和 1px 边框抬升并补齐主按钮文字色同步过渡；统一全站 `SegmentedControl`、顶栏导航/切换器/下拉菜单、会话列表行、阅读器视图切换栏（`纯文本 / 安全 HTML / 保真排版`）与翻译栏、验证码提示条、任务卡片、创建邮箱/绑定外部邮箱/绑定外部 Agent 侧栏及胶囊输入组为中性高亮选中态，确保每个界面仅保留单一主操作按钮承载信号黄视觉重心。仅更新网页交互、样式与无头浏览器回归测试，无新增 D1 迁移或部署配置变更。

1.0.65 修复发信后收件箱工作区出现上半屏空白排版错乱的问题：移除 `[data-view="inbox"] .workbench-content > div:not([hidden])` 通配选择器对 `.workbench-notices` 的误命中（避免通知容器被赋予 `flex: 1` 平分半屏高度），为收件箱挂载容器指定独立类名 `.workbench-inbox-stage`；将「邮件已发送」「回复已发送」「任务已创建」等瞬时操作状态统一改用 `@neuro/ui` 标准 `ToastViewport` 悬浮吐司（零布局位移、自动收起与点击关闭），同时将持久错误横幅移入 `WorkbenchShell` 顶栏下方的固定高度 `banner` 槽位并提供关闭按钮。仅更新网页交互、样式与回归测试，无新增 D1 迁移或部署配置变更。

1.0.64 为生产实例 `easyemail-main` 解除自建平台邮箱（`self` 10 个域名）发信的初始 2 地址白名单限制（`recipient_not_allowed`）：在绑定完整实例配置摘要的 `gmail_receive_policy` 下，将 `easyemail-main-email` 的 `SEND_MAIL` Worker 绑定升级为无 `allowed_destination_addresses` 限制的原发绑定，并将 `easyemail-main-platform` 的 `self.sendRecipients` 升级为 `["*"]`（升级前预检精确兼容 `< 1.0.64` 既有受限绑定，发布后精确读回无限制绑定；隔离与预览实例保持不启用外部发信）；同时在发信弹窗、会话内联回复与任务派发中严格校验 `outgoing.state === "accepted"` 并精确分类回显上游发信拒绝原因，杜绝拒收/未知回执被误报为发送成功。无新增 D1 迁移。

1.0.63 修复已添加外部邮箱与多分页平台邮箱在「发件邮箱」中无法选择的问题：在发信弹窗、任务派发身份选择器、会话内联回复及账户「外部邮箱认证」中完整列出全部已绑定外部邮箱并支持单点/批量一键启用 SMTP 发信（后端 `PUT /api/v1/normal-accounts/:id/smtp` 新增仅限登录会话且绑定同源配对服务器的 `reuseAccountCredential` 凭据重加密复用，拒绝 API Key 与异源服务器调用）；密码/授权码绑定外部邮箱时默认同步启用配对 SMTP；工作台邮箱与外部账号列表升级为 `limit=100` 自动跟随 `nextCursor` 全量拉取，并在创建平台邮箱及完成 Google OAuth 回调后即时刷新发件源。无新增 D1 迁移或部署配置变更。

1.0.62 修复 NAccount 登录页长时间停留或等待邮箱 MFA 验证码后的回调误报过期问题：将普通未登录页签本地 `sessionStorage` PKCE 事务窗口放宽至 7 天并容忍 60 秒时钟回拨（已登录账号绑定维持 30 分钟短窗口，授权码与 `id_token` 时效仍由服务端严格校验），同时在已有活动会话恢复时清除非绑定类陈旧回调错误横幅。仅更新前端认证回调与回归测试，无新增 D1 迁移或部署配置变更。

1.0.61 完成 Cloudflare 邮件中心全链路性能优化：新增只增索引的平台 D1 迁移 `0068_performance_indexes.sql`（覆盖会话回填待处理行部分索引 `messages_thread_pending`/`normal_messages_thread_pending`、外部邮箱时间线 `normal_messages_received_timeline`、按用户批量读取 SMTP 配置 `normal_smtp_configs_user` 与活跃看板任务 `idx_board_tasks_user_status`）；无全文检索词时剥离会话与聚合查询窗口函数 CTE 中的正文大字段，并在热态索引就绪时跳过冗余复查；邮箱同步每页单次预加载收件规则快照替代逐封查询，`GET /api/v1/normal-accounts?includeSmtp=1` 与 `/api/v1/orch/mailboxes` 改为单次批量查询 SMTP 状态；Web 端启用 ESM 按需代码拆包（首屏 `app.js` 缩减逾 50%，公开验真同步支持最多 64 项构建资源哈希核对）、裁剪首屏废弃请求与切页重复拉取，并对会话列表行及线程详情卡片做 `memo` 隔离与在途详情请求防中断保护。不改变业务数据模型、权限、允许名单或部署资源，完整保留全部历史数据。

1.0.60 全面升级为 **NMail** 极简零侧栏顶部单栏工作台（方案 B）并新增 4 泳道 Agent 任务板闭环：移除左侧栏，左上角采用主题色信封图标与 `NMail` 品牌标识，顶部 `46px` 单栏融合 `[收件箱 | 任务]` 分段切换、三色邮箱/Agent 筛选下拉（`全部邮箱` 前无圆点，下拉内按 🟢 长期邮箱 / 🟡 短期邮箱 / 🟣 Agent 分类）、搜索、`✦` 创建邮箱、`+` 双绑定菜单（绑定外部邮箱 / 绑定外部 Agent）、刷新与右上角 `[发信] [设置] [账户]`（设置与账户页自动隐藏「发信」）；收件箱全量切换为会话模式并支持关联任务直跳与底部内联回复；新增平台 D1 迁移 `0067_board_tasks.sql`（`board_tasks`、`board_task_events`）与 `/api/v1/board-tasks` 接口，支持「待派发 / 执行中 / 待确认 / 已完成」4 泳道拖拽流转、右侧任务详情抽屉追问、接入 Worker 每分钟 Cron 的每日/每周定期派发、Agent 回信自动匹配推进至「待确认」及 Agent 使用 API Key 通过 `PATCH /api/v1/board-tasks/:idOrCode` 自主回写状态与摘要；「发信」二级弹窗统一支持「编写邮件」与「编写任务」双模式切换。

1.0.59 实现双分区「邮箱 / Agent」工作台与邮件型 Agent 协作闭环：移除左侧顶部 `+ 创建邮箱` 按钮与底部「更多」弹窗（底部仅保留「设置」与「账户」）；左侧「邮箱」区配备 `✦`（创建邮箱）与 `+`（任意视图直开「绑定外部邮箱」二级弹窗），「Agent」区垂直对齐配备 `+`（绑定外部 Agent）并提供「全部任务 / 进行中 / 已完成」及「我的 Agent」快捷列表；「账户」页在「外部邮箱认证」下方新增独立「外部 Agent 认证」卡片集中管理 Meta Muse Mail、AgentMail、ClawEmail、WorkBuddy 与自定义邮件型 Agent；全新统一 Agent 任务工作区将用户可发信邮箱与外部 Agent 往来邮件按主题聚合为任务对话并支持对话内追问与收件箱阅读页一键「转给 Agent」；发信通道与 Agent 会话仅在进入 Agent 工作区或打开派发弹窗时按需拉取，且「账户」「Agent」「设置」页均不显示顶部「写信」按钮。仅更新网页交互、样式与 Web 测试，不修改后端接口、部署配置或允许名单，无新增 D1 迁移。

1.0.58 对标 Gateway 重构「设置」与「API Key」工作区：移除设置页右上角「写信」按钮，将 `设置` 标题与 `AI 与翻译设置` / `API Key` 合并进单条 `46px` 顶栏胶囊 Tab；AI 与翻译设置收束为两张零表头极简卡片（`[服务商 | 名称]` 拼接前缀胶囊、同宽输入列与分段翻译选项）；API Key 主页改为顶部 API 地址复制胶囊 + `+ 新建密钥` 按钮 + 紧凑台账，点击后弹出 Gateway 风格二级弹窗「新建密钥」，默认「全部权限」与「永不过期」（后端 `POST /api/v1/api-keys` 新增 `expiresInSeconds: null` 无限有效期支持，返回 `expiresAt: null`，兼容既有 `INTEGER NOT NULL` 凭据与撤销栅栏），并支持「只读」快捷预设与 5 大粗粒度模块自由多选，创建后同弹窗一次性展示并复制密钥。无新增 D1 迁移。

1.0.57 精简「更多功能」菜单（移除「订阅邮件」「收件规则」「联系人」「普通邮箱」「账户」「平台管理」及自动化中的「WorkBuddy 邮箱」「Agent 邮箱」，保留「Agent 任务」「Agent 线程」「Agent 服务」为单列紧凑弹窗），新增独立「设置」入口与 Gateway 风格 UI/UX 统一：全站 `46px` 连续顶栏与 `224px` 左侧栏 `3px` 信号线激活态、底部纵向工具区（设置 / 更多 / 账户行）、`40px` 全宽设置副标题 Tab 条（`AI 与翻译设置` + `API Key`）、`SettingRow` 键值分组卡片（`@neuro/ui` `<Switch>`）与 API Key 台账表（含 `<CopyButton>`），并在退出登录时立即中止账户页在途拉取。仅更新网页交互、样式与 Web 测试，不修改后端接口、部署配置或允许名单，无新增 D1 迁移。

1.0.56 合入单左侧导航栏与右上角写信/悬浮筛选新版工作台，开放 NAccount 同主体委托邮箱调度接口（`/api/v1/orch/*`，支持 Orchestrator 凭短期受限 JWT 列举邮箱、同步、检索/读取邮件及发信回信），并在升级保全与恢复校验中排除分钟级定时清理的短期认证限流与过期会话行（支持对 `EASYEMAIL_DATABASE_ROWS_NOT_PRESERVED` 已发布父任务执行 `complete-prewrite-update` 保数据续更）。无新增 D1 迁移。

1.0.55 合并工作台左侧双栏为单一 `236px` 邮件导航侧栏（移除外侧独立「写信」与「收件箱」窄栏，将视图导航与「我的邮箱」移至最左侧并在底部固定「更多 / 账户」入口），将亮黄「写信」主按钮移至工作区右上角，删除顶栏右上角重复的「未读」与「星标」快捷按钮，并将「筛选」面板改为绝对定位悬浮下拉弹窗（覆盖展示、零布局位移，支持点击外部/`Esc`/应用筛选自动收起）。仅更新网页交互、样式与 Web 测试，不修改后端接口、部署配置或允许名单，无新增 D1 迁移。

1.0.54 将「写信」「草稿箱」「已发送」「发送队列」全部整合进三栏邮件工作台，取消独立写信页面：桌面端点击写信/回复/草稿继续编辑在右下角呼出停靠式写信浮窗（支持最小化底部胶囊、居中展开专注模式与移动端全屏抽屉），统一平台邮箱与外部 SMTP 邮箱为单行发件选择器，允许直接点击「发送」并按需展开抄送/密送/通讯录/附件/定时与撤回缓冲/AI 润色抽屉，同时完整保留幂等键、发送不确定态核对、撤回缓冲与云端草稿版本保护；左栏原生集成草稿箱、已发送与发送队列视图。仅更新网页交互、样式与 Web 测试，不修改后端接口、部署配置或允许名单，无新增 D1 迁移。

1.0.53 重构「聚合收件箱」为 NeuroDesign 三栏工作台（桌面端左栏 `224px` 视图与「我的邮箱」导航含悬停一键复制/实时收信、移动端 `<= 900px` 抽屉；中栏单邮箱上下文操作条与三行富摘要卡片含解析后发件人、正文预览片段及一键复制验证码胶囊；右栏有邮件时桌面常驻分屏阅读、键盘 `↑`/`↓` 切换及顶部验证码高亮复制横幅），并在后端临时与普通邮箱列表/详情接口补充 `snippet` 与 `otpCode` 字段。不修改部署配置或允许名单，无新增 D1 迁移。

1.0.52 为生产实例 `easyemail-main` 扩充自建邮箱 `self` 可用根域名至 10 个（`aiaimimi.com`、`yamiyu.com`、`aiaimimi.pp.ua`、`aiaimimi.cc.cd`、`aiaimimi.us.ci`、`yamiyu.pp.ua`、`yamiyu.cc.cd`、`yamiyu.us.ci`、`neuroloom.pp.ua`、`artloom.cc.cd`），同步下发至 `easyemail-main-email`（`DOMAINS`/`DEFAULT_DOMAINS`/`SEND_MAIL_DOMAINS`）与 `easyemail-main-platform`（`self.domains`）；更新前只读校验新增 9 个 Zone 的归属、Email Routing 就绪态与可迁移 Catch-All（仅允许已指向本 Worker、旧 `cloudflare_temp_email` 或 `drop`，拒绝覆盖个人转发规则），发布并确认数据保全后再切换并回读确认各 Zone 的 Catch-All 路由。隔离与预览实例不继承上述多域名；无新增 D1 迁移。

1.0.51 在后端将 `moemail`、`gptmail`、`im215` 设为仅管理员可见且仅管理员可分配（普通用户的目录查询、域名查询、前缀查询与手动/自动分配均隔离，管理端保持独立可见与配置）；并在「创建邮箱」弹窗、成功横幅与「已创建邮箱」列表中明确标示 `self` 为无有效期自管理邮箱、`temporam`/`duckmail`/`guerrillamail` 为带有效期临时邮箱（以及管理员专属分组与徽章）。不修改部署配置或允许名单，无新增 D1 迁移。

1.0.50 为生产实例 `easyemail-main` 启用已验收的零 Key 公共临时邮箱通道 `duckmail`（`https://api.duckmail.sbs`，`authentication: "anonymous"`）与 `guerrillamail`（`https://api.guerrillamail.com/ajax.php`，`guerrillamailblock.com`，`authentication: "anonymous"`），并将 `moemail`（`https://sall.cc`）、`gptmail`（`https://mail.chatgpt.org.uk`）、`im215`（`https://maliapi.215.im`）加入平台端点允许名单以支持管理员在「平台管理」按需填入自有 API Key 启用；后台新增供应商按类型自动预填默认 API 地址。隔离与预览实例不继承上述外部通道与允许名单；无新增 D1 迁移。

1.0.49 移除侧栏独立的「邮箱」管理页面，仅保留其中的创建邮箱能力并以与「绑定外部邮箱」统一的 Gateway 风格双栏二级弹窗呈现，直接以 `+ 创建邮箱` 按钮集成在「收件箱」顶栏内（支持通道/自动分配切换、随机与自定义前缀、未决创建幂等核对、一键复制地址/写信与已创建邮箱历史），并修复窄屏阅读器列表隐藏与筛选条换行问题。仅更新网页交互、样式与 Web 测试，不新增数据库迁移或修改后端接口、权限、内置端点目录或部署配置。

1.0.48 全面精简「聚合收件箱」界面：采用与侧栏 `60px` 品牌线齐平的全幅连续工作区与双栏阅读，顶栏按钮全面去框图标化并收拢至单行检索条，列表常态隐藏多选框列并在悬停/多选时显现，批量整理压缩为单行 `42px` 图标操作条，阅读区去除冗余外框并收敛为「回复 + 4 项轻量图标」，会话列表同步升级为统一行布局。仅更新网页交互与样式，不新增数据库迁移或修改权限、邮箱接入、内置端点目录或部署配置。

1.0.47 移除工作台左下角账号弹出菜单，点击左下角头像直接进入「账户」页面，并将全站「账号安全」文案与入口统一更名为「账户」；NAccount 登录用户在身份栏保留完整账号标识。仅更新网页交互与文案，不新增数据库迁移或修改权限、邮箱接入、内置端点目录或部署配置。

1.0.46 全面精简 Web 界面去除解释型 UI，将外部邮箱认证与在线连通性测试整合进「账号安全」弹窗，保留原有 `gmail-oauth`/`gmail` 端点标识并为 `easyemail-main` 启用内置标准 IMAP/SMTP 目录（覆盖国内、国际主流/隐私、企业邮及 AgentMail/MailSlurp/Hostinger/Migadu/Purelymail/WorkBuddy/ClawEmail/Meta Muse 等服务商，配专属官方矢量图标）。从 1.0.45 升级时写前预检仍核对原无内置目录开关的配置，发布后读回 `ENABLE_BUILTIN_MAIL_ENDPOINTS=true`；隔离与预览实例不启用外部端点。无新增 D1 迁移，仍须保留 0066 与既有账号/申请数据。

1.0.45 参考 Loom 更新「账户与邮箱」工作区：显示当前身份、邮箱状态与搜索。只更新网页交互，不新增数据库迁移或修改权限、邮箱接入或部署配置。

1.0.44 新工作台按当前账号核对每次会话请求，换号或会话失效后关闭旧页面中的工作区，附件与原信下载也经过校验。兼容既有无预期账号头的客户端和独立 Bearer 调用；发布前已打开的旧页面须重新加载才有此保护。无新增迁移、权限或部署配置，仍须保留 0066 和已有申请记录。

1.0.43 邮件清理申请支持受理前撤回、人工处理登记、独立复核、历史和再次申请。平台 D1 增量迁移 `0066_mail_data_decisions.sql` 仅新增可空列、索引和申请结果表，保留原记录。不执行邮件清理、上游调用或账号变更。升级前须有可验证的双库和对象备份；升级后修复或回退代码须识别 0066 和已有申请终态，不能直接降回 1.0.42、删迁移记录或用旧快照覆盖新增申请。

1.0.42 个人邮箱按原信回复时识别 Message-ID、References 和 In-Reply-To 外围的折行和注释，不转发注释内容。无可靠原信标识时仍不附会话头。仅变更个人回复链路，不改收件入库、Agent、授权、数据库或部署配置。

1.0.41 个人邮箱按账号、版本和操作键核对发信回执。明确拒收后可继续编辑副本，或从原账号未清理的拒收记录恢复到空白编辑器。恢复不重发、不更改原回执或已提交草稿。仅修改 Web 和测试，不改投递、授权、数据库或部署配置。

1.0.40 个人邮箱的回复与草稿不再依赖发信设置读取成功。SMTP 配置或目录尚未确认时不可发信，恢复后保留原回复关联；未启用发件的账号仍须本人开启。仅调整 Web 与测试，不改变服务器投递、配额、权限、数据库或部署配置。

1.0.39 个人收件箱新增手动连续同步，每轮串行最多 5 批、合计最多 15 封。离开页面或选择停止后不再开始新批次。只有核对过的提交回执允许自动进入下一批，未知结果需本人核对或同键重试。未新增后台收件、修改服务器文件夹同步策略、放宽限额或变更权限、数据库、部署配置。

1.0.38 收件箱刷新时按原筛选重新核对已加载的页，保留仍匹配的阅读项，归档或不再匹配时关闭。个人邮件详情失败可原位重读。仅读取平台缓存，未更改上游连接、投递、权限、数据库或部署配置。

1.0.37 离开原邮件或工作区后，取消未完成的个人回复预览，不跳转到旧收件人的写信页。账号菜单退出前提示未保存的个人与平台草稿，附件上传锁定期间也保持浏览器离页提醒。未把草稿写入浏览器存储，未改动服务端投递、授权、数据结构或部署配置。

1.0.36 个人与平台邮箱在首次发信、排队和存草稿之前检查完整请求的 UTF-8 字节数、收件地址和正文等字段。可在原处修改超限内容，不发起无效请求；已提交但结果不确定时仍按原操作键核对。没有放宽服务器限制或变更投递、权限、数据库和部署配置。

1.0.35 个人与平台邮箱的 AI 润色仅属于发起请求时的那份草稿。编辑、替换或锁定后撤销本地确认并忽略旧响应，取消浏览器等待不等于撤回服务商已经收到的请求。含脱敏标记的建议只能参考，超出编辑器长度的结果不能覆盖原文。未改变投递、授权、数据库或部署配置。

1.0.34 模型连接测试仅允许本人会话，须确认已保存的版本和接收端。仅发送固定测试文本、模型标识及已存认证密钥，结果不回显上游内容。Worker 手动拒绝跳转；测试成功不代表邮件可外发。设置写入按版本原子核对，更换服务商或地址须填入新密钥或明确清除旧密钥。既有密文仍可在原配置使用。未新增邮件外发接收端、密钥、资源或迁移。

1.0.33 个人 INBOX 手动同步优先读取最近来信，继续同步可补历史。沿用每批 3 封、只读连接、原回执和存储上限。未完成的历史范围随同一代批次的 manifest 提交；0065 只增加最新回执查询索引，不改业务行、Agent、独立文件夹、权限、凭据或资源。回退需使用保留 0065 和完整迁移核验的兼容版本，不可直接部署仅认可 64 项迁移的旧适配器；旧读取逻辑只能增量收件，恢复新版后才会继续补历史。

1.0.32 将邮件 Worker 与平台地址认证测试锁定在同一 Hono 4.13.26 补丁版本，更新邮件正文净化库 DOMPurify 与本地测试、静态检查工具的依赖。仅调整依赖及发布测试，不改变邮箱权限、数据库、密钥或部署资源。

1.0.31 Google 授权返回后，登录状态临时读取失败可在当前页重试，授权码只暂存于页面内存；会话失效仍需重新授权。个人邮箱目录、平台邮箱、接入方式和同步记录独立展示错误与重试入口，不把读取失败当作没有邮箱或邮件。已连接邮箱可直接进入对应发件身份。无资源、凭据、权限或数据库变更。

1.0.30「写信」可直接选择个人邮箱或平台邮箱。回复沿用原收件账号；个人 SMTP 须本人单独开启。撤回以服务器确认取消为准，原提交记录不改写，可将保留的内容另存为新草稿。仅更新 Web，不改授权范围、账号凭据、数据库或部署资源。

1.0.29 登录后默认显示各邮箱已同步的收件箱，点选邮件后再展开阅读。可直接筛选未读、星标；添加、切换和同步从「邮箱」进入，联系人、订阅、设置和自动化集中到「更多」。Google 授权回调仍回到对应账号。AI 摘要和起草须按需授权，不自动同步、标记已读或发送。不变更业务权限、凭据、资源或数据库结构。

1.0.27 将 Web 品牌更新为 NeuroMail；保留 1.0.26 的 Gmail OAuth 2.0（IMAP 993 TLS、SMTP 465 TLS），普通邮箱可主动选择应用专用密码，成功授权的账号不自动降级。新增密码 SMTP 465 TLS，仍需单独填写凭据、启用并满足平台权限、配额和发送保护。部署不代授权、不自动发信。0064 仅新增清理申请表，无自动删除。未为原实例配置任何经审核的外部 AI 接收端。

原 `easyemail-main` 实例的 SpringBok 输入不可编辑。应用策略绑定完整配置摘要，额外端点只加入该实例的封存产物，其他实例、预览和隔离包不追加。精确的 1.0.25 来源要求密码 IMAP 和空 SMTP；1.0.26 指定 SHA 要求双 IMAP 和仅 OAuth SMTP；发布后必须读回候选完整配置。旧版不识别新增绑定，回退需显式反向迁移，保留扩展表与旧数据。

沿用现有 SpringBok 密钥组，不改主密钥。迁移 0063 只新增客户端密文表和可空缓存来源列。管理员在新版「平台管理」按 [Gmail 接入](../docs/cloudflare-google-oauth-slice.md) 安全配置 Google 客户端；配置前不展示可用 OAuth 端点。不把客户端密钥放进仓库、部署描述、日志或预览。

1.0.24 将 Web 邮箱改为深色双栏阅读布局：邮箱目录与添加引导分开，选定邮箱后以邮件列表和正文为主，按需展开设置、整理与翻译。保留未决创建核对、凭据恢复、远端操作保护和窄屏返回焦点。只变更 Web 界面，不更换登录策略、存储或部署资源。

1.0.23 更新 Web 工作台：点击单行账号入口可查看完整账号、进入账号安全或退出登录。邮箱管理、聚合与订阅读信、写信、联系人、Agent 和设置页面调整信息分区及窄屏导航。高级筛选按需展开，批量操作在选中邮件后显示。本次沿用原登录策略、存储和部署资源。

自 1.0.22 起，启用 NAccount 的站点只提供「使用 NAccount 登录」，不再提供旧账号登录或找回密码入口。普通用户调用密码登录接口返回 `403 naccount_login_required`；仅为 SpringBok 验收保留配置指定、有效且具有平台管理员角色的引导账号。未启用 NAccount 的本地模式不变。

旧账号不再适用下方历史版本的密码登录绑定流程。仍有有效会话的用户可在「账号安全」中主动绑定尚未使用的 NAccount。已退出且未绑定的用户不能用旧密码重新登录；首次登录仍创建独立账号，不合并或删除历史数据。本次不变更数据库结构、密钥或部署资源。

1.0.21 更新[订阅邮件工作区](../docs/cloudflare-subscriptions-slice.md)：宽屏分栏阅读、窄屏键盘返回，分页刷新保留选择，读取失败可按原游标重试，切换来源时取消过期读取。沿用 1.0.20 的身份、数据与部署配置，不新增迁移或云资源。

1.0.20 补齐 NAccount 首次登录创建独立空账号的路径，用户、绑定和会话原子写入，已有绑定继续使用原账号。需要旧数据时先用原密码登录并显式绑定；不按昵称或邮箱认领旧账号，不改写密码散列，不清空数据或新增迁移。继续使用 1.0.19 接入的正式 issuer `https://auth.aiaimimi.com`（Authorization Code + S256 PKCE 后端交换、JWKS RS256 与 `/oauth2/v1/userinfo` 联合核验）。详见 [NAccount 发布门禁](../docs/naccount-owner-migration.md)。

1.0.18 为 `complete-prewrite-update` 补齐 SBA v3 修复结果契约要求的四项完备检查标识（`unchanged-resources-verified`、`data-preserved`、`repair-completed`、`service-ready`），并支持对已完成备份与双 Worker 发布但因缺少上述标识被执行器标记为 `SBA_RESULT_INVALID` 的父任务，在核验父备份存在且线上公开版本精确匹配父版本后完成受控闭环升级。

1.0.17 将 `complete-prewrite-update` 收敛为复用与 `update_deploy.py` 完全相同的短路径单次构建（`build/`），避免在 Windows 执行器临时目录下为旧父版本二次检出长路径构建触发 `MAX_PATH` 限制（`EASYEMAIL_BUILD_FAILED`），同时继续核验线上公开版本证明、双 Worker 配置读回与私有 OUTBOX 无父任务备份写入后再执行四次静默窗口采样的持久备份与保数据升级。

1.0.16 为线上每分钟/每 15 分钟定时任务并行的保数据升级增加写前静默窗口对齐与最多三次有界采样（仍要求每次双库导出与业务对象清单前后精确一致，不放宽 `exact=True`），并新增 `complete-prewrite-update` 独立修复动作：仅在线上公开版本与双 Worker 字节仍精确等于父任务前的旧正式版本、且私有 OUTBOX 不含父任务备份记录时，从当前运行版本执行完整持久备份与保数据升级。

1.0.15 将 `migration/cloudflare-web` 合入 `main` 主干，保持双 Worker 运行时、数据库 schema 与公开验真契约不变，支持从已部署的 `1.0.14` 正式实例平滑保数据升级至主干版本。

1.0.14 将原始首页通过 `/.well-known/easyemail-entry.bin` 作为公开二进制证据提供，并在
原首页的 asset 记录中声明唯一 `verificationPath`。校验仍精确核原 HTML/JS/CSS 字节，
同时核正常 HTML 入口可用；不关闭 Cloudflare Analytics、JavaScript Detections 或 WAF，
不改变正常浏览器的 HTML、CSP 或认证。旧 marker 仍按原合同检查，不默默放宽其哈希要求。
`complete-fresh-readiness` 仅接受 1.0.13 repair 的准确公开验真错误：重建并独立下载认证
双 Worker 字节、核原 marker 和网络 JS/CSS；原入口只核重建封存 HTML，不声称公开 HTML
原字节已经通过。先创建并独立读回加密持久备份，再发布修正、证明原数据和资源保持、
验证既有管理员及新公开证据，最后才绑定中性 catch-all。不会重新 bootstrap、迁移或导入数据。

1.0.13 的 `complete-fresh-publication` 独立修复仅接受 1.0.12 正式 deploy 的准确 Worker 发布错误。
`publication_state.py` / `worker_download.py` 要求 email 可执行模块与原固定源码重建字节完全相同、
platform 不存在、两域空闲、入口/cron 未开放、路由中性、初始化双库无业务历史且双桶私有空态。
写前重核身份后才独立发布、bootstrap、公开验真并绑定收信；不重放父任务或初始化数据库。
CLI 输出只在私有临时文件处理，公开错误最多附唯一数字 Cloudflare code，不上传原始输出。
该候选不等于真实云修复已通过；实际状态见 `docs/cloudflare-springbok.md`。

- `springbok.ps1` → `application.py`：先严格核请求、源码 SHA、origin 与干净工作树，再分流动作，原子写安全回执。
- `configuration.py`：公开配置、精确资源清单及既有发布描述；`routing=null` 不占用邮件身份。
- `build_environment.py`：本地 Git 校验和所有构建子进程均不继承业务秘密；隔离 HOME、缓存和配置。它不是恶意依赖的执行沙箱。
- `release.py`：在源码树外创建兄弟 `EasyEmail`/`NeuroDesign`，固定设计库提交、npm/pnpm 版本和冻结安装，然后复用现有双 Worker 发布准备链及 dry-run。它没有发布或资源创建模式。
- `prepare.mjs`/`release-stamp.mjs`：用真实运行时解析器核供应商配置，保留封存基础候选，生成自包含 Worker 入口、公开版本证明和带外摘要校验的发布文件清单。
- `public_verify.py`：不读取凭据，仅 GET 两个版本证明、两个健康入口、匿名 API 和 Web 资源；核 SHA/version/配置摘要及资源字节。不能替代私有数据、管理员或真实收发信验收。
- `initial_deploy.py`：首次部署编排；隔离模式复核同账号 workers.dev，正式模式先核声明的空闲 HTTP 域名和可选的中性收信路由。两模式均核两 D1 的真实 ID/空态和两 R2 的私有空态；原生 Wrangler 应用自营 schema 和 60 项迁移，再核完整迁移名与数据库完整性。
- `production_domains.py`：完整读取所属账号的 active Zones，以最长域名后缀选择真实 Zone，并在每个 Worker 发布前复查精确 hostname 的 DNS/custom-domain 空态。拒绝接管现有域名；custom-domain 列表必须以总数证明完整。
- `email_routing.py`：仅接受已启用且 ready 的根收信域；声明的 catch-all 必须是 API 管理、disabled/drop 的中性规则。公开验真通过后才复查快照并单次绑定到自营 Worker，核写响应和独立 GET。不启用 Email Routing、不改共享 MX/DNS；`routing=null` 严格不写邮件路由。
- `deployment_secrets.py`/`deployment_process.py`：稳定实例密钥派生、角色级秘密映射和发布前封存复核；构建不取部署秘密，只有发布命令取得 Cloudflare token 与当前 Worker 的临时 JSON 秘密文件，不把业务秘密放进命令参数。
- `private_files.py`：临时秘密目录先限制并读回权限；Windows 只允许当前用户 SID 与 SYSTEM，POSIX 目录 0700 / 文件 0600。`published_settings.py` 独立读回实际 bindings、vars、cron、workers.dev/preview 和 custom-domain 状态，不只信任 CLI 退出码。
- `initial_bootstrap.py`：复用真实自营初始化及平台注册/登录处理器，授予管理员、核自营供应商认证并注销验收会话；没有另写密码散列算法。
- `bootstrap_repair.py` / `bootstrap_pristine.py`：1.0.1 的可选独立 repair 仅处理 1.0.0 隔离实例的 `EASYEMAIL_CLOUD_REQUEST_FAILED`。先核原公开版本、原资源/秘密、schema/59 迁移、无历史自增业务使用、全部业务表空态和两个 R2 全空；四张迁移预置状态表必须逐字段保持源码初值，不能只比较行数。保留 schema/迁移及预置行证明后，仅发布新 Worker 并执行原生 bootstrap，不重建资源、不重新应用 schema、不重放父 deploy。发布后再次复核空态；任何写后不确定均为 unknown，无自动重试。跨请求核对不是全局原子快照，独立外部写入者仍需停止。
- `cloud_transport.py`：有界 HTTPS、禁止重定向与继承代理、写前私有记录；应用不重放已尝试的写步骤。写后失败或不确定结果为 `unknown`，不能笼统报 `failed`。JSON、公开验真及 ObjectStore 二进制 GET/PUT 均显式标识 `EasyEmail-SBA/1.0`，不伪装浏览器或修改边缘安全策略。
  实查 Worker 自定义域名列表 GET 的成功响应允许显式 `errors:null`；仅这个准确读取端点接受该形式，不接受缺失字段，不放宽其他接口或写请求，也不跳过域名清单完整性检查。
- `object-control.mjs`：仅封存后的聚合 Worker 提供独立秘密认证的 R2 控制入口；匿名或错误密钥为 opaque 404。允许有界列表、读取和带 SHA-256 的条件创建，不提供删除或覆盖。
- `snapshot_lifecycle.py` / `snapshot_bundle.py` / `archive-crypto.mjs`：两 D1 导出、两业务桶字节与原生元数据进入同一 AES-256-GCM 归档；以独立用途的派生密钥和快照 ID 认证。归档写入私有 OUTBOX 的 `_easyemail-sba/backups/`，独立下载、解密、重建 SQLite 并验证后才返回备份成功；不上传明文 SQL、邮件对象、密钥或私有回执为 CI artifact。
- `snapshot_links.py`：核对 ready 发件附件、未清除的普通/Agent 收件对象的大小与哈希；恢复到空目标后只改附件的 R2 version/etag，核其他单元格与 schema 未变。该恢复准备路径不会覆盖既有云数据库。
- `update_deploy.py`：核原版本、实际资源/HTTP 域名/邮件目标归属和秘密认证；持久备份完成后才应用平台迁移、发布自营 Worker、调用原生邮件迁移并发布聚合 Worker。再核实际 settings、迁移/完整性、旧业务行和分配器不倒退、业务对象身份/字节，最后使用既有管理员登录与 self-provider 探测。不会重注册、重置密码、重新授予管理员或修改既有邮件路由。
- `preview-release.mjs` / `preview-network.mjs`：仅预升级编译产物使用出网限制；聚合层只允许 HTTPS 访问指定测试自营 Worker，自营副本不允许 HTTP 出网，重定向不跟随，原始 socket/WebSocket 被阻断，Node 原生网络模块导入在构建时拒绝。预升级入口拒收原生 email 事件、不执行 scheduled。普通 deploy/update 的处理器保持原语义。它约束当前受信源码中的网络调用，不是运行任意恶意源码的安全沙箱。
- `preview_credentials.py` / `preview-vault.mjs` / `preview_data.py`：预升级 SQL 准备使用原程序的 vault、Hono JWT 和供应商配置解析器；重新签署自营邮箱 token，保留地址/代际/过期时间但不把源 JWT/site/admin 密钥部署给副本。旧 vault 读密钥为保留既有凭据和幂等摘要可读性而保留在副本私有 keyring，新写使用独立 active key；这不是脱敏副本。副本撤销源 session/API key、改接自营副本、禁用外部供应商并清除其存储的供应商级秘密；其他密码、邮件和业务行不变。
- `d1_restore.py`：双库恢复 SQL 先创建全部业务表及外键所需的约束索引，再按实际行依赖导入数据/分配器，最后创建视图与触发器。离线 SQLite 始终开启外键并逐条 autocommit，只将外键尚未满足的行留到后续有进展的轮次；真正的数据依赖环在云写前明确拒绝，不关闭外键、不依赖跨语句 deferral 或单事务 batch。保留 NUL/Unicode 文本、BLOB、精确 REAL 和自增高水位，生成后核对完整 typed witness。
- `preview_deploy.py` / `preview_copy.py`：预升级动作先核源版本/真实绑定和空目标，创建可独立恢复的持久备份，再发布封存的隔离副本、恢复两库两桶、重绑附件身份并重签自营凭据，最后执行候选迁移、保数据和既有管理员验收。SpringBok 继承的源公开配置仍进入配置摘要，但外部供应商、发信、IMAP/SMTP 只在副本运行配置中清空，不篡改平台请求或源配置。
  1.0.3 将凭据重签的 Node 入口明确绑定到 `prepare_release` 已固定源码并安装依赖的构建检出，不依赖执行器原始检出的 `node_modules`。秘密仍只走私有 stdin，子进程不继承业务环境或 `NODE_OPTIONS`。回归同时覆盖无依赖的干净执行器检出和构建入口的编排传递；不改变凭据算法或失败后不重放语义。
- `preview_source.py` / `preview_provenance.py`：源 settings/资源归属前后核对，使用独立的 `sourcefinal` export 阶段验证源两库和业务对象；成功结果的完整身份、checks、lifecycle 及来源清单以独立密钥认证，条件写入目标私有 OUTBOX，并独立读回。清理必须认证该记录及平台批准的完整结果摘要，不能凭资源名称授权删除。
- `preview_repair.py` / `preview_repair_state.py`：1.0.4 的 `complete-preview-credentials` 仅修复 1.0.2 的准确凭据错误及 1.0.0 隔离来源。须由兼容平台显式继承原 preview context，唯一认证备份、原目标版本/绑定、双库无业务 schema、目标双桶与归档逐对象元数据/字节完全相符才继续。只读复用已恢复对象并重绑原生版本，不重新 PUT/DELETE 业务对象、不创建资源、不重放父任务。SQL/凭据离线准备且源精确比对通过后才发布隔离候选并导入空库，完成迁移/保数据/管理员验收及源最终精确比对；成功 provenance 同时绑定原实例和新 repair 回执。任何写后不确定仍为 unknown。
  1.0.5 还接受 1.0.4 的准确 `EASYEMAIL_SOURCE_DATABASE_CHANGED`，要求平台认证继承原 1.0.2 候选与实例的 `previewBaseline`；不把失败修复版本当成已发布目标。目标仍恢复同一份原认证备份，源保护改为本次 target 写前取得完整双库/对象 witness、完成后 exact 比对，不排除限流/会话/任何业务表，不重采样替换原备份。provenance 的实例始终是原副本，而不是上一 repair task；当前候选仍需真实独立恢复验收。
  1.0.6 额外只接受 1.0.5 的准确 `EASYEMAIL_SNAPSHOT_IMPORT_FAILED`：两个已发布标记须匹配父 1.0.5，platform 仍无业务 schema，email 原生导出的 schema/typed rows/分配器须精确匹配原认证快照；写前重复核对。仅导入尚未完成的 platform，绝不重放已完成的 email 导入。目标漂移或其他部分状态均拒绝，原 1.0.2 baseline 只用于保持来源/实例身份。
- `preview_cleanup.py` / `cleanup_references.py` / `cleanup_resources.py` / `cleanup_buckets.py`：仅清理成功 preview 的准确八项资源；先核目标状态、外部 Worker/Pages/邮件/域名引用、D1/R2 创建身份及私有桶清单，条件写入持久一次性消费记录，再停两个入口、删两个 Worker、复查共享引用，最后删除两库两桶。所有删除均独立读回不存在；不提供普通正式实例删除入口。
- `cleanup_repair.py`：1.0.7 新增独立 `complete-preview-cleanup`，仅接受认证写前失败的准确共享核验错误；继承原清理 SHA/version/context，不把修复候选当已部署目标。重新核原 provenance、完整状态、引用和未消费 authority 后调用同一清理路径，不发布 Worker、不修改云端秘密。已消费、目标漂移或 unknown/部分删除不能重放。需要兼容 SpringBok 控制面及固定 executor，源码验证不代表已上线。
  1.0.8 候选仅补 Worker DELETE 成功后的有界列表观察：最多五次 GET，额外等待总计 15 秒；不重复 DELETE，不重试失败或畸形响应，耗尽仍为 unknown。该等待不是对部分清理的恢复授权，不能用于重放已经消费的旧任务。
- `cleanup_resume.py` / `cleanup_evidence.py` / `cleanup_journal.py` / `cleanup_resume_state.py`：1.0.9 显式部分清理候选。管理 GET 复用原签名验证，不恢复 Worker 入口；以认证父执行的历史校验、消费记录及现存精确身份建立 witness。待删 platform D1 内的签名唯一 task/parent claim 独立读回后，才处理尚在的获批资源，日志数据库最后删除。INSERT 丢响应优先查精确父行；CREATE-only/日志缺失或损坏停止，不能重采样 authority。桶仅允许原 metadata 子集，后继 Worker 创建身份和设置摘要不得变化。只读终态必须证明原八项全部 absent 且父回执其他七项均完成。仍依赖清理期间无人外部重建及供应商时间语义，未声称消除名称 DELETE 的 TOCTOU。候选未部署，详见接入进度。

| SBA 动作 | 当前应用行为 |
| --- | --- |
| verify | 已实现无部署凭据的公开版本验真；需先有本适配器发布的版本证明 |
| deploy（隔离） | 1.0.0 的真实 SpringBok 部署、独立 verify 和基础 Web/API 业务验收已通过；后续候选不因此取得 deploy 成功证明 |
| deploy（正式 custom domain） | 已接通应用源码；要求空闲域名、新空数据资源，以及可选的明确中性邮件目标；尚未通过真实 SpringBok 正式部署验收 |
| update | 1.0.6 真实保数据升级 succeeded（11 项），另行 HTTP 11 项与独立 verify 5 项通过；原资源及业务身份保持 |
| preview | 1.0.2 首次云任务及后续失败回执保留；1.0.6 独立 repair 已完成原副本的真实快照恢复、源未变和 HTTP 业务验收。不代表修正后从零开始的普通 preview 一次成功 |
| destroy-preview | 首次 Pages 写前失败历史保留；1.0.7 独立云恢复已消费授权、停止两入口并删除 platform Worker，但即时列表读回未确认而返回 unknown。email Worker、两库两桶仍保留；不重放或宣称全部删除 |
| repair / complete-empty-bootstrap | 1.0.1 独立云 repair 与 verify 已通过；不支持已有业务数据或正式实例 |
| repair / complete-preview-credentials | 1.0.6 固定 `587b28c` 已完成原部分副本的独立云修复；认证 artifact 的 14 项检查和另行真实 HTTP 的 13 项业务检查通过，父 UNKNOWN 保留。清理仍待真实云验 |

平台可能在调用应用前准备资源，因此不能把拒绝尚未实现的动作理解成整个平台一定没有写入。两类 deploy 均不是 dry-run。完整生命周期实现并验收前，不应将此中间版本登记为可用发布。

隔离 origin 必须是一对同账号、同前缀的 workers.dev 地址，名字只接受既有
`easyemail-migration-` 或平台生成的 `test-<12hex>-` 前缀；全部六个资源匹配同一前缀。
邮箱后缀必须 `.test`，邮件路由、原生发信、外部供应商、IMAP/SMTP 与 cron 均关闭。
正式 custom domain 不由这一隔离模式默默开启或接管。正式模式读回封存配置中精确的 cron、发信接收者白名单、HTTP 域名和禁用的 workers.dev/preview。写后异常为 `unknown`；若仍有声明的收信目标未绑定，即使仅公开验真失败也为 `unknown`，不能将不完整部署记作 `deployed-unverified`。

## 业务秘密输入

全部来自平台保险库的同名环境变量，不从公开配置读取；每项仍受平台 512 UTF-8 字节、单行限制。

- `EE_MASTER_KEY`：64 位小写 hex。按账号和两库 UUID 派生独立用途的凭据；更新时必须保留，否则既有加密邮箱凭据不能解密。普通更新不提供隐式轮换。
- `EE_REGISTRATION_TOKEN`：32–256 字符的邀请口令。
- `EE_ADMIN_PASSWORD`：15–128 字符，沿用真实平台注册密码规则；它不是自营邮箱 Worker 的管理员接口密钥。
- `EE_PROVIDER_SECRETS`：与公开配置中非匿名外部供应商 ID 精确匹配的 JSON 对象；隔离部署必须为 `{}`。保留的 `self` 凭据由适配器派生，不能覆盖。

当前未声明 Google OAuth client secrets，配置请求相关 OAuth endpoint 时明确拒绝，不部署为半配置状态。秘密文件和完整构建目录不得作为公共 CI artifact 上传；公开结果仅含固定身份、安全错误码和检查项。

## 数据备份的准确边界

备份使用原生 D1 export，不将账号 token 转发到短期下载 URL。单库 SQL 上限 64 MiB、业务对象总量上限 128 MiB、完整加密归档上限 256 MiB；实际可传输容量还受部署账号的 HTTP 请求限制约束，超出时明确失败，不拆包后冒充完整成功。只排除 OUTBOX 的适配器保留命名空间，INBOX 同名对象仍作为业务数据保存。现有业务附件清理器只列举 `outbox/v1/`，不清除此归档前缀；归档保留与删除以后应由明确的应用生命周期操作承担，不擅自新增云资源。

导出与下载前后核业务清单，并重新导出两库作精确 typed-multiset 比对；观察到并发变化就拒绝快照。这里**没有业务写冻结或跨 D1/R2 原子事务**，不能将这些检查描述为全局原子快照。恢复只允许空对象目标，逐个条件创建并独立读回，再生成附件引用重绑定 SQL。真实 Cloudflare export/认证归档传输/原部分副本的独立恢复已在 1.0.6 repair 链通过；普通 preview 的一次成功和真实清理仍待云验，本地 Miniflare 回归不代替上述证据。

独立 preview repair 是不同的受控路径：原凭据/源时间点错误要求目标双空业务库；准确 1.0.5 导入错误只接受 email 完整匹配认证快照、platform 空态。双桶必须恰好已有该唯一认证归档的全部业务对象且无私有记录；只读复用，不放宽普通 preview 的空对象目标要求。写前使用 `sourcecheck`、完成后使用 `sourcefinal` 导出分别证明源精确未变，不能冻结业务或隐式选择新快照；源已变、归档歧义或任何目标漂移均拒绝。

update 已接线，但不使用恢复导入覆盖运行实例。备份失败不继续迁移；写入后任何迁移、读回、数据保全或私有验收的不确定结果均为 unknown，不自动重放或回滚覆盖新数据。只有数据保全和私有验收都通过、仅最终公开验真失败时，才返回带 backup-created/data-preserved 的 deployed-unverified。归档私有元数据保留来源 task/SHA/version，便于从持久备份定位恢复输入；不依赖随 runner 消失的本地配置文件。

保数据比对仅排除自营 settings 中已独立核对的 db_version 元数据行，不排除其他设置、密码、邮箱或邮件。AUTOINCREMENT 的实时分配器必须被导出完整保留，升级后可前进但不得倒退；不能仅以幸存行的最大 ID 推测分配器。当前升级预检要求既有 bindings/运行配置符合候选的同配置契约，不隐式接受绑定或配置结构的跨版本变更。

本地运行测试覆盖两真实 R2 桶的加密持久化、独立恢复证明、原生目标 D1 导入准备好的测试 SQL，以及实际附件读取。该测试的 D1 export 输入为明确的本地 SQL 夹具，不冒充真实 Cloudflare export；另有原生 export HTTP 状态/bookmark/下载鉴权合同测试与当前两库 schema 的 SQLite 重建测试。Miniflare 对显式 Standard 存储等级仍读回空字段，测试仅补这个已知字段，尚未验证云端存储等级保留或 InfrequentAccess 行为。

## 本地检查

在仓库根设置源码树外的产物目录，并按仓库约定安装两个 Worker 与固定 Neuro UI 的依赖后：

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:EASYEMAIL_TEST_ROOT = 'C:/Users/Public/nas_home/AI/GameEditor/linshi/easyemail-sba-tests'
New-Item -ItemType Directory -Force -Path $env:EASYEMAIL_TEST_ROOT | Out-Null
python -m unittest discover -s .sba/tests -p 'test_*.py' -v
node --test --test-concurrency=1 .sba/tests/release-stamp.test.mjs .sba/tests/release-runtime.test.mjs .sba/tests/archive-crypto.test.mjs .sba/tests/object-control.test.mjs .sba/tests/preview-network.test.mjs .sba/tests/preview-runtime.test.mjs .sba/tests/preview-vault.test.mjs .sba/tests/preview-copy.test.mjs .sba/tests/preview-lifecycle.test.mjs
node --test scripts/tests/effective-code-lines.test.mjs
node scripts/effective-code-lines.mjs --mode ratchet
git diff --check
```

`release.py --request <request.json> --output <全新绝对目录>` 仅能针对干净、已固定 SHA 的 checkout
准备候选，不接受在源工作树内生成输出。调试时不要绕过干净源码校验，把 dirty 构建说成可部署的固定版本。
新增独立 CI 只跑本地合同和打包运行测试，不配置 Cloudflare 凭据，不进行云写。

preview 编排的本地原生演练使用实际打包源/目标双 Worker、空目标 D1 和有业务内容的双 R2，覆盖加密持久备份、恢复、附件读取、既有管理员、自营凭据和源双库未变。随后通过真实 provenance/控制入口执行 cleanup，一次删除目标两桶的原生对象，核目标为空、源 SQL 和源对象身份未变。云 metadata/publish/import/资源 DELETE 使用明确替身，同源码/同 schema 演练不代表不同 SHA 的云发布或真实云资源删除；入口的干净 checkout/不同 SHA/版本边界另由合同检查负责。

destroy-preview 只允许成功且未消费的 preview 来源记录。消费记录为目标私有 OUTBOX 的 `_easyemail-sba/cleanup/<previewTaskId>.json`；跨新任务/新 runner 仍拒绝已尝试清理，写后失败为 unknown，不自动重放、追加清空或恢复入口。每桶单次最多 1000 对象、keys JSON 最多 256 KiB；分页未结束、公开/锁/通知、来源漂移或未知历史 Pages Functions 绑定都拒绝。独立 S3/DNS/路由写入者仍须事先停止；跨请求检查不是 Cloudflare 事务，也不阻止账号外部并发变更。

账号邮件引用扫描要求独立的 `Email Routing Account Rules Read`，Zone 级 `Email Routing Rules Read/Write` 不替代它。权限不足或列表不完整时拒绝清理，不将 403/404 视作空列表。普通正式实例及旧手动实例的实际删除仍必须先列准确清单和数据影响，再获用户明确批准。

下一步和清理批准边界见 [应用接入进度](../docs/cloudflare-springbok.md)。
