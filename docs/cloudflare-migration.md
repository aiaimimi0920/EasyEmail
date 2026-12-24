# Cloudflare 数据迁移与兼容检查

平台 Web 已在主干维护。此处讨论数据库和版本兼容，不再按早期开发分支的里程碑判断功能是否存在。当前功能从[代码索引](cloudflare-feature-scope.md)查起；分阶段协议笔记只用于理解历史数据。

## 先分清数据来源

| 来源 | 变更入口 | 不能替代的检查 |
| --- | --- | --- |
| 平台 D1 | [顺序迁移](../service/cloudflare/migrations/) | 从空库建表和从旧库带数据升级是两种测试。 |
| 自营邮件 D1 | [上游数据库脚本](../upstreams/cloudflare_temp_email/db/) | 核对邮件 Worker 版本和数据库初始化结果，不能把平台 SQL 应用到此库。 |
| 私有邮件对象 | [对象快照](../.sba/object_snapshot.py)和[引用关联](../.sba/snapshot_links.py) | 既要检查对象完整性，也要检查数据库引用。 |
| 存量用户转 NAccount | [归属迁移](naccount-owner-migration.md) | 在用户首次登录前验证外部身份与旧用户的绑定，不能靠同名地址自动合并。 |

## 开发时验证

1. 在隔离目录用本地 D1 演练全新安装。已经部署的迁移不要就地改写，新增顺序迁移。不要提交本地数据库或导出数据。
2. 用升级前的代表性夹具写入账号、邮件、附件引用和待处理操作。迁移后复读，验证旧凭据能解密、用户边界不变、旧请求不会重复发送，必要时覆盖并发同步和游标重置。
3. 按[测试分组](cloudflare-test-gate.md)执行受影响的迁移、运行和兼容检查。改动部署输入或保全规则时补 [SBA 合同](../.sba/README.md)。
4. 生产升级走 [SpringBok update](cloudflare-springbok.md)。记录原任务与备份引用；写入后验收失败不等于可以安全回滚。恢复前先厘清新写入的数据与目标实例，不能将旧快照直接覆盖原库。

## 旧版本排查

保留了涉及旧数据和远端副作用的协议笔记，按问题查阅：

- 普通邮箱：[STARTTLS](cloudflare-normal-starttls-slice.md)、[SASL](cloudflare-normal-sasl-slice.md)、[附件](cloudflare-normal-attachments-slice.md)、[容量](cloudflare-normal-capacity-slice.md)、[保留策略](cloudflare-normal-retention-slice.md)。
- 远端状态：[收件箱标记](cloudflare-normal-remote-flags-slice.md)、[文件夹标记](cloudflare-normal-folder-flags-slice.md)、[移动删除协议](cloudflare-normal-mutation-protocol-slice.md)、[操作记录](cloudflare-normal-mutation-operations-slice.md)。
- 发件：[附件对象](cloudflare-outbox-slice.md)、[队列](cloudflare-queue-slice.md)、[普通邮箱发送](cloudflare-normal-send-slice.md)、[普通邮箱队列](cloudflare-normal-queue-slice.md)。
- 临时邮箱：[远端分配](cloudflare-remote-allocation-slice.md)、[访问恢复](cloudflare-mailbox-access-recovery-slice.md)、[邮件删除](cloudflare-remote-delete-slice.md)、[邮箱删除](cloudflare-mailbox-delete-slice.md)、[数据保留](cloudflare-retention-slice.md)。
- Agent：[Google 授权](cloudflare-agent-google-oauth-slice.md)、[容量](cloudflare-agent-capacity-slice.md)、[自动收件](cloudflare-agent-auto-inbox-slice.md)。

需要核对阶段计划时，用 `git log -- docs/cloudflare-migration.md` 查当时的提交，配合同一提交的代码和测试阅读。旧文中的“待实现”“已验收”不说明当前环境的状态。
