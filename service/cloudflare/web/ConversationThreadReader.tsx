import { Button, Notice } from "@neuro/ui";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { dateText } from "./api";
import type { NormalAccount } from "./normal-accounts";
import type { UnifiedMessageSummary } from "./normal-inbox";
import type { Conversation } from "./conversations-api";
import type { AgentSendSource } from "./agent-hub-model";
import { detailEndpoint, messageKey, type LoadedMail, type useConversationThread } from "./useConversationThread";
import { extractEmailAddress } from "./agent-hub-model";
import { parseSender } from "./sender-display";
import { SenderMark } from "./SenderMark";
import { AttachmentList } from "./AttachmentList";
import { ConversationMailReader } from "./ConversationMailReader";
import { ConversationReplyDock } from "./ConversationReplyDock";

const TASK_CODE_RE = /#(T-\d{4,9})/i;

const ConversationMessageItem = memo(function ConversationMessageItem({
  item,
  cardKey,
  expanded,
  singleMode,
  loaded,
  failure,
  onRetry,
  isLatest,
  onToggle,
}: {
  item: UnifiedMessageSummary;
  cardKey: string;
  expanded: boolean;
  singleMode: boolean;
  loaded: LoadedMail | undefined;
  failure: string | undefined;
  onRetry: (key: string) => void;
  isLatest: boolean;
  onToggle: (key: string) => void;
}) {
  const displaySender = parseSender(item.sender).name;
  const senderEmail = extractEmailAddress(item.sender);
  const attachmentFilenames = useMemo(
    () => loaded?.attachments?.map(a => a.filename),
    [loaded?.attachments],
  );

  const bodyContent = (
    <div className={singleMode ? "conv-single-body" : "conv-msg-body"}>
      {loaded ? (
        <>
          <ConversationMailReader
            messageKey={cardKey}
            subject={loaded.subject}
            text={loaded.textBody || ""}
            html={loaded.htmlBody || ""}
            sender={loaded.sender}
            replyAddress={"replyAddress" in loaded ? loaded.replyAddress : null}
            attachmentFilenames={attachmentFilenames}
          />
          {loaded.attachments && loaded.attachments.length > 0 && (
            <AttachmentList
              path={detailEndpoint(item)}
              items={loaded.attachments}
              truncated={"attachmentsTruncated" in loaded ? loaded.attachmentsTruncated : false}
            />
          )}
        </>
      ) : failure ? (
        <Notice role="alert" tone="danger">
          {failure}
          <Button type="button" variant="quiet" compact onClick={() => onRetry(cardKey)}>重试读取正文</Button>
        </Notice>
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
          <SenderMark name={displaySender} />
          <span className="conv-msg-name" title={displaySender}>{displaySender}</span>
          {senderEmail && <span className="conv-msg-addr" title={senderEmail}>&lt;{senderEmail}&gt;</span>}
        </span>
        <time className="conv-msg-time">{dateText(item.receivedAt ?? item.observedAt)}</time>
      </Button>
      {bodyContent}
    </section>
  );
});

export interface ConversationThreadProps {
  conversation: Conversation;
  thread: ReturnType<typeof useConversationThread>;
  userId?: string;
  accounts: readonly NormalAccount[];
  sendSources: readonly AgentSendSource[];
  onClose: () => void;
  onRefresh: () => void;
  onAccountsChanged?: () => void;
  onForwardToTask: (prefill: { title: string; prompt: string; agentId?: string }) => void;
  onOpenTaskCode: (code: string) => void;
  onNotice: (msg: string, tone?: "warning") => void;
}

export function ConversationThreadReader({
  conversation, thread, userId, accounts, sendSources, onClose, onRefresh,
  onAccountsChanged, onForwardToTask, onOpenTaskCode, onNotice,
}: ConversationThreadProps) {
  const { members, items, latest, totalCount, details, failures, isExpanded, toggleCard, retry } = thread;
  const [injectedDraft, setInjectedDraft] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  const isSingleMessage = totalCount <= 1;
  const subject = conversation.latest.subject || "（无主题）";
  const mailboxAddress = conversation.latest.mailboxAddress || conversation.latest.mailboxDisplayName || "";
  const latestSenderName = parseSender(latest.sender).name;
  const latestSenderEmail = extractEmailAddress(latest.sender);
  const taskMatch = TASK_CODE_RE.exec(subject);
  const linkedTaskCode = taskMatch ? taskMatch[1]!.toUpperCase() : null;

  const replyToAddress = useMemo(() => {
    const loaded = details[messageKey(latest)];
    if (loaded && "replyAddress" in loaded && loaded.replyAddress) return loaded.replyAddress;
    return extractEmailAddress(latest.sender);
  }, [latest, details]);

  function handoffToTask() {
    const loaded = details[messageKey(latest)];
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
    } catch { onNotice("邮箱地址复制失败", "warning"); }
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
                <SenderMark name={latestSenderName} />
                <strong className="conv-msg-name" title={latestSenderName}>{latestSenderName}</strong>
                {latestSenderEmail && <span className="conv-msg-addr" title={latestSenderEmail}>&lt;{latestSenderEmail}&gt;</span>}
                {mailboxAddress && (
                  <span className="conv-recipient">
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
                  </span>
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
          const key = messageKey(m);
          return (
            <ConversationMessageItem
              key={key}
              item={m}
              cardKey={key}
              expanded={isExpanded(key)}
              singleMode={isSingleMessage && items.length === 1}
              loaded={details[key]}
              failure={failures[key]}
              onRetry={retry}
              isLatest={idx === items.length - 1}
              onToggle={toggleCard}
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
        onRefresh={onRefresh}
        onNotice={onNotice}
      />
    </article>
  );
}
