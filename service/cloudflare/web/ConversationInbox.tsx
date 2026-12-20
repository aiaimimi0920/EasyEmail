import { Button, Notice } from "@neuro/ui";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorMessage, type Mailbox } from "./api";
import type { NormalAccount } from "./normal-accounts";
import type { AgentService } from "./agent-services-api";
import type { AgentSendSource } from "./agent-hub-model";
import { conversationKey, conversationMemberQuery, type Conversation } from "./conversations-api";
import { useConversationPage } from "./useConversationPage";
import { MailArtwork } from "./MailArtwork";
import { parseSender } from "./sender-display";
import type { InboxScopeFilter } from "./InboxTopTools";
import { ConversationThreadReader } from "./ConversationThreadReader";

function compactTime(ts: number | null, todayKey: string): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  if (d.toDateString() === todayKey) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const ConversationListRow = memo(function ConversationListRow({
  item,
  active,
  todayKey,
  onSelect,
  onCopyOtp,
}: {
  item: Conversation;
  active: boolean;
  todayKey: string;
  onSelect: (item: Conversation) => void;
  onCopyOtp: (code: string) => void;
}) {
  const subject = item.latest.subject || "（无主题）";
  const who = parseSender(item.latest.sender).name;
  const mailboxLabel = item.latest.mailboxAddress || item.latest.mailboxDisplayName || "";
  const otp = item.latest.otpCode;
  return (
    <li className="conv-list-li" data-unread={item.unreadCount > 0 ? "true" : "false"}>
      <Button
        type="button"
        variant="quiet"
        className="conv-row-btn"
        aria-pressed={active}
        aria-label={subject}
        onClick={() => onSelect(item)}
        wrap
      >
        <span className="conv-row-line">
          <span className="conv-row-who">
            {item.unreadCount > 0 && <span className="conv-unread-dot" aria-hidden="true" />}
            <span className="conv-who-text">{who}</span>
            {item.messageCount > 1 && <span className="conv-thread-cnt">{item.messageCount}</span>}
          </span>
          <time className="conv-row-time">{compactTime(item.latest.receivedAt ?? item.latest.observedAt, todayKey)}</time>
        </span>
        <span className="conv-row-line">
          <bdi className="conv-row-subj" title={subject}>{subject}</bdi>
          {otp && (
            <span
              className="conv-otp-pill"
              role="button"
              tabIndex={-1}
              title="点击复制验证码"
              onClick={e => { e.stopPropagation(); onCopyOtp(otp); }}
            >
              {otp}
            </span>
          )}
        </span>
        <span className="conv-row-line">
          <span className="conv-row-snip">{item.latest.snippet || subject}</span>
          {mailboxLabel && <span className="conv-row-src" title={mailboxLabel}>{mailboxLabel}</span>}
        </span>
      </Button>
    </li>
  );
});

