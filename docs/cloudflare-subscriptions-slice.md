# W6：缓存订阅邮件与平台隐藏偏好

## 产品边界

Web 新增独立订阅入口，按当前用户、同一邮箱的已缓存邮件聚合，支持搜索、分页、完整位置范围计数、成员分页、逐封详情/操作及回复。
有效 `List-ID` 优先分组，没有有效 List-ID 时按可解析的发件地址降级。不同用户、不同邮箱即使 List-ID 相同也不合并。
这些头由发件人提供，不是发送身份、订阅关系或邮件真实性的证明。

隐藏/恢复只是平台列表偏好，不停止收件、不删除邮件、不调用上游、不代表远端已退订。
邮件提供的退订地址最多展示八个，HTTP(S)/单地址 mailto 规则在服务端和网页复核；拒绝危险协议、凭据 URL、控制字符及 mailto 的抄送/附加收件人参数。
用户必须显式确认后才在隔离新窗口或邮件客户端打开地址；也可显式复制。没有自动抓取、代理任意 URL、one-click POST 或“退订成功”回执。
`List-Unsubscribe-Post` 只参与识别，不作为地址或可执行命令。不要向未知地址提交凭据。

## 读写合同

```text
GET   /api/v1/subscriptions
GET   /api/v1/subscriptions/{mailboxId}/{subscriptionKey}/messages
PATCH /api/v1/subscriptions/{mailboxId}/{subscriptionKey}
GET   /api/v1/subscription-operations/{requestKey}
```

所有路由要求 `messages:read` 和新的 `subscriptions:read`；PATCH 和操作回执还要求 `subscriptions:write`。
写权限不包括同步、发信、删除或远端退订。旧 API Key 不自动扩权。Cookie 写请求仍要求同源，Key 可以按其权限调用接口。

列表和成员使用 inbox 筛选合同，默认 `folder=all`（不包含回收站），增加 `visibility=active|hidden|all`，默认 `active`。
可见性在两类读取中都生效；隐藏组须用 hidden/all 读取。指定标签/自定义文件夹还需相应 read scope。
位置、标签、文件夹、回收站和永久清除形成硬范围；搜索/已读等是组内任一封匹配时展示完整位置组的软条件。
计数在分页前计算，不是当前页邮件数；最新邮件按时间/ID 降序，成员按时间/ID 升序。
游标绑定用户、过滤器、可见性和目标组，不能跨用户/组/视图复用。它是实时 keyset 分页，不承诺跨同步或状态变化的数据库快照。

PATCH 请求严格为：

```json
{"expectedVersion":0,"hidden":true}
```

必须提供 UUID `idempotency-key`。首次版本 0，成功写入后从 1 递增；版本不一致返回 `409 subscription_changed`。
偏好与持久化回执同一 D1 batch 完成。同 Key 同内容回放原回执，不覆盖后续版本；同 Key 不同内容返回 `409 idempotency_conflict`。
响应 `operation.id` 是内部操作标识，`operation.requestKey` 才是 GET 对账路径参数。
对账 GET 不会重写偏好。Web 对不确定响应保持原 Key/原 body、锁定其他偏好写入，在工作台导航后仍能原请求核对。
跨页面刷新/浏览器重启不承诺恢复内存里的未决操作，应由调用方保存原 Key；网页不把邮件、凭据或操作写入 localStorage/sessionStorage。

## 证据来源与旧缓存

完整自营 Worker 的 parsed API 新增有限 allowlist `subscription_headers` v1，只包含 List-ID、List-Unsubscribe、List-Unsubscribe-Post、Precedence、List-Post、List-Help 和 Feedback-ID。
折行展开，各字段最多 8192 字符；超限/控制字符丢弃并标记 limited。不转发任意原始邮件头。
每封输出方法最多八个，每组同样最多八个且去重；超出时显示 limited，不把截断结果当完整能力。

聚合端仅采信显式同步得到的新合同；旧供应商或旧缓存没有字段时保持未知，不扫描正文猜造，不由 GET 自动同步。
首次显式证据对每封缓存邮件冻结，包括“非订阅”负证据；重复同步更改头不会重新分组或替换地址。
只有头元数据改变不改变原正文 fingerprint、不创建第二封缓存邮件。真实内容版本变化仍沿用原有缓存身份规则。

## 存储、清理与回退

新增 `0019_subscriptions.sql`：`message_subscriptions` 派生侧表、`subscription_preferences` 偏好和 `subscription_operations` 回执。
不增加 messages 列、不重写已有内容、flags、scopes、fingerprint、线程索引或旧幂等 hash。
订阅索引与原同步内容/线程索引共用一次 batch，继承用户/邮箱/lease/停用/暂停/释放/到期围栏。
手动 purge 和 retention 在原内容清除事务中删除订阅侧表中的名称、发件地址、List-ID 和退订 URL；失败整批回滚，不复活去重墓碑。
偏好/回执保留邮箱 ID、订阅 hash、布尔状态、版本和最小幂等证明，不保留退订地址或组名称；并非所有个人数据的完全擦除。

未来升级须先应用全部 **19 条**迁移，并排空旧 sync/purge/retention writer，再启用新运行时。
回退保留新表、偏好、回执和消息墓碑；旧 writer 不知道清理侧表，回退期间应暂停上述写入，不能恢复旧清理后声称隐私擦除完整。
当前只在独立迁移目录和合成数据上开发，没有生产导入、域名切换、NAS 更新或旧程序退役。

## 验证与非目标

