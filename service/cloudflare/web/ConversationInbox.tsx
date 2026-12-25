import { Button, Notice } from "@neuro/ui";
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { Mailbox } from "./api";
import type { NormalAccount } from "./normal-accounts";
import type { AgentService } from "./agent-services-api";
import type { AgentSendSource } from "./agent-hub-model";
import { conversationKey, conversationMemberQuery, type Conversation } from "./conversations-api";
import { useConversationPage } from "./useConversationPage";
import { MailArtwork } from "./MailArtwork";
import { SenderMark } from "./SenderMark";
import { parseSender } from "./sender-display";
import type { InboxScopeFilter } from "./InboxTopTools";
import type { ConversationThreadProps } from "./ConversationThreadReader";
import { useConversationThread } from "./useConversationThread";

const ConversationThreadReader = lazy(() => import("./ConversationThreadReader")
  .then(module => ({ default: module.ConversationThreadReader }))
  .catch(() => ({ default: ({ onClose }: ConversationThreadProps) => (
    <Notice role="alert" tone="danger">
      阅读器加载失败，请刷新页面。
      <Button type="button" variant="quiet" compact onClick={onClose}>返回会话列表</Button>
    </Notice>
  ) })));

function ConversationReaderPane({ memberQuery, revision, onResolvedLatestId, ...props }:
  Omit<ConversationThreadProps, "thread"> & {
    memberQuery: string;
    revision: number;
    onResolvedLatestId: (latestId: string) => void;
  }) {
  const thread = useConversationThread(props.conversation, memberQuery, revision, onResolvedLatestId);
  return (
    <Suspense fallback={<div className="conv-read-empty" role="status">
      读取会话中…
      <Button type="button" variant="quiet" compact onClick={props.onClose}>返回会话列表</Button>
    </div>}>
      <ConversationThreadReader {...props} thread={thread} />
    </Suspense>
  );
}

