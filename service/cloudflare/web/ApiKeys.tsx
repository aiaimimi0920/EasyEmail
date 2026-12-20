import { Button, CopyButton, Input, Notice, Select } from "@neuro/ui";
import { useId, useState, type FormEvent } from "react";
import { api, errorMessage, type ApiKey, type Page } from "./api";

const PERMISSION_SCOPES: Record<string, string[]> = {
  metadata: ["mailboxes:read"],
  content: ["mailboxes:read", "messages:read"],
  manage: ["mailboxes:read", "mailboxes:write", "messages:read"],
  recover: ["mailboxes:read", "mailboxes:write"],
  drafts: ["mailboxes:read", "drafts:read", "drafts:write"],
  "normal-read": ["mail-accounts:read"],
  normal: ["mail-accounts:read", "mail-accounts:write", "mail-accounts:sync"],
  "normal-send": ["mail-accounts:read", "mail-accounts:send", "messages:read"],
  "normal-drafts": ["mail-accounts:read", "drafts:read", "drafts:write"],
  "normal-draft-send": ["mail-accounts:read", "mail-accounts:send", "messages:read", "drafts:read", "drafts:write"],
  "normal-outbox": ["mail-accounts:read", "mail-accounts:send", "messages:read", "drafts:read", "drafts:write", "attachments:read", "attachments:write"],
  "normal-schedule": ["mail-accounts:read", "mail-accounts:send", "mail-accounts:schedule", "messages:read", "drafts:read", "drafts:write", "attachments:read", "attachments:write"],
  "unified-read": ["mailboxes:read", "messages:read", "mail-accounts:read"],
  "unified-download": ["mailboxes:read", "messages:read", "mail-accounts:read", "attachments:read"],
  "normal-inbox": ["mail-accounts:read", "mail-accounts:sync", "messages:read", "attachments:read"],
  "normal-organize": ["mail-accounts:read", "messages:read", "messages:write"],
  "normal-remote-flags": ["mail-accounts:read", "messages:read", "mail-accounts:remote-flags"],
  "normal-remote-move": ["mail-accounts:read", "messages:read", "mail-accounts:remote-move"],
  "normal-remote-delete": ["mail-accounts:read", "messages:read", "mail-accounts:remote-delete"],
  "normal-trash": ["mail-accounts:read", "messages:read", "messages:write", "messages:delete"],
  "normal-taxonomy": ["mail-accounts:read", "messages:read", "messages:write", "labels:read", "folders:read"],
  "subscriptions-read": ["messages:read", "subscriptions:read"],
  subscriptions: ["messages:read", "subscriptions:read", "subscriptions:write"],
  "unified-subscriptions-read": ["messages:read", "subscriptions:read", "mail-accounts:read"],
  "unified-subscriptions": ["messages:read", "subscriptions:read", "subscriptions:write", "mail-accounts:read"],
  "contacts-read": ["contacts:read"],
  contacts: ["contacts:read", "contacts:write"],
  "agent-services-read": ["agent-services:read"],
  "agent-services": ["agent-services:read", "agent-services:write"],
  "agent-accounts-read": ["agent-accounts:read"],
  "agent-accounts": ["agent-accounts:read", "agent-accounts:write", "agent-accounts:sync"],
  "agent-tasks-read": ["agent-tasks:read"],
  "agent-threads": ["agent-tasks:read", "agent-threads:write"],
  "agent-followups": ["agent-tasks:read", "agent-threads:send", "agent-inbox:read"],
  "agent-inbound": ["agent-inbox:read", "agent-inbox:review", "agent-tasks:read", "agent-services:read", "agent-threads:write"],
  "agent-inbox-read": ["agent-inbox:read", "attachments:read"],
  "agent-inbox": ["agent-inbox:read", "agent-accounts:sync", "attachments:read"],
  "agent-auto-inbox": ["agent-accounts:read", "agent-inbox:automate"],
  "agent-inbox-review": ["agent-inbox:read", "agent-inbox:review", "agent-tasks:read"],
  "agent-tasks": ["agent-tasks:read", "agent-tasks:send", "agent-services:read", "agent-accounts:read"],
  send: ["mailboxes:read", "messages:read", "messages:send"],
  schedule: ["mailboxes:read", "messages:read", "messages:send", "messages:schedule", "drafts:read", "drafts:write", "attachments:read", "attachments:write"],
  outbox: ["mailboxes:read", "messages:read", "messages:send", "drafts:read", "drafts:write", "attachments:read", "attachments:write"],
  attachments: ["mailboxes:read", "messages:read", "attachments:read"],
  cleanup: ["mailboxes:read", "messages:read", "messages:delete"],
  "remote-delete": ["mailboxes:read", "messages:read", "messages:remote-delete"],
  "mailbox-remote-delete": ["mailboxes:read", "mailboxes:remote-delete"],
  release: ["mailboxes:read", "mailboxes:delete"],
  folders: ["mailboxes:read", "messages:read", "messages:write", "folders:read", "folders:write"],
  labels: ["mailboxes:read", "messages:read", "messages:write", "labels:read", "labels:write"],
  organize: ["mailboxes:read", "mailboxes:write", "messages:read", "messages:write"],
};

