import { Button, Notice } from "@neuro/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, dateText, type Message } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { normalMessagePath, type NormalMail, type UnifiedMessageSummary } from "./normal-inbox";
import type { Conversation } from "./conversations-api";
import type { AgentSendSource } from "./agent-hub-model";
import { useConversationPage } from "./useConversationPage";
import { extractEmailAddress } from "./agent-hub-model";
import { parseSender } from "./sender-display";
import { OtpBanner } from "./OtpBanner";
import { AttachmentList } from "./AttachmentList";
import { ConversationMailReader } from "./ConversationMailReader";
import { ConversationReplyDock } from "./ConversationReplyDock";

type LoadedMail = Message | NormalMail;
const TASK_CODE_RE = /#(T-\d{4,9})/i;

function detailEndpoint(msg: UnifiedMessageSummary): string {
  return msg.sourceKind === "normal"
    ? normalMessagePath({ accountId: msg.accountId, id: msg.id, serverFolderId: msg.serverFolderId })
    : `/mailboxes/${msg.mailboxId}/messages/${msg.id}`;
}

const ConversationMessageItem = memo(function ConversationMessageItem({
  item,
  cardKey,
  expanded,
  singleMode,
  loaded,
  isLatest,
  onToggle,
  onInsertReplyDraft,
  onNotice,
}: {
  item: UnifiedMessageSummary;
  cardKey: string;
  expanded: boolean;
  singleMode: boolean;
  loaded: LoadedMail | undefined;
  isLatest: boolean;
  onToggle: (key: string) => void;
  onInsertReplyDraft: (draft: string) => void;
  onNotice: (msg: string) => void;
}) {
  const displaySender = parseSender(item.sender).name;
  const senderEmail = extractEmailAddress(item.sender);
  const initial = Array.from(displaySender)[0]?.toUpperCase() || "?";
  const attachmentFilenames = useMemo(
    () => loaded?.attachments?.map(a => a.filename),
    [loaded?.attachments],
  );

  const bodyContent = (
    <div className={singleMode ? "conv-single-body" : "conv-msg-body"}>
      {item.otpCode && <OtpBanner code={item.otpCode} />}
      {loaded ? (
        <>
          <ConversationMailReader
            subject={loaded.subject}
            text={loaded.textBody || ""}
            html={loaded.htmlBody || ""}
            sender={loaded.sender}
            replyAddress={"replyAddress" in loaded ? loaded.replyAddress : null}
            attachmentFilenames={attachmentFilenames}
            onInsertReplyDraft={onInsertReplyDraft}
            onNotice={onNotice}
          />
          {loaded.attachments && loaded.attachments.length > 0 && (
            <AttachmentList
              path={detailEndpoint(item)}
              items={loaded.attachments}
              truncated={"attachmentsTruncated" in loaded ? loaded.attachmentsTruncated : false}
            />
          )}
        </>
      ) : (
        <div className="conv-msg-loading" data-testid={isLatest ? "mail-body-loading" : undefined}>
          读取正文中…
        </div>
      )}
    </div>
  );

  if (singleMode) {
    return bodyContent;
  }

  if (!expanded) {
    return (
      <Button
        type="button"
        variant="quiet"
        className="conv-msg-collapsed-row"
        aria-expanded={false}
        onClick={() => onToggle(cardKey)}
        wrap
      >
        <span className="conv-msg-collapsed-left">
          <strong className="conv-msg-name">{displaySender}</strong>
          <span className="conv-msg-collapsed-snip">{item.snippet || item.subject || "（无摘要）"}</span>
        </span>
        <time className="conv-msg-time">{dateText(item.receivedAt ?? item.observedAt)}</time>
      </Button>
    );
  }

  return (
    <section className="conv-msg-card" data-expanded="true">
      <Button
        type="button"
        variant="quiet"
        className="conv-msg-head-btn"
        aria-expanded={true}
        onClick={() => onToggle(cardKey)}
        wrap
      >
        <span className="conv-msg-sender">
          <span className="conv-msg-av" aria-hidden="true">{initial}</span>
          <span className="conv-msg-name">{displaySender}</span>
          {senderEmail && <span className="conv-msg-addr">&lt;{senderEmail}&gt;</span>}
        </span>
        <time className="conv-msg-time">{dateText(item.receivedAt ?? item.observedAt)}</time>
      </Button>
      {bodyContent}
    </section>
  );
});