export function ConversationInbox({
  visible,
  userId,
  filter,
  searchQuery,
  revision,
  mailboxes,
  accounts,
  agents,
  sendSources,
  onCountChange,
  onRefresh,
  onAccountsChanged,
  onForwardToTask,
  onOpenTaskCode,
  onSentReply,
  onNotice,
  onError,
}: {
  visible: boolean;
  userId?: string;
  filter: InboxScopeFilter;
  searchQuery: string;
  revision: number;
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  agents: readonly AgentService[];
  sendSources: readonly AgentSendSource[];
  onCountChange: (count: number) => void;
  onRefresh: () => void;
  onAccountsChanged?: () => void;
  onForwardToTask: (prefill: { title: string; prompt: string; agentId?: string }) => void;
  onOpenTaskCode: (code: string) => void;
  onSentReply: () => void;
  onNotice: (msg: string) => void;
  onError?: (msg: string) => void;
}) {
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchQuery.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const activeAgent = useMemo(
    () => (filter.kind === "agent" ? agents.find(a => a.id === filter.agentId) ?? null : null),
    [filter, agents],
  );

  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set("folder", "all");
    if (filter.kind === "mailbox") {
      params.set("sources", "temporary");
      params.set("mailboxId", filter.mailboxId);
    } else if (filter.kind === "account") {
      params.set("sources", "normal");
      params.set("accountId", filter.accountId);
    } else {
      params.set("sources", "all");
    }
    if (debouncedQuery) params.set("q", debouncedQuery);
    else if (activeAgent) params.set("q", activeAgent.emailAddress);
    return params.toString();
  }, [filter, debouncedQuery, activeAgent]);

  const list = useConversationPage<Conversation>(`/conversations?${query}`, revision);

  const items = useMemo(() => {
    const raw = list.page?.items ?? [];
    if (!activeAgent || !debouncedQuery) return raw;
    const needle = activeAgent.emailAddress.toLowerCase();
    return raw.filter(item =>
      item.latest.sender.toLowerCase().includes(needle)
      || item.latest.recipient.toLowerCase().includes(needle),
    );
  }, [list.page, activeAgent, debouncedQuery]);

  useEffect(() => {
    if (!list.pending && !list.error) onCountChange(items.length);
  }, [items.length, list.pending, list.error, onCountChange]);

  useEffect(() => {
    if (list.pending || list.error || !list.page) return;
    setSelected(previous => {
      if (!previous) return null;
      return items.find(item => conversationKey(item) === conversationKey(previous)) ?? null;
    });
  }, [items, list.page, list.pending, list.error]);

  useEffect(() => {
    if (!visible || !items.length) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const idx = selected ? items.findIndex(x => conversationKey(x) === conversationKey(selected)) : -1;
      const nextIdx = event.key === "ArrowDown"
        ? (idx < 0 ? 0 : Math.min(items.length - 1, idx + 1))
        : (idx <= 0 ? 0 : idx - 1);
      if (nextIdx !== idx && items[nextIdx]) {
        event.preventDefault();
        setSelected(items[nextIdx]!);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, items, selected]);

  const copyOtp = useCallback((code: string) => {
    void navigator.clipboard.writeText(code)
      .then(() => onNotice(`已复制验证码 ${code}`))
      .catch(() => {});
  }, [onNotice]);

  const todayKey = new Date().toDateString();
  const selectedKey = selected ? conversationKey(selected) : null;

  async function syncSelectedMailbox() {
    if (filter.kind !== "mailbox") { onRefresh(); return; }
    const box = mailboxes.find(b => b.id === filter.mailboxId);
    if (!box) { onRefresh(); return; }
    try {
      const res = await api<{ sync?: { inserted?: number } }>(`/mailboxes/${box.id}/sync`, "POST", {});
      onNotice(res.sync?.inserted ? `${box.address} 新增 ${res.sync.inserted} 封邮件` : `${box.address} 已是最新`);
      onRefresh();
    } catch (failure) {
      (onError ?? onNotice)(errorMessage(failure));
    }
  }

  return (
    <section
      className="conv-inbox-grid"
      data-open={selected ? "true" : "false"}
      aria-label="聚合邮件"
    >
      <h1 className="n-sr-only" aria-label="聚合收件箱工作区">收件箱</h1>

      <section className="conv-list-col" data-testid="message-list-pane" aria-label="会话列表">
        {list.error && (
          <div className="conv-list-alert">
            <Notice role="alert" tone="danger">{list.error}</Notice>
          </div>
        )}

        <ul className="conv-list">
          {items.map(item => {
            const key = conversationKey(item);
            return (
              <ConversationListRow
                key={key}
                item={item}
                active={selectedKey === key}
                todayKey={todayKey}
                onSelect={setSelected}
                onCopyOtp={copyOtp}
              />
            );
          })}
        </ul>

        {!list.pending && items.length === 0 && (
          <div className="conv-list-empty">
            <span>暂无会话</span>
            {filter.kind === "mailbox" && (
              <Button type="button" variant="quiet" compact onClick={() => void syncSelectedMailbox()}>同步当前邮箱</Button>
            )}
          </div>
        )}

        {list.page?.nextCursor && (
          <div className="conv-load-more">
            <Button type="button" variant="quiet" compact disabled={list.pending} onClick={() => void list.loadMore()}>
              加载更多会话
            </Button>
          </div>
        )}
      </section>

      <section className="conv-read-col" data-testid="message-reading-pane" aria-label="会话阅读区">
        {selected ? (
          <ConversationThreadReader
            key={`${conversationKey(selected)}:${query}`}
            conversation={selected}
            memberQuery={conversationMemberQuery(selected, query)}
            revision={revision}
            userId={userId}
            accounts={accounts}
            sendSources={sendSources}
            onClose={() => setSelected(null)}
            onRefresh={onRefresh}
            onAccountsChanged={onAccountsChanged}
            onForwardToTask={onForwardToTask}
            onOpenTaskCode={onOpenTaskCode}
            onSentReply={onSentReply}
            onNotice={onNotice}
          />
        ) : (
          <div className="conv-read-empty">
            <MailArtwork />
            <h2>选择一个会话</h2>
          </div>
        )}
      </section>
    </section>
  );
}