function compactTime(ts: number | null, todayKey: string): string {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  if (d.toDateString() === todayKey) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function cleanRowSnippet(snippet: string | undefined, subject: string): string {
  const cleaned = (snippet ?? "")
    .replace(/<(?:style|script|head)\b[^>]*>[\s\S]*?(?:<\/(?:style|script|head)>|$)/gi, " ")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/<\/?[a-z][a-z0-9:-]*(?:\s+[^>]*)?(?:…|\.\.\.)?$/gi, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'")
    .replace(/\[(?:image|cid|图片|图标|logo)\s*:[^\]]*\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (cleaned.toLowerCase() === subject.trim().toLowerCase()) return "";
  return cleaned;
}

const ConversationListRow = memo(function ConversationListRow({
  item,
  active,
  todayKey,
  showMailboxHint,
  onSelect,
  onCopyOtp,
}: {
  item: Conversation;
  active: boolean;
  todayKey: string;
  showMailboxHint: boolean;
  onSelect: (item: Conversation) => void;
  onCopyOtp: (code: string) => void;
}) {
  const subject = item.latest.subject || "（无主题）";
  const who = parseSender(item.latest.sender).name;
  const mailboxLabel = showMailboxHint ? (item.latest.mailboxAddress || item.latest.mailboxDisplayName || "") : "";
  const snippet = cleanRowSnippet(item.latest.snippet, subject);
  const otp = item.latest.otpCode;
  const unread = item.unreadCount > 0;
  return (
    <li className="conv-list-li" data-unread={unread ? "true" : "false"}>
      <Button
        type="button"
        variant="quiet"
        className="conv-row-btn"
        aria-pressed={active}
        aria-label={subject}
        onClick={() => onSelect(item)}
        wrap
      >
        <SenderMark name={who} unread={unread} />
        <span className="conv-row-line">
          <span className="conv-row-who">
            <span className="conv-who-text">{who}</span>
            {item.messageCount > 1 && <span className="conv-thread-cnt">{item.messageCount}</span>}
          </span>
          <time className="conv-row-time">{compactTime(item.latest.receivedAt ?? item.latest.observedAt, todayKey)}</time>
        </span>
        <bdi className="conv-row-subj" title={subject}>{subject}</bdi>
        {(snippet || mailboxLabel) && (
          <span className="conv-row-line">
            <span className="conv-row-snip">{snippet}</span>
            {mailboxLabel && <span className="conv-row-src" title={mailboxLabel}>{mailboxLabel}</span>}
          </span>
        )}
      </Button>
      {otp && (
        <Button type="button" variant="quiet" compact className="conv-otp-pill"
          aria-label={`复制验证码 ${otp}`} title="点击复制验证码" onClick={() => onCopyOtp(otp)}>
          {otp}
        </Button>
      )}
    </li>
  );
});

export function ConversationInbox({
  visible,
  catalogReady = true,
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
  onSync,
  syncing = false,
  onOpenSecurity,
  onOpenCreate,
  onOpenBindMail,
  onAccountsChanged,
  onForwardToTask,
  onOpenTaskCode,
  onNotice,
}: {
  visible: boolean;
  catalogReady?: boolean;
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
  onSync?: () => void;
  syncing?: boolean;
  onOpenSecurity?: () => void;
  onOpenCreate?: () => void;
  onOpenBindMail?: () => void;
  onAccountsChanged?: () => void;
  onForwardToTask: (prefill: { title: string; prompt: string; agentId?: string }) => void;
  onOpenTaskCode: (code: string) => void;
  onNotice: (msg: string, tone?: "warning") => void;
}) {
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [selectedAnchor, setSelectedAnchor] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery);

  const selectConversation = useCallback((item: Conversation | null) => {
    setSelected(item);
    setSelectedAnchor(item ? conversationKey(item) : "");
  }, []);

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
    if (list.page && !list.pending && !list.error) onCountChange(items.length);
  }, [items.length, list.page, list.pending, list.error, onCountChange]);

  useEffect(() => {
    setSelected(previous => {
      if (!previous) return null;
      if (filter.kind === "mailbox" && (previous.sourceKind === "normal" || previous.mailboxId !== filter.mailboxId)) {
        setSelectedAnchor("");
        return null;
      }
      if (filter.kind === "account" && (previous.sourceKind !== "normal" || previous.accountId !== filter.accountId)) {
        setSelectedAnchor("");
        return null;
      }
      return previous;
    });
  }, [filter]);

  useEffect(() => {
    if (list.pending || list.error || !list.page) return;
    setSelected(previous => {
      if (!previous) return null;
      const exact = items.find(item => conversationKey(item) === conversationKey(previous));
      if (exact) return exact;
      if (debouncedQuery || activeAgent) {
        setSelectedAnchor("");
        return null;
      }
      return previous;
    });
  }, [items, list.page, list.pending, list.error, debouncedQuery, activeAgent]);

  const handleResolvedLatestId = useCallback((latestId: string) => {
    setSelected(previous => {
      if (!previous || previous.id === latestId) return previous;
      const match = items.find(item =>
        item.id === latestId
        && (item.sourceKind ?? "temporary") === (previous.sourceKind ?? "temporary")
        && (item.sourceKind === "normal" && previous.sourceKind === "normal"
          ? item.accountId === previous.accountId
          : item.sourceKind !== "normal" && previous.sourceKind !== "normal" && item.mailboxId === previous.mailboxId),
      );
      return match ?? previous;
    });
  }, [items]);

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
        selectConversation(items[nextIdx]!);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, items, selected, selectConversation]);

  const copyOtp = useCallback(async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      onNotice("验证码已复制");
    } catch { onNotice("验证码复制失败", "warning"); }
  }, [onNotice]);

  const todayKey = new Date().toDateString();
  const selectedKey = selected ? conversationKey(selected) : null;
  const unreadyFilteredAccount = useMemo(() => {
    if (filter.kind !== "account") return null;
    const acc = accounts.find(a => a.id === filter.accountId && !a.deleted);
    return acc && (!acc.enabled || !acc.credentialConfigured) ? acc : null;
  }, [filter, accounts]);
  const activeSourceCount = useMemo(
    () => mailboxes.filter(b => b.releasedAt === null && !b.disabled).length + accounts.filter(a => !a.deleted).length,
    [mailboxes, accounts],
  );
  const showMailboxHint = filter.kind === "all" && activeSourceCount > 1;
  const hasAnySource = activeSourceCount > 0;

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
            <Notice role="alert" tone="danger">
              {list.error}
              <Button type="button" variant="quiet" compact onClick={onRefresh}>重试加载</Button>
            </Notice>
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
                showMailboxHint={showMailboxHint}
                onSelect={selectConversation}
                onCopyOtp={copyOtp}
              />
            );
          })}
        </ul>

        {list.pending && !list.page && <div className="conv-list-empty" role="status">正在加载会话…</div>}
        {!list.pending && !list.error && catalogReady && items.length === 0 && (
          <div className="conv-list-empty">
            {unreadyFilteredAccount ? (
              <>
                <span>待完成邮箱认证</span>
                {onOpenSecurity && (
                  <Button type="button" variant="secondary" compact onClick={onOpenSecurity}>前往账户认证</Button>
                )}
              </>
            ) : debouncedQuery ? (
              <span>没有匹配的会话</span>
            ) : !hasAnySource ? (
              <>
                <span>尚无收信邮箱</span>
                <div className="conv-empty-actions">
                  {onOpenCreate && (
                    <Button type="button" variant="secondary" compact onClick={onOpenCreate}>创建邮箱</Button>
                  )}
                  {onOpenBindMail && (
                    <Button type="button" variant="quiet" compact onClick={onOpenBindMail}>绑定外部邮箱</Button>
                  )}
                </div>
              </>
            ) : (
              <>
                <span>{syncing ? "正在同步收信…" : "暂无会话"}</span>
                {onSync && (
                  <Button type="button" variant="quiet" compact disabled={syncing} onClick={onSync}>
                    {syncing ? "同步中…" : "同步收信"}
                  </Button>
                )}
              </>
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
          <ConversationReaderPane
            key={`${selectedAnchor || conversationKey(selected)}:${query}`}
            conversation={selected}
            memberQuery={conversationMemberQuery(selected, query)}
            revision={revision}
            userId={userId}
            accounts={accounts}
            sendSources={sendSources}
            onClose={() => selectConversation(null)}
            onResolvedLatestId={handleResolvedLatestId}
            onRefresh={onRefresh}
            onAccountsChanged={onAccountsChanged}
            onForwardToTask={onForwardToTask}
            onOpenTaskCode={onOpenTaskCode}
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
