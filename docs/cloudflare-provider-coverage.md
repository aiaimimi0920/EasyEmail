# 临时邮箱供应商

[配置类型](../service/cloudflare/src/providers/contracts.ts)和[连接分派](../service/cloudflare/src/providers/registry.ts)共同决定可用实现。这里列的是适配器，不是已启用的生产服务清单。普通邮箱的 IMAP / SMTP 不走这里。

| `type` | 实现和限制 |
| --- | --- |
| [`cloudflare`](../service/cloudflare/src/providers/cloudflare.ts) | 自营服务。支持访问恢复、自定义地址能力查询、附件与条件远端删除；仅配置 `sendTransport` 时提供发送实现。 |
| [`temporam`](../service/cloudflare/src/providers/temporam.ts) | 按配置读取供应商秘密并连接。 |
| [`duckmail`](../service/cloudflare/src/providers/duckmail.ts) | `anonymous` 不传 API Key；其他模式取对应秘密。 |
| [`guerrillamail`](../service/cloudflare/src/providers/guerrillamail.ts) | 连接时不读取平台供应商秘密，后续仍须按适配器管理邮箱会话。 |
| [`moemail`](../service/cloudflare/src/providers/moemail.ts)、[`gptmail`](../service/cloudflare/src/providers/gptmail.ts)、[`im215`](../service/cloudflare/src/providers/im215.ts) | 列入 `ADMIN_ONLY_PROVIDER_TYPES`；不能把管理员接口凭据下发给普通用户。 |

## 为什么看不到某个域名？

先查[供应商状态](../service/cloudflare/src/providers/settings.ts)和[秘密映射](../service/cloudflare/src/providers/secrets.ts)。连接前会核对配置修订号，并将上级取消信号与 15 秒超时合并。`availableDomains` 校验远端返回值、按配置筛选并去重。配置 `domains: []` 表示不额外缩小远端列表，不会凭空创建域名。远端包含非法域名时会拒绝响应。

尚未接入的 M2U、ETempMail 和 Mail2925 的历史调研见[候选供应商记录](cloudflare-remaining-providers.md)。

## 增加适配器

同步更新类型、[输入校验](../service/cloudflare/src/providers/config.ts)、秘密策略和注册表。`domains()`、`read()` 是必需方法；创建、找回、发送、附件和远端删除是独立能力。不要用空实现冒充支持。覆盖无权限、错误响应、分页、取消和重复请求，并把测试加入[分组](cloudflare-test-gate.md)。若需要从 SpringBok 配置，还要检查[部署配置](../.sba/configuration.py)是否接受该类型。