专项测试覆盖跨邮箱/用户隔离、完整计数和分页、筛选和 scope、危险 URL、旧表精确保留、首次证据冻结、并发 CAS/幂等、事务故障回滚、lease 丢失、purge/retention 和重启。
Chrome 测试覆盖成员分页、逐封只读/回复、隐藏/恢复、丢响应原 Key 核对、冲突、外链取消/确认、浏览器二次 URL 校验、显式复制、列表分页、账号切换和 390px 页面。
双完整 Worker 使用真实合成 MIME 验证折行头、两个不同 sender 的 List-ID 分组、隐藏/隔离及重启；不是公网收信或真实退订验收。
实际命令和结果以 linshi 下本轮独立验证收据为准，不拿 W5 结果覆盖新源码。

不包含邮件内容授权的自动行为、远端订阅状态查询、自动退订、普通 IMAP 账号、Agent、附件发送、CC/BCC、可靠投递队列或真实公网投递。

## 订阅阅读工作区（2026-12-11）

本节补充当前网页行为；上文“非目标”保留 W6 当时范围，普通订阅见
[普通邮箱订阅](cloudflare-normal-subscriptions-slice.md)，非 INBOX 来源见
[多文件夹投影](cloudflare-normal-folder-projection-slice.md)。

- 成员列表复用现有 `MessageWorkspace`：宽屏并列阅读且列表内部滚动，窄屏返回列表恢复原按钮焦点，Enter 打开后焦点进入阅读区。
- 刷新仅返回第一页时，不把尚未翻到的订阅或邮件当作已移除；成功读取完整结果后，才关闭已不在结果中的选择，也不自动打开其他邮件。
- 订阅索引首屏/刷新错误仍隐藏旧成员与退订方法；索引翻页失败不卸载已打开的成员阅读区。成员读取失败保留已加载列表与已选邮件并显示错误，支持显式重试，不增加自动重试。
- 关闭成员、离开页面、切换查询或刷新时取消过期的首屏和分页请求，保留 generation 检查及分页防重；不取消已提交的偏好写操作，不改原键核对。
- 没有新增依赖、样式皮肤、接口、迁移或持久缓存；不自动同步、标已读、发信或退订。

新增 `service/cloudflare/tests/subscriptions-workspace-web.test.mjs`，
由现有 `web` 测试组运行；使用真实 Chrome、本机 Worker 和合成邮件验证分栏、
390px 键盘返回、两级分页刷新、失效选择清理及请求取消。
普通订阅、服务器目录分派与原键恢复继续使用既有专项测试。
本地浏览器回归不代表真实供应商、生产身份或公网投递验收；本阶段不部署。

本地结果：新增 4 项先复现失败、修复后全部通过；相关 12 项 Chrome 用例中，
首次 11 项通过，1 项因旧测试将去重开关计入邮件选择框而失败，限定选择框名称后
单项补测通过。测试清单校验 5 项、有效行检查器 19 项、Web/Worker TypeScript、
夹具内生产 Web/Worker 构建及 `git diff --check` 均通过。
最终 `--mode ratchet` 扫描 2420 个文件，三个超限档位均为 0，无剩余超限基线债务；
本轮未运行 strict 或全量测试组。压缩前端 JS 较红灯基线增加 575 字节，没有 CPU/内存量化结论。
日志与合成截图位于 `C:/Users/Public/nas_home/AI/GameEditor/linshi/ee-subscriptions-20261211/`；
保留 `red.log`、`green.log` 和 `folder-recheck.log`，不将补测描述为一次全量全绿。

### 偶发读取失败恢复

- 首屏失败只显示错误，不显示“已加载 0”或空态；成功读取空结果才显示空态。
- 成员重试使用失败的首屏请求或原分页游标；同订阅刷新失败保留最后成功加载的邮件与选择，成功首屏替换、成功翻页追加。请求内存锁防止连点重复；切换订阅、目录 epoch、查询或离开页面仍取消过期读取，不合并不同来源。
- 读取失败后焦点回到重试按钮；成功后回到首条结果或首条新增结果，空结果回到列表容器。用户已转移焦点时不抢回；窄屏阅读/返回继续复用 `MessageWorkspace`。
- 故障入口只存在于 `tests/subscriptions-recovery-worker.ts`，连接回环地址的本地测试服务，按首屏/分页注入 503、空结果和延迟；真实查询仍使用隔离 Worker 与合成邮件，不进入生产构建。

`subscriptions-recovery-web.test.mjs` 补充 6 项 Chrome 用例：成员首屏失败及重复失败重试、翻页失败/原游标重试、刷新失败保留与空结果恢复、索引首屏失败、索引翻页失败、同名订阅跨服务器目录快速切换。用例断言无外联、无浏览器业务写入、无持久化邮件数据，以及重试不重复、不串目录和焦点恢复。

本地验证：新增 6 项与既有相关 12 项最终均通过；首轮恢复/工作区合跑为 9/10，通过修正测试的取消断言（路径加 `epochId`，避免把新目录请求当作旧请求）后，剩余 1 项定向补测通过，另 8 项相关浏览器回归通过。早期造数限流及默认来源筛选问题只调整夹具，没有放宽产品限制。Web/Worker TypeScript、测试清单校验 5 项、有效行检查器 19 项、夹具内生产 Web/Worker 构建与 `git diff --check` 均通过。

`--mode ratchet` 扫描 2424 个文件，三个超限档位均为 0，无剩余超限基线债务；未运行 strict 或全量测试组。故障复现、补测及截图位于 `C:/Users/Public/nas_home/AI/GameEditor/linshi/ee-subscription-recovery-20261211/`（`red/`、`green/green.log`、`final/folders.log`、`final/related.log`）。本阶段未操作真实邮箱，未提交、推送或部署。
