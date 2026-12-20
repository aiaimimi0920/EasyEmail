import { Button, CopyButton, Icon, Notice } from "@neuro/ui";
import { useRef, useState } from "react";
import { api, errorMessage, type ApiKey, type Page } from "./api";
import { ApiKeyCreateDialog } from "./ApiKeyCreateDialog";
import { summarizeKeyScopes } from "./api-key-scopes";

function keyStatus(key: ApiKey, now: number): { label: string; tone?: "ok" | "warn"; inactive: boolean } {
  if (key.revokedAt) return { label: "已撤销", inactive: true };
  if (key.expiresAt !== null && key.expiresAt * 1000 <= now) return { label: "已过期", tone: "warn", inactive: true };
  return { label: "有效", tone: "ok", inactive: false };
}

function formatExpiry(unixSeconds: number | null): string {
  if (unixSeconds === null) return "永不过期";
  const date = new Date(unixSeconds * 1000);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}/${month}/${day}`;
}

export function ApiKeys({ initial, onChange }: { initial: Page<ApiKey>; onChange?: (next: Page<ApiKey>) => void }) {
  const createBtnRef = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState(initial);
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const updatePage = (next: Page<ApiKey>) => { setPage(next); onChange?.(next); };
  const apiBaseUrl = typeof window !== "undefined" ? `${window.location.origin}/api/v1` : "/api/v1";

  async function revoke(id: string) {
    setPending(true);
    setError("");
    try {
      await api(`/api-keys/${id}`, "DELETE");
      updatePage(await api<Page<ApiKey>>("/api-keys"));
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

  return (
    <section className="gw-section key-settings" aria-label="API Key">
      <div className="gw-key-toolbar">
        <div className="gw-copy-capsule gw-api-base-capsule">
          <code title={apiBaseUrl}>{apiBaseUrl}</code>
          <CopyButton
            compact
            variant="quiet"
            className="gw-copy-icon-btn"
            label="复制 API 地址"
            copiedLabel="已复制"
            onCopy={() => navigator.clipboard.writeText(apiBaseUrl)}
          >
            {""}
          </CopyButton>
        </div>
        <Button
          ref={createBtnRef}
          compact
          type="button"
          variant="primary"
          disabled={pending}
          onClick={() => { setError(""); setCreateOpen(true); }}
        >
          <Icon name="plus" /><span>新建密钥</span>
        </Button>
      </div>

      {error && <Notice role="alert" tone="danger">{error}</Notice>}

      <div className="gw-card gw-key-ledger">
        {page.items.length === 0 ? (
          <p className="gw-empty-row">暂无 API Key</p>
        ) : (
          <div className="gw-key-table-wrap">
            <table className="gw-key-table">
              <thead>
                <tr>
                  <th className="gw-key-col-main">密钥</th>
                  <th className="gw-key-col-scopes">权限</th>
                  <th className="gw-key-col-expiry">到期</th>
                  <th className="gw-key-col-status">状态</th>
                  <th className="gw-key-col-action">操作</th>
                </tr>
              </thead>
              <tbody>
                {page.items.map((key) => {
                  const status = keyStatus(key, now);
                  const scopeSummary = summarizeKeyScopes(key.scopes);
                  return (
                    <tr key={key.id} data-inactive={status.inactive ? "true" : undefined}>
                      <td className="gw-key-col-main">
                        <div className="gw-key-cell-main">
                          <strong>{key.name}</strong>
                          <code className="gw-code-badge">{key.prefix}…</code>
                        </div>
                      </td>
                      <td className="gw-key-col-scopes">
                        {scopeSummary.kind === "badge" ? (
                          <span className="gw-inline-tag" data-tone={scopeSummary.tone} title={scopeSummary.title}>
                            {scopeSummary.label}
                          </span>
                        ) : (
                          <span
                            className={scopeSummary.kind === "raw" ? "gw-key-scopes" : "gw-key-scope-modules"}
                            title={scopeSummary.title}
                          >
                            {scopeSummary.label}
                          </span>
                        )}
                      </td>
                      <td className="gw-key-col-expiry">
                        <span className="gw-key-expiry">{formatExpiry(key.expiresAt)}</span>
                      </td>
                      <td className="gw-key-col-status">
                        <span className="gw-inline-tag" data-tone={status.tone}>{status.label}</span>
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

      <ApiKeyCreateDialog
        open={createOpen}
        apiBaseUrl={apiBaseUrl}
        returnFocusRef={createBtnRef}
        onClose={() => setCreateOpen(false)}
        onCreated={updatePage}
      />
    </section>
  );
}