function keyStatus(key: ApiKey, now: number): { label: string; tone?: "ok" | "warn"; inactive: boolean } {
  if (key.revokedAt) return { label: "已撤销", inactive: true };
  if (key.expiresAt * 1000 <= now) return { label: "已过期", tone: "warn", inactive: true };
  return { label: "有效", tone: "ok", inactive: false };
}

export function ApiKeys({ initial, onChange }: { initial: Page<ApiKey>; onChange?: (next: Page<ApiKey>) => void }) {
  const uid = useId();
  const [page, setPage] = useState(initial);
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [permission, setPermission] = useState("metadata");
  const updatePage = (next: Page<ApiKey>) => { setPage(next); onChange?.(next); };

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("name");
    setPending(true);
    setSecret("");
    setError("");
    try {
      const scopes = PERMISSION_SCOPES[permission] ?? ["mailboxes:read"];
      const key = await api<{ token: string }>("/api-keys", "POST", { name, scopes });
      setSecret(key.token);
      form.reset();
      updatePage(await api<Page<ApiKey>>("/api-keys"));
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  async function revoke(id: string) {
    setPending(true);
    setError("");
    try {
      await api(`/api-keys/${id}`, "DELETE");
      updatePage(await api<Page<ApiKey>>("/api-keys"));
      setSecret("");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  async function loadMore() {
    setPending(true);
    try {
      const next = await api<Page<ApiKey>>(`/api-keys?cursor=${page.nextCursor}`);
      updatePage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor });
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  const now = Date.now();
  const activeCount = page.items.filter(k => !k.revokedAt && k.expiresAt * 1000 > now).length;

  return (
    <section className="gw-section key-settings" aria-label="API Key">
      <div className="gw-panel-head">
        <div className="gw-panel-title">
          <h2>API Key</h2>
          <span className="gw-ledger-summary">
            共 <strong>{page.items.length}</strong> 个 · <span className="gw-key-active">{activeCount} 个有效</span>
          </span>
        </div>
      </div>

      <form className="gw-card gw-key-create" onSubmit={create}>
        <div className="gw-key-create-field gw-key-create-name">
          <label htmlFor={`${uid}-name`}>名称</label>
          <Input id={`${uid}-name`} name="name" compact maxLength={80} placeholder="密钥名称" required disabled={pending} />
        </div>
        <div className="gw-key-create-field gw-key-create-scope">
          <label htmlFor={`${uid}-perm`}>权限</label>
          <Select id={`${uid}-perm`} compact value={permission} onChange={(event) => setPermission(event.target.value)} disabled={pending}>
            <option value="metadata">仅邮箱元数据</option><option value="content">邮箱与邮件只读</option>
            <option value="manage">创建、恢复、同步与阅读</option>
            <option value="recover">邮箱访问恢复与元数据（不含邮件阅读或发信）</option>
            <option value="normal-read">仅查看普通邮箱配置</option><option value="normal">普通邮箱配置与连接测试（不含发信）</option>
            <option value="normal-send">普通邮箱直接发信与发送记录（不含配置）</option>
            <option value="normal-drafts">普通邮箱云端草稿（不含发信）</option>
            <option value="normal-draft-send">普通邮箱云端草稿与发信（不含配置）</option>
            <option value="normal-outbox">普通邮箱草稿、附件上传与发信（不含配置）</option>
            <option value="normal-schedule">普通邮箱排队、定时、草稿及附件（不含配置）</option>
            <option value="unified-read">临时与普通邮箱聚合只读</option><option value="unified-download">临时与普通邮箱只读及下载</option>
            <option value="normal-inbox">普通邮箱同步、阅读及下载（不含配置与发信）</option>
            <option value="normal-organize">普通邮件平台已读、星标与归档</option><option value="normal-trash">普通邮件平台整理及回收站</option>
            <option value="normal-remote-flags">普通邮件服务器已读与星标（含外部写入）</option>
            <option value="normal-remote-move">普通邮件服务器移动（不含删除、同步或配置）</option>
            <option value="normal-remote-delete">普通邮件服务器永久删除（不含移动、同步或配置）</option>
            <option value="normal-taxonomy">普通邮件标签与文件夹（不含管理或删除）</option>
            <option value="organize">创建、同步、阅读与整理</option>
            <option value="labels">阅读、批量整理与管理标签（不含删除）</option>
            <option value="folders">阅读、移动邮件与管理文件夹（不含删除邮件）</option>
            <option value="send">阅读与发送邮件（含外部写入）</option>
            <option value="schedule">后台排队、定时发送与取消（含外部写入）</option>
            <option value="drafts">查看邮箱与管理云端草稿（不含发送）</option>
            <option value="contacts-read">仅查看联系人</option><option value="contacts">查看与管理联系人（不含发信）</option>
            <option value="agent-services-read">仅查看 Agent 服务</option><option value="agent-services">管理 Agent 服务目录（不含发信）</option>
            <option value="agent-accounts-read">仅查看 Agent 邮箱与 SMTP 配置</option><option value="agent-accounts">Agent 邮箱、SMTP 配置与 IMAP 测试（不含发信）</option>
            <option value="agent-tasks-read">仅查看 Agent 任务</option><option value="agent-tasks">Agent 任务排队发信与取消</option>
            <option value="agent-threads">Agent 任务线程状态管理（不含发信、同步或来信处理）</option>
            <option value="agent-followups">Agent 同线程跟进与取消（不含配置、同步或线程状态管理）</option>
            <option value="agent-inbound">Agent 入站线程创建与人工管理（不含发信或同步）</option>
            <option value="agent-inbox-read">仅查看 Agent 收件与附件</option><option value="agent-inbox">Agent 显式收件同步与读取（不含发信）</option>
            <option value="agent-auto-inbox">Agent 持续自动收件配置（不含发信或读取邮件）</option>
            <option value="agent-inbox-review">Agent 来信人工处理与任务归类（不含发信或同步）</option>
            <option value="subscriptions-read">查看订阅邮件</option><option value="subscriptions">查看与隐藏订阅（不含远端退订）</option>
            <option value="unified-subscriptions-read">临时与普通订阅只读</option><option value="unified-subscriptions">临时与普通订阅隐藏偏好（不含远端退订）</option>
            <option value="attachments">阅读邮件与下载附件</option>
            <option value="outbox">云端草稿、附件上传与发送（含外部写入）</option>
            <option value="cleanup">阅读与清理平台邮件缓存</option>
            <option value="remote-delete">阅读与条件删除上游邮件</option>
            <option value="mailbox-remote-delete">查看与条件删除上游邮箱</option>
            <option value="release">查看邮箱与释放平台访问</option>
          </Select>
        </div>
        <Button compact disabled={pending} variant="primary" type="submit">
          {permission === "metadata" ? "创建只读 Key" : "创建 Key"}
        </Button>
      </form>

      {secret && (
        <div className="gw-card gw-secret-card secret">
          <div className="gw-secret-meta">
            <span className="gw-pill" data-tone="ok"><span className="gw-pill-dot" aria-hidden="true" />仅本次显示，请保存</span>
            <code data-testid="new-key" className="gw-secret-code">{secret}</code>
          </div>
          <div className="gw-panel-actions">
            <CopyButton
              compact
              variant="secondary"
              label="复制 API Key"
              copiedLabel="已复制"
              onCopy={() => navigator.clipboard.writeText(secret)}
            >
              复制
            </CopyButton>
            <Button compact onClick={() => setSecret("")} variant="quiet">隐藏</Button>
          </div>
        </div>
      )}

      {error && <Notice role="alert" tone="danger">{error}</Notice>}

      <div className="gw-card gw-key-ledger">
        <div className="gw-card-head">
          <h3>密钥与权限</h3>
        </div>
        {page.items.length === 0 ? (
          <p className="gw-empty-row">暂无 API Key</p>
        ) : (
          <div className="gw-key-table-wrap">
            <table className="gw-key-table">
              <thead>
                <tr>
                  <th className="gw-key-col-name">名称</th>
                  <th className="gw-key-col-prefix">前缀</th>
                  <th className="gw-key-col-scopes">权限</th>
                  <th className="gw-key-col-status">状态</th>
                  <th className="gw-key-col-action">操作</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((key) => {
                  const status = keyStatus(key, now);
                  return (
                    <tr key={key.id} data-inactive={status.inactive ? "true" : undefined}>
                      <td className="gw-key-col-name"><strong>{key.name}</strong></td>
                      <td className="gw-key-col-prefix"><code className="gw-code-badge">{key.prefix}…</code></td>
                      <td className="gw-key-col-scopes"><span className="gw-key-scopes">{key.scopes.join(" · ")}</span></td>
                      <td className="gw-key-col-status">
                        <span className="gw-pill" data-tone={status.tone}>
                          <span className="gw-pill-dot" aria-hidden="true" />{status.label}
                        </span>
                      </td>
                      <td className="gw-key-col-action">
                        {!key.revokedAt && (
                          <Button compact disabled={pending} onClick={() => void revoke(key.id)} variant="danger">
                            撤销
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {page.nextCursor && (
          <div className="gw-card-footer">
            <Button compact disabled={pending} onClick={() => void loadMore()} variant="secondary">加载更多 Key</Button>
          </div>
        )}
      </div>
    </section>
  );
}
