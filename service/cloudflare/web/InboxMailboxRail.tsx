import { Button, Icon, IconButton } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import type { Mailbox } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { providerMeta } from "./CreateMailboxRail";

export type InboxNavView = "inbox" | "starred" | "drafts" | "sent" | "queue" | "archive" | "trash";

export interface InboxRailCounts {
  drafts?: number;
  sent?: number;
  queue?: number;
}

export interface InboxProviderInfo {
  id: string;
  type?: string;
}

export interface InboxMailboxRailProps {
  open: boolean;
  activeView: InboxNavView | null;
  activeMailboxId: string;
  activeAccountId: string;
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  providers: readonly InboxProviderInfo[];
  counts?: InboxRailCounts;
  syncingId: string | null;
  locked: boolean;
  hasUnresolvedCreation: boolean;
  onSelectView(view: InboxNavView): void;
  onSelectMailbox(mailbox: Mailbox): void;
  onSelectAccount(account: NormalAccount): void;
  onSyncMailbox(mailbox: Mailbox): void;
  onOpenCreate(): void;
  onCloseDrawer(): void;
}

const FOLDERS: readonly { id: InboxNavView; label: string; d: string; countKey?: keyof InboxRailCounts }[] = [
  { id: "inbox", label: "全部收件箱", d: "M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" },
  { id: "starred", label: "已加星标", d: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" },
  { id: "drafts", label: "草稿箱", countKey: "drafts", d: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" },
  { id: "sent", label: "已发送", countKey: "sent", d: "M22 2 11 13M22 2l-7 20-4-9-9-4z" },
  { id: "queue", label: "发送队列", countKey: "queue", d: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 5v5l3 2" },
  { id: "archive", label: "已归档", d: "M3 4h18v4H3zM5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4" },
  { id: "trash", label: "回收站", d: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" },
];

export function InboxMailboxRail({
  open,
  activeView,
  activeMailboxId,
  activeAccountId,
  mailboxes,
  accounts,
  providers,
  counts,
  syncingId,
  locked,
  hasUnresolvedCreation,
  onSelectView,
  onSelectMailbox,
  onSelectAccount,
  onSyncMailbox,
  onOpenCreate,
  onCloseDrawer,
}: InboxMailboxRailProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  async function copyAddress(id: string, address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedId(id);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1300);
    } catch {
      // Ignore clipboard permission denial silently; user can copy from strip.
    }
  }

  function dotColor(providerId: string): string {
    const matched = providers.find(item => item.id === providerId);
    return providerMeta(matched?.type ?? providerId).color;
  }

  const visibleMailboxes = mailboxes.filter(box => box.releasedAt === null);
  const visibleAccounts = accounts.filter(acc => !acc.deleted);
  const totalSources = visibleMailboxes.length + visibleAccounts.length;

  return <>
    {open && <div className="inbox-drawer-backdrop" aria-hidden="true" onClick={onCloseDrawer} />}
    <aside className="inbox-rail" data-open={open ? "true" : "false"} aria-label="邮箱与视图导航">
      <div className="inbox-rail-top">
        <span className="inbox-rail-title">邮件</span>
        <Button
          type="button"
          variant="secondary"
          compact
          className="inbox-create-btn"
          aria-label="创建邮箱"
          disabled={locked}
          onClick={() => { onCloseDrawer(); onOpenCreate(); }}
        >
          <Icon name="plus" />创建邮箱
          {hasUnresolvedCreation && <span className="inbox-unread-dot" aria-hidden="true" />}
        </Button>
      </div>

      <div className="inbox-rail-scroll">
        <nav className="inbox-rail-group" aria-label="收件箱视图">
          {FOLDERS.map(item => {
            const count = item.countKey ? counts?.[item.countKey] : undefined;
            return (
              <Button
                key={item.id}
                type="button"
                variant="quiet"
                compact
                disabled={locked}
                className="inbox-rail-nav"
                aria-current={activeView === item.id && !activeMailboxId && !activeAccountId ? "true" : undefined}
                onClick={() => { onSelectView(item.id); onCloseDrawer(); }}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.d} /></svg>
                <span className="inbox-rail-label">{item.label}</span>
                {typeof count === "number" && count > 0 && <span className="inbox-rail-badge">{count}</span>}
              </Button>
            );
          })}
        </nav>

        {totalSources > 0 && (
          <section className="inbox-rail-group" aria-label="我的邮箱">
            <div className="inbox-rail-group-head">
              <span>我的邮箱</span>
              <span className="inbox-rail-total">{totalSources}</span>
            </div>
            <ul className="inbox-mbox-list">
              {visibleMailboxes.map(box => {
                const active = activeMailboxId === box.id;
                const syncing = syncingId === box.id;
                const copied = copiedId === box.id;
                const usable = box.status === "active" && !box.disabled && !box.paused && !box.expired;
                return <li key={box.id} className="inbox-mbox-row" data-active={active ? "true" : undefined}>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={locked}
                    className="inbox-mbox-pick"
                    aria-current={active ? "true" : undefined}
                    title={box.address}
                    onClick={() => { onSelectMailbox(box); onCloseDrawer(); }}
                  >
                    <span className="inbox-mbox-dot" style={{ background: dotColor(box.providerId) }} aria-hidden="true" />
                    <span className="inbox-mbox-addr"><bdi>{box.address}</bdi></span>
                  </Button>
                  <div className="inbox-mbox-acts">
                    <IconButton
                      type="button"
                      variant="quiet"
                      compact
                      className={`inbox-micro-btn${copied ? " is-ok" : ""}`}
                      label={`复制 ${box.address}`}
                      title={copied ? "已复制" : "复制邮箱地址"}
                      onClick={() => void copyAddress(box.id, box.address)}
                    >
                      {copied
                        ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                        : <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>}
                    </IconButton>
                    {usable && (
                      <IconButton
                        type="button"
                        variant="quiet"
                        compact
                        disabled={locked || syncing}
                        className={`inbox-micro-btn${syncing ? " is-spinning" : ""}`}
                        label={`收信 ${box.address}`}
                        title="拉取新邮件"
                        onClick={() => onSyncMailbox(box)}
                      >
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" /></svg>
                      </IconButton>
                    )}
                  </div>
                </li>;
              })}
              {visibleAccounts.map(acc => {
                const active = activeAccountId === acc.id;
                const copied = copiedId === acc.id;
                return <li key={acc.id} className="inbox-mbox-row" data-active={active ? "true" : undefined}>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={locked}
                    className="inbox-mbox-pick"
                    aria-current={active ? "true" : undefined}
                    title={acc.emailAddress}
                    onClick={() => { onSelectAccount(acc); onCloseDrawer(); }}
                  >
                    <span className="inbox-mbox-dot" style={{ background: "var(--n-success)" }} aria-hidden="true" />
                    <span className="inbox-mbox-addr"><bdi>{acc.emailAddress}</bdi></span>
                  </Button>
                  <div className="inbox-mbox-acts">
                    <IconButton
                      type="button"
                      variant="quiet"
                      compact
                      className={`inbox-micro-btn${copied ? " is-ok" : ""}`}
                      label={`复制 ${acc.emailAddress}`}
                      title={copied ? "已复制" : "复制邮箱地址"}
                      onClick={() => void copyAddress(acc.id, acc.emailAddress)}
                    >
                      {copied
                        ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                        : <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>}
                    </IconButton>
                  </div>
                </li>;
              })}
            </ul>
          </section>
        )}
      </div>
    </aside>
  </>;
}