export function ConversationThreadReader({
  conversation,
  memberQuery,
  revision,
  userId,
  accounts,
  sendSources,
  onClose,
  onResolvedLatestId,
  onRefresh,
  onAccountsChanged,
  onForwardToTask,
  onOpenTaskCode,
  onSentReply,
  onNotice,
}: {
  conversation: Conversation;
  memberQuery: string;
  revision: number;
  userId?: string;
  accounts: readonly NormalAccount[];
  sendSources: readonly AgentSendSource[];
  onClose: () => void;
  onResolvedLatestId?: (latestId: string) => void;
  onRefresh: () => void;
  onAccountsChanged?: () => void;
  onForwardToTask: (prefill: { title: string; prompt: string; agentId?: string }) => void;
  onOpenTaskCode: (code: string) => void;
  onSentReply: () => void;
  onNotice: (msg: string) => void;
}) {
  const anchorIdRef = useRef(conversation.id);
  const members = useConversationPage<UnifiedMessageSummary>(
    `/conversations/${anchorIdRef.current}/messages?${memberQuery}`,
    revision,
  );
  const [details, setDetails] = useState<Record<string, LoadedMail>>({});
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [injectedDraft, setInjectedDraft] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimer = useRef<number | null>(null);
  const inFlightKeys = useRef<Set<string>>(new Set());
  const unmountAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    unmountAbort.current = controller;
    return () => {
      controller.abort();
      unmountAbort.current = null;
      inFlightKeys.current.clear();
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const items = members.page?.items ?? [];
  const totalCount = items.length || conversation.messageCount;
  const isSingleMessage = totalCount <= 1;
  const latest = items[items.length - 1] ?? conversation.latest;
  const subject = conversation.latest.subject || "（无主题）";
  const mailboxAddress = conversation.latest.mailboxAddress || conversation.latest.mailboxDisplayName || "";
  const latestSenderName = parseSender(latest.sender).name;
  const latestSenderEmail = extractEmailAddress(latest.sender);
  const latestInitial = Array.from(latestSenderName)[0]?.toUpperCase() || "?";
  const taskMatch = TASK_CODE_RE.exec(subject);
  const linkedTaskCode = taskMatch ? taskMatch[1]!.toUpperCase() : null;

  useEffect(() => {
    if (!items.length) return;
    const latestKey = `${latest.sourceKind ?? "temporary"}:${latest.id}`;
    setExpandedKeys(prev => (prev.size > 0 ? prev : new Set([latestKey])));
    onResolvedLatestId?.(latest.id);
  }, [items.length, latest.id, latest.sourceKind, onResolvedLatestId]);

  useEffect(() => {
    if (!items.length || !unmountAbort.current) return;
    const signal = unmountAbort.current.signal;
    const targets = items.filter(m => {
      const k = `${m.sourceKind ?? "temporary"}:${m.id}`;
      return (isSingleMessage || expandedKeys.has(k)) && !details[k] && !inFlightKeys.current.has(k);
    });
    if (!targets.length) return;
    for (const m of targets) {
      const key = `${m.sourceKind ?? "temporary"}:${m.id}`;
      inFlightKeys.current.add(key);
      void api<{ message: LoadedMail }>(detailEndpoint(m), "GET", undefined, undefined, signal)
        .then(res => {
          if (signal.aborted) return;
          setDetails(prev => (prev[key] ? prev : { ...prev, [key]: res.message }));
        })
        .catch(() => {})
        .finally(() => { inFlightKeys.current.delete(key); });
    }
  }, [items, isSingleMessage, expandedKeys, details]);

  const replyToAddress = useMemo(() => {
    const latestKey = `${latest.sourceKind ?? "temporary"}:${latest.id}`;
    const loaded = details[latestKey];
    if (loaded && "replyAddress" in loaded && loaded.replyAddress) return loaded.replyAddress;
    return extractEmailAddress(latest.sender);
  }, [latest, details]);

  const toggleCard = useCallback((key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  function handoffToTask() {
    const latestKey = `${latest.sourceKind ?? "temporary"}:${latest.id}`;
    const loaded = details[latestKey];
    const bodyText = loaded
      ? (loaded.textBody?.trim() || loaded.htmlBody?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || "")
      : (latest.snippet || "");
    onForwardToTask({
      title: `跟进：${subject}`,
      prompt: `请处理以下会话并回复结果：\n\n发件人：${latest.sender}\n主题：${subject}\n\n${bodyText}`.slice(0, 5600),
    });
  }

  async function copyAddress() {
    if (!mailboxAddress) return;
    try {
      await navigator.clipboard.writeText(mailboxAddress);
      setCopiedAddr(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedAddr(false), 1500);
      onNotice(`已复制 ${mailboxAddress}`);
    } catch { /* ignore */ }
  }

  return (
    <article className="conv-thread" aria-label="会话详情">
      <header className="conv-thread-head">
        <div className="conv-thread-lead">
          <div className="conv-thread-title-row">
            <Button type="button" variant="quiet" compact className="conv-mobile-back" onClick={onClose} aria-label="返回会话列表">
              ← 返回
            </Button>
            <h2 className="conv-thread-title">{subject}</h2>
            {!isSingleMessage && <span className="conv-meta-pill">{totalCount} 封</span>}
            {linkedTaskCode && (
              <Button
                type="button"
                variant="quiet"
                compact
                className="conv-task-link-pill"
                onClick={() => onOpenTaskCode(linkedTaskCode)}
              >
                <span className="nm-dot is-agent" aria-hidden="true" />
                <span>#{linkedTaskCode}</span>
              </Button>
            )}
          </div>

          {isSingleMessage ? (
            <div className="conv-single-byline">
              <div className="conv-single-parties">
                <span className="conv-msg-av" aria-hidden="true">{latestInitial}</span>
                <strong className="conv-msg-name">{latestSenderName}</strong>
                {latestSenderEmail && <span className="conv-msg-addr">&lt;{latestSenderEmail}&gt;</span>}
                {mailboxAddress && (
                  <>
                    <span className="conv-byline-arrow" aria-hidden="true">→</span>
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      className="conv-inline-addr-copy"
                      title="点击复制收件邮箱"
                      onClick={() => void copyAddress()}
                    >
                      {copiedAddr ? `✓ ${mailboxAddress}` : mailboxAddress}
                    </Button>
                  </>
                )}
              </div>
              <time className="conv-msg-time">{dateText(latest.receivedAt ?? latest.observedAt)}</time>
            </div>
          ) : (
            mailboxAddress && (
              <div className="conv-thread-meta">
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  className="conv-inline-addr-copy"
                  title="点击复制收件邮箱"
                  onClick={() => void copyAddress()}
                >
                  {copiedAddr ? `✓ 已复制 ${mailboxAddress}` : `收件邮箱：${mailboxAddress}`}
                </Button>
              </div>
            )
          )}
        </div>
      </header>

      <div className="conv-thread-scroll">
        {members.error && <Notice role="alert" tone="danger">{members.error}</Notice>}
        {members.pending && !items.length && <Notice role="status" tone="info">读取会话中…</Notice>}

        {items.map((m, idx) => {
          const key = `${m.sourceKind ?? "temporary"}:${m.id}`;
          return (
            <ConversationMessageItem
              key={key}
              item={m}
              cardKey={key}
              expanded={isSingleMessage || expandedKeys.has(key)}
              singleMode={isSingleMessage && items.length === 1}
              loaded={details[key]}
              isLatest={idx === items.length - 1}
              onToggle={toggleCard}
              onInsertReplyDraft={setInjectedDraft}
              onNotice={onNotice}
            />
          );
        })}
      </div>

      <ConversationReplyDock
        conversation={conversation}
        latest={latest}
        subject={subject}
        senderDisplayName={latestSenderName}
        replyToAddress={replyToAddress}
        userId={userId}
        accounts={accounts}
        sendSources={sendSources}
        injectedDraft={injectedDraft}
        onClearInjectedDraft={() => setInjectedDraft(null)}
        onAccountsChanged={onAccountsChanged}
        onHandoffToTask={handoffToTask}
        onSentReply={onSentReply}
        onRefresh={onRefresh}
        onNotice={onNotice}
      />
    </article>
  );
}
