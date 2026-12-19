import { Badge, Button, Notice } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { api, dateText, errorMessage, type Compose, type Mailbox, type Page } from "./api";
import type { Creation } from "./creation-api";
import { CreationHistory } from "./CreationHistory";
import { mailboxExpired } from "./mailbox-expiry";
import { CreateProviderIcon, providerMeta, type AllocationProvider } from "./CreateMailboxRail";

function mailboxStatus(mailbox: Mailbox): { text: string; tone: "success" | "warning" | "neutral" } {
  if (mailbox.releasedAt !== null) return { text: "已释放", tone: "neutral" };
  if (mailboxExpired(mailbox)) return { text: "已到期", tone: "warning" };
  if (mailbox.disabled) return { text: "已停用", tone: "neutral" };
  if (mailbox.paused) return { text: "已暂停", tone: "warning" };
  if (mailbox.status === "active") return { text: "可用", tone: "success" };
  return { text: mailbox.status, tone: "neutral" };
}

export function CreateMailboxHistoryPane({
  providers,
  refresh,
  pending,
  lockedKey,
  onSelectCreation,
  onRecover,
  onFailure,
  onCountChange,
  onCompose,
  onClose,
}: {
  providers: readonly AllocationProvider[];
  refresh: number;
  pending: boolean;
  lockedKey?: string;
  onSelectCreation(row: Creation): Promise<void>;
  onRecover(row: Creation | null): void;
  onFailure(failed: boolean): void;
  onCountChange(count: number): void;
  onCompose: Compose;
  onClose(): void;
}) {
  const [page, setPage] = useState<Page<Mailbox>>({ items: [], nextCursor: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api<Page<Mailbox>>("/mailboxes")
      .then(result => {
        if (!active) return;
        setPage(result);
        onCountChange(result.items.length);
      })
      .catch(failure => {
        if (active) setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [refresh, onCountChange]);

  async function loadMore() {
    if (!page.nextCursor || loading) return;
    setLoading(true);
    setError("");
    try {
      const next = await api<Page<Mailbox>>(`/mailboxes?cursor=${page.nextCursor}`);
      setPage(old => {
        const items = [...old.items, ...next.items.filter(item => !old.items.some(row => row.id === item.id))];
        onCountChange(items.length);
        return { items, nextCursor: next.nextCursor };
      });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLoading(false);
    }
  }

  async function copyAddress(box: Mailbox) {
    try {
      await navigator.clipboard.writeText(box.address);
      setCopiedId(box.id);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setError("复制失败，请手动选中地址复制");
    }
  }

  return <div className="ext-bind-pane">
    <div className="ext-bind-scroll">
      <div className="ext-bind-provider-head">
        <span className="ext-bind-provider-icon" aria-hidden="true">
          <CreateProviderIcon type="history" size={16} />
        </span>
        <strong className="ext-bind-provider-name">已创建邮箱</strong>
        <Badge tone="neutral">{page.items.length} 个</Badge>
      </div>

      {error && <Notice role="alert" tone="danger">{error}</Notice>}

      {loading && page.items.length === 0 ? (
        <p className="create-history-empty">读取中…</p>
      ) : page.items.length === 0 ? (
        <p className="create-history-empty">暂无已创建邮箱</p>
      ) : (
        <ul className="create-owned-list" aria-label="已创建邮箱列表">
          {page.items.map(box => {
            const state = mailboxStatus(box);
            const matched = providers.find(item => item.id === box.providerId);
            const lifetime = box.expiresAt !== null
              ? `至 ${dateText(box.expiresAt)}`
              : matched
                ? providerMeta(matched.type).shortLifetime
                : "";
            const usable = box.status === "active" && !box.disabled && box.releasedAt === null && !mailboxExpired(box);
            return <li key={box.id}>
              <div className="create-owned-meta">
                <strong><bdi>{box.address}</bdi></strong>
                <small>{box.providerId} · {state.text}{lifetime ? ` · ${lifetime}` : ""}</small>
              </div>
              <div className="create-owned-actions">
                <Button type="button" variant="quiet" compact onClick={() => void copyAddress(box)}>
                  {copiedId === box.id ? "已复制" : "复制"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  compact
                  disabled={!usable}
                  onClick={() => { onClose(); onCompose(box.id); }}
                >
                  写信
                </Button>
              </div>
            </li>;
          })}
        </ul>
      )}

      {page.nextCursor && (
        <Button type="button" variant="quiet" compact disabled={loading} onClick={() => void loadMore()}>
          加载更多邮箱
        </Button>
      )}

      <div className="create-history-block">
        <CreationHistory
          visible
          refresh={refresh}
          pending={pending}
          lockedKey={lockedKey}
          onSelect={onSelectCreation}
          onRecover={onRecover}
          onFailure={onFailure}
        />
      </div>
    </div>

    <footer className="ext-bind-footer">
      <div className="ext-bind-footer-status" />
      <Button type="button" variant="quiet" compact disabled={pending} onClick={onClose}>
        关闭
      </Button>
    </footer>
  </div>;
}
