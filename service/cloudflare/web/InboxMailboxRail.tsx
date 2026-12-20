import { Button, IconButton, NavigationItem } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import type { Mailbox } from "./api";
import type { AgentService } from "./agent-services-api";
import { presetForAgent, type AgentNavKey } from "./agent-hub-model";
import type { NormalAccount } from "./normal-accounts";
import { providerMeta } from "./CreateMailboxRail";

export type InboxNavView = "inbox" | "starred" | "drafts" | "sent" | "queue" | "archive" | "trash";

export interface InboxRailCounts {
  drafts?: number;
  sent?: number;
  queue?: number;
}

export interface AgentRailCounts {
  all: number;
  open: number;
  completed: number;
  byAgent: Record<string, number>;
}

export interface InboxProviderInfo {
  id: string;
  type?: string;
  capabilities?: { send?: boolean };
}

export interface InboxMailboxRailProps {
  inInboxView: boolean;
  inAgentView: boolean;
  activeView: InboxNavView | null;
  activeMailboxId: string;
  activeAccountId: string;
  activeAgentNav: AgentNavKey;
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  providers: readonly InboxProviderInfo[];
  agents: readonly AgentService[];
  counts?: InboxRailCounts;
  agentCounts?: AgentRailCounts;
  hasUnresolvedCreation?: boolean;
  syncingId: string | null;
  locked?: boolean;
  onSelectView(view: InboxNavView): void;
  onSelectMailbox(mailbox: Mailbox): void;
  onSelectAccount(account: NormalAccount): void;
  onSelectAgentNav(nav: AgentNavKey): void;
  onOpenCreate(): void;
  onOpenBindMail(): void;
  onOpenBindAgent(): void;
  onSyncMailbox(mailbox: Mailbox): void;
  onCloseDrawer(): void;
}

