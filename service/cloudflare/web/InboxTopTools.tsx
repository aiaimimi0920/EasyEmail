import { Button, IconButton, Input } from "@neuro/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Mailbox } from "./api";
import type { NormalAccount } from "./normal-accounts";
import type { AgentService } from "./agent-services-api";
import { mailboxExpired } from "./mailbox-expiry";

export type InboxScopeFilter =
  | { kind: "all" }
  | { kind: "mailbox"; mailboxId: string }
  | { kind: "account"; accountId: string }
  | { kind: "agent"; agentId: string };

export function isShortTermMailbox(box: Mailbox): boolean {
  return box.expiresAt !== null || box.expired || box.expiredAt !== null;
}

export function InboxTopTools({
  filter,
  onFilterChange,
  query,
  onQueryChange,
  mailboxes,
  accounts,
  agents,
  totalCount,
  onOpenCreate,
  onOpenBindMail,
  onOpenBindAgent,
  onRefresh,
  syncing = false,
  onCopied,
}: {
  filter: InboxScopeFilter;
  onFilterChange: (next: InboxScopeFilter) => void;
  query: string;
  onQueryChange: (value: string) => void;
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  agents: readonly AgentService[];
  totalCount: number;
  onOpenCreate: () => void;
  onOpenBindMail: () => void;
  onOpenBindAgent: () => void;
  onRefresh: () => void;
  syncing?: boolean;
  onCopied?: (address: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  const activeMailboxes = useMemo(
    () => mailboxes.filter(b => b.releasedAt === null && !b.disabled && !mailboxExpired(b)),
    [mailboxes],
  );
  const activeAccounts = useMemo(
    () => accounts.filter(a => !a.deleted),
    [accounts],
  );
  const activeAgents = useMemo(
    () => agents.filter(a => a.status === "active" && a.trustLevel !== "blocked"),
    [agents],
  );

  const longMailboxes = useMemo(() => activeMailboxes.filter(b => !isShortTermMailbox(b)), [activeMailboxes]);
  const shortMailboxes = useMemo(() => activeMailboxes.filter(b => isShortTermMailbox(b)), [activeMailboxes]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (popRef.current && !popRef.current.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const currentTrigger = useMemo(() => {
    if (filter.kind === "all") return { dot: null as null | "is-long" | "is-short" | "is-agent", label: "全部邮箱" };
    if (filter.kind === "mailbox") {
      const box = activeMailboxes.find(b => b.id === filter.mailboxId);
      if (!box) return { dot: null, label: "全部邮箱" };
      return { dot: isShortTermMailbox(box) ? "is-short" as const : "is-long" as const, label: box.address };
    }
    if (filter.kind === "account") {
      const acc = activeAccounts.find(a => a.id === filter.accountId);
      if (!acc) return { dot: null, label: "全部邮箱" };
      const ready = acc.enabled && acc.credentialConfigured;
      return { dot: ready ? "is-long" as const : "is-short" as const, label: acc.emailAddress };
    }
    const ag = activeAgents.find(a => a.id === filter.agentId);
    if (!ag) return { dot: null, label: "全部邮箱" };
    return { dot: "is-agent" as const, label: ag.displayName };
  }, [filter, activeMailboxes, activeAccounts, activeAgents]);

  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      onCopied?.(address);
    } catch { /* Clipboard permission denied */ }
  }

  return (
    <>
      <div ref={popRef} className="topbar-pop-anchor">
        <Button
          type="button"
          variant="quiet"
          compact
          className="topbar-switcher-btn"
          aria-label="切换邮箱或 Agent"
          aria-expanded={open}
          aria-haspopup="listbox"
          data-open={open ? "true" : "false"}
          title={currentTrigger.label}
          onClick={() => setOpen(prev => !prev)}
        >
          {currentTrigger.dot && <span className={`nm-dot ${currentTrigger.dot}`} aria-hidden="true" />}
          <span className="topbar-switcher-label">{currentTrigger.label}</span>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </Button>

        {open && (
          <div className="topbar-popover" role="listbox" aria-label="邮箱与 Agent 筛选">
            <Button
              type="button"
              variant="quiet"
              compact
              className="topbar-pop-item"
              aria-pressed={filter.kind === "all"}
              onClick={() => { onFilterChange({ kind: "all" }); setOpen(false); }}
            >
              <span className="topbar-pop-left">
                <span className="topbar-pop-addr">全部邮箱</span>
              </span>
              {totalCount > 0 && <span className="topbar-pop-cnt">{totalCount}</span>}
            </Button>

            {(longMailboxes.length > 0 || activeAccounts.length > 0) && (
              <>
                <div className="topbar-pop-sep" />
                <div className="topbar-pop-cat">长期邮箱</div>
                {longMailboxes.map(box => (
                  <div key={box.id} className="topbar-pop-row">
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      className="topbar-pop-item"
                      aria-pressed={filter.kind === "mailbox" && filter.mailboxId === box.id}
                      onClick={() => { onFilterChange({ kind: "mailbox", mailboxId: box.id }); setOpen(false); }}
                    >
                      <span className="topbar-pop-left">
                        <span className="nm-dot is-long" aria-hidden="true" />
                        <span className="topbar-pop-addr" title={box.address}>{box.address}</span>
                      </span>
                    </Button>
                    <IconButton
                      type="button"
                      variant="quiet"
                      compact
                      className="topbar-pop-copy"
                      label={`复制 ${box.address}`}
                      onClick={() => void copyAddress(box.address)}
                    >
                      <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                        <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                    </IconButton>
                  </div>
                ))}
                {activeAccounts.map(acc => {
                  const ready = acc.enabled && acc.credentialConfigured;
                  return (
                    <div key={acc.id} className="topbar-pop-row">
                      <Button
                        type="button"
                        variant="quiet"
                        compact
                        className="topbar-pop-item"
                        aria-pressed={filter.kind === "account" && filter.accountId === acc.id}
                        onClick={() => { onFilterChange({ kind: "account", accountId: acc.id }); setOpen(false); }}
                      >
                        <span className="topbar-pop-left">
                          <span className={`nm-dot ${ready ? "is-long" : "is-short"}`} aria-hidden="true" />
                          <span className="topbar-pop-addr" title={acc.emailAddress}>{acc.emailAddress}</span>
                        </span>
                        {!ready && <span className="topbar-pop-cnt">待授权</span>}
                      </Button>
                      <IconButton
                        type="button"
                        variant="quiet"
                        compact
                        className="topbar-pop-copy"
                        label={`复制 ${acc.emailAddress}`}
                        onClick={() => void copyAddress(acc.emailAddress)}
                      >
                        <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                          <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      </IconButton>
                    </div>
                  );
                })}
              </>
            )}

            {shortMailboxes.length > 0 && (
              <>
                <div className="topbar-pop-sep" />
                <div className="topbar-pop-cat">短期邮箱</div>
                {shortMailboxes.map(box => (
                  <div key={box.id} className="topbar-pop-row">
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      className="topbar-pop-item"
                      aria-pressed={filter.kind === "mailbox" && filter.mailboxId === box.id}
                      onClick={() => { onFilterChange({ kind: "mailbox", mailboxId: box.id }); setOpen(false); }}
                    >
                      <span className="topbar-pop-left">
                        <span className="nm-dot is-short" aria-hidden="true" />
                        <span className="topbar-pop-addr" title={box.address}>{box.address}</span>
                      </span>
                    </Button>
                    <IconButton
                      type="button"
                      variant="quiet"
                      compact
                      className="topbar-pop-copy"
                      label={`复制 ${box.address}`}
                      onClick={() => void copyAddress(box.address)}
                    >
                      <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                        <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                    </IconButton>
                  </div>
                ))}
              </>
            )}

            {activeAgents.length > 0 && (
              <>
                <div className="topbar-pop-sep" />
                <div className="topbar-pop-cat">Agent</div>
                {activeAgents.map(ag => (
                  <Button
                    key={ag.id}
                    type="button"
                    variant="quiet"
                    compact
                    className="topbar-pop-item"
                    aria-pressed={filter.kind === "agent" && filter.agentId === ag.id}
                    onClick={() => { onFilterChange({ kind: "agent", agentId: ag.id }); setOpen(false); }}
                  >
                    <span className="topbar-pop-left">
                      <span className="nm-dot is-agent" aria-hidden="true" />
                      <span className="topbar-pop-addr" title={ag.emailAddress}>{ag.displayName}</span>
                    </span>
                  </Button>
                ))}
              </>
            )}
            <div className="topbar-pop-sep" />
            <div className="topbar-pop-actions" role="group" aria-label="添加邮箱或 Agent">
              <Button
                type="button"
                variant="secondary"
                compact
                className="topbar-pop-action-btn"
                aria-label="创建邮箱"
                onClick={() => { setOpen(false); onOpenCreate(); }}
              >
                + 创建邮箱
              </Button>
              <Button
                type="button"
                variant="secondary"
                compact
                className="topbar-pop-action-btn"
                aria-label="绑定外部邮箱"
                onClick={() => { setOpen(false); onOpenBindMail(); }}
              >
                + 外部邮箱
              </Button>
              <Button
                type="button"
                variant="secondary"
                compact
                className="topbar-pop-action-btn"
                aria-label="绑定外部 Agent"
                onClick={() => { setOpen(false); onOpenBindAgent(); }}
              >
                + Agent
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="topbar-search-wrap">
        <svg className="topbar-search-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <Input
          type="search"
          aria-label="搜索会话"
          className="topbar-search-input"
          placeholder="搜索发件人、主题…"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
        />
      </div>

      <IconButton
        type="button"
        variant="quiet"
        compact
        className={`topbar-icon-btn${syncing ? " is-spinning" : ""}`}
        label="刷新会话"
        title={syncing ? "正在同步收信…" : "同步并刷新"}
        disabled={syncing}
        onClick={onRefresh}
      >
        <svg viewBox="0 0 24 24" width="13.5" height="13.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" />
        </svg>
      </IconButton>
    </>
  );
}