const FOLDERS: readonly { id: InboxNavView; label: string; ariaLabel?: string; d: string; countKey?: keyof InboxRailCounts }[] = [
  { id: "inbox", label: "全部收件箱", ariaLabel: "聚合收件箱", d: "M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" },
  { id: "starred", label: "已加星标", d: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" },
  { id: "drafts", label: "草稿箱", countKey: "drafts", d: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" },
  { id: "sent", label: "已发送", countKey: "sent", d: "M22 2 11 13M22 2l-7 20-4-9-9-4z" },
  { id: "queue", label: "发送队列", countKey: "queue", d: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 5v5l3 2" },
  { id: "archive", label: "已归档", d: "M3 4h18v4H3zM5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4" },
  { id: "trash", label: "回收站", d: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" },
];

const AGENT_VIEWS: readonly { id: "all" | "open" | "completed"; label: string; d: string }[] = [
  { id: "all", label: "全部任务", d: "M12 8V4H8M4 10h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM9 15h.01M15 15h.01" },
  { id: "open", label: "进行中", d: "M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 5v5l3 2" },
  { id: "completed", label: "已完成", d: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3" },
];

export function InboxMailboxRail({
  inInboxView,
  inAgentView,
  activeView,
  activeMailboxId,
  activeAccountId,
  activeAgentNav,
  mailboxes,
  accounts,
  providers,
  agents,
  counts,
  agentCounts,
  hasUnresolvedCreation = false,
  syncingId,
  locked = false,
  onSelectView,
  onSelectMailbox,
  onSelectAccount,
  onSelectAgentNav,
  onOpenCreate,
  onOpenBindMail,
  onOpenBindAgent,
  onSyncMailbox,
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
      // Ignore clipboard permission denial silently.
    }
  }

  function dotColor(providerId: string): string {
    const matched = providers.find(item => item.id === providerId);
    return providerMeta(matched?.type ?? providerId).color;
  }

  const visibleMailboxes = mailboxes.filter(box => box.releasedAt === null);
  const visibleAccounts = accounts.filter(acc => !acc.deleted);
  const totalSources = visibleMailboxes.length + visibleAccounts.length;

  return (
    <div className="inbox-rail-scroll">
      <section className="inbox-rail-group" aria-label="邮箱">
        <div className="rail-zone-head">
          <span>邮箱</span>
          <div className="rail-zone-actions">
            <IconButton
              type="button"
              variant="quiet"
              compact
              className="rail-zone-btn"
              data-unresolved={hasUnresolvedCreation ? "true" : undefined}
              label="创建邮箱"
              title="创建邮箱"
              onClick={() => { onCloseDrawer(); onOpenCreate(); }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                <path d="M19 3v3M17.5 4.5h3" />
              </svg>
            </IconButton>
            <IconButton
              type="button"
              variant="quiet"
              compact
              className="rail-zone-btn"
              label="绑定外部邮箱"
              title="绑定外部邮箱"
              onClick={() => { onCloseDrawer(); onOpenBindMail(); }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </IconButton>
          </div>
        </div>
        {FOLDERS.map(item => {
          const count = item.countKey ? counts?.[item.countKey] : undefined;
          const active = inInboxView && activeView === item.id && !activeMailboxId && !activeAccountId;
          return (
            <NavigationItem
              key={item.id}
              type="button"
              disabled={locked}
              active={active}
              className="inbox-rail-nav"
              aria-label={item.ariaLabel}
              aria-pressed={active}
              onClick={() => { onSelectView(item.id); onCloseDrawer(); }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.d} /></svg>
              <span className="inbox-rail-label">{item.label}</span>
              {typeof count === "number" && count > 0 && <span className="inbox-rail-badge">{count}</span>}
            </NavigationItem>
          );
        })}
      </section>

      {totalSources > 0 && (
        <section className="inbox-rail-group" aria-label="我的邮箱">
          <div className="inbox-rail-group-head">
            <span>我的邮箱</span>
            <span className="inbox-rail-total">{totalSources}</span>
          </div>
          <ul className="inbox-mbox-list">
            {visibleMailboxes.map(box => {
              const active = inInboxView && activeMailboxId === box.id;
              const syncing = syncingId === box.id;
              const copied = copiedId === box.id;
              const usable = box.status === "active" && !box.disabled && !box.paused && !box.expired;
              return (
                <li key={box.id} className="inbox-mbox-row" data-active={active ? "true" : undefined}>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={locked}
                    className="inbox-mbox-pick"
                    aria-current={active ? "page" : undefined}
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
                </li>
              );
            })}
            {visibleAccounts.map(acc => {
              const active = inInboxView && activeAccountId === acc.id;
              const copied = copiedId === acc.id;
              return (
                <li key={acc.id} className="inbox-mbox-row" data-active={active ? "true" : undefined}>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={locked}
                    className="inbox-mbox-pick"
                    aria-current={active ? "page" : undefined}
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
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="rail-zone-divider" aria-hidden="true" />

      <section className="inbox-rail-group" aria-label="Agent">
        <div className="rail-zone-head">
          <span>Agent</span>
          <div className="rail-zone-actions">
            <IconButton
              type="button"
              variant="quiet"
              compact
              className="rail-zone-btn"
              label="绑定外部 Agent"
              title="绑定外部 Agent"
              onClick={() => { onCloseDrawer(); onOpenBindAgent(); }}
            >
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </IconButton>
          </div>
        </div>
        {AGENT_VIEWS.map(item => {
          const count = agentCounts?.[item.id] ?? 0;
          const active = inAgentView && activeAgentNav === item.id;
          return (
            <NavigationItem
              key={item.id}
              type="button"
              disabled={locked}
              active={active}
              className="inbox-rail-nav"
              aria-pressed={active}
              onClick={() => { onSelectAgentNav(item.id); onCloseDrawer(); }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.d} /></svg>
              <span className="inbox-rail-label">{item.label}</span>
              {count > 0 && <span className="inbox-rail-badge">{count}</span>}
            </NavigationItem>
          );
        })}
      </section>

      {agents.length > 0 && (
        <section className="inbox-rail-group" aria-label="我的 Agent">
          <div className="inbox-rail-group-head">
            <span>我的 Agent</span>
            <span className="inbox-rail-total">{agents.length}</span>
          </div>
          <ul className="rail-agent-list">
            {agents.map(agent => {
              const navKey: AgentNavKey = `agent:${agent.id}`;
              const active = inAgentView && activeAgentNav === navKey;
              const preset = presetForAgent(agent.serviceKind, agent.emailAddress);
              const count = agentCounts?.byAgent[agent.id] ?? 0;
              return (
                <li key={agent.id}>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={locked}
                    className="rail-agent-pick"
                    aria-current={active ? "page" : undefined}
                    title={`${agent.displayName} <${agent.emailAddress}>`}
                    onClick={() => { onSelectAgentNav(navKey); onCloseDrawer(); }}
                  >
                    <span className="agent-mini-badge" style={{ background: preset.bg, color: preset.color }} aria-hidden="true">
                      {preset.badge}
                    </span>
                    <span className="rail-agent-meta">
                      <span className="rail-agent-name"><bdi>{agent.displayName}</bdi></span>
                      <span className="rail-agent-email"><bdi>{agent.emailAddress}</bdi></span>
                    </span>
                    {count > 0 && <span className="inbox-rail-badge">{count}</span>}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
