import { Button, IconButton, Notice, Select, Textarea } from "@neuro/ui";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, dateText, errorMessage, type Message } from "./api";
import {
  enableAccountSmtp,
  isAccountSmtpReady,
  matchSmtpEndpointForAccount,
  useSmtpEndpoints,
} from "./external-mail-smtp";
import type { NormalAccount } from "./normal-accounts";
import { normalMessagePath, type NormalMail, type UnifiedMessageSummary } from "./normal-inbox";
import type { Conversation } from "./conversations-api";
import type { AgentSendSource } from "./agent-hub-model";
import { useConversationPage } from "./useConversationPage";
import { extractEmailAddress } from "./agent-hub-model";
import { parseSender } from "./sender-display";
import { OtpBanner } from "./OtpBanner";
import { SafeMailBody } from "./SafeMailBody";
import { AttachmentList } from "./AttachmentList";

type LoadedMail = Message | NormalMail;
const TASK_CODE_RE = /#(T-\d{4,9})/i;

function detailEndpoint(msg: UnifiedMessageSummary): string {
  return msg.sourceKind === "normal"
    ? normalMessagePath({ accountId: msg.accountId, id: msg.id, serverFolderId: msg.serverFolderId })
    : `/mailboxes/${msg.mailboxId}/messages/${msg.id}`;
}

const ConversationMessageCard = memo(function ConversationMessageCard({
  item,
  cardKey,
  expanded,
  loaded,
  isLatest,
  onToggle,
}: {
  item: UnifiedMessageSummary;
  cardKey: string;
  expanded: boolean;
  loaded: LoadedMail | undefined;
  isLatest: boolean;
  onToggle: (key: string) => void;
}) {
  const displaySender = parseSender(item.sender).name;
  const senderEmail = extractEmailAddress(item.sender);
  const initial = Array.from(displaySender)[0]?.toUpperCase() || "?";
  const attachmentFilenames = useMemo(
    () => loaded?.attachments?.map(a => a.filename),
    [loaded?.attachments],
  );
  return (
    <section className="conv-msg-card" data-expanded={expanded ? "true" : "false"}>
      <Button
        type="button"
        variant="quiet"
        className="conv-msg-head-btn"
        aria-expanded={expanded}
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

      {!expanded ? (
        <div className="conv-msg-collapsed-snip">{item.snippet || item.subject || "（无正文摘要）"}</div>
      ) : (
        <div className="conv-msg-body">
          {item.otpCode && <OtpBanner code={item.otpCode} />}
          {loaded ? (
            <>
              <SafeMailBody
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
          ) : (
            <div className="conv-msg-loading" data-testid={isLatest ? "mail-body-loading" : undefined}>
              读取正文中…
            </div>
          )}
        </div>
      )}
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
  const [replyText, setReplyText] = useState("");
  const [replySourceId, setReplySourceId] = useState("");
  const [sending, setSending] = useState(false);
  const [enablingSmtp, setEnablingSmtp] = useState(false);
  const [replyError, setReplyError] = useState("");
  const replyAttemptKey = useRef<string | null>(null);
  const inFlightKeys = useRef<Set<string>>(new Set());
  const unmountAbort = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    unmountAbort.current = controller;
    return () => {
      controller.abort();
      unmountAbort.current = null;
      inFlightKeys.current.clear();
    };
  }, []);

  const items = members.page?.items ?? [];
  const latest = items[items.length - 1] ?? conversation.latest;
  const subject = conversation.latest.subject || "（无主题）";
  const mailboxAddress = conversation.latest.mailboxAddress || conversation.latest.mailboxDisplayName || "";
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
      return expandedKeys.has(k) && !details[k] && !inFlightKeys.current.has(k);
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
  }, [items, expandedKeys, details]);

  const defaultReplySource = useMemo(() => {
    if (conversation.sourceKind === "normal") {
      return sendSources.find(s => s.kind === "normal" && s.accountId === conversation.accountId)
        ?? sendSources[0] ?? null;
    }
    return sendSources.find(s => s.kind === "platform" && s.mailboxId === conversation.mailboxId)
      ?? sendSources[0] ?? null;
  }, [conversation, sendSources]);

  const replySource = useMemo(
    () => (replySourceId ? sendSources.find(s => s.id === replySourceId) ?? defaultReplySource : defaultReplySource),
    [replySourceId, sendSources, defaultReplySource],
  );

  const pendingThreadAccount = useMemo(() => {
    if (conversation.sourceKind !== "normal") return null;
    const acc = accounts.find(a => a.id === conversation.accountId);
    if (!acc || acc.deleted || !acc.enabled || !acc.credentialConfigured || isAccountSmtpReady(acc)) return null;
    if (sendSources.some(s => s.kind === "normal" && s.accountId === acc.id)) return null;
    return acc;
  }, [conversation, accounts, sendSources]);

  const { smtpEndpoints } = useSmtpEndpoints(userId, Boolean(pendingThreadAccount));
  const pairedThreadSmtp = pendingThreadAccount
    ? matchSmtpEndpointForAccount(pendingThreadAccount, smtpEndpoints)
    : null;

  async function enableThreadAccountSmtp() {
    if (!pendingThreadAccount || !pairedThreadSmtp || enablingSmtp) return;
    setEnablingSmtp(true);
    setReplyError("");
    try {
      await enableAccountSmtp({
        userId,
        account: pendingThreadAccount,
        endpoint: pairedThreadSmtp,
        reuseAccountCredential: pendingThreadAccount.authentication !== "google-oauth2",
      });
      setReplySourceId(`normal:${pendingThreadAccount.id}`);
      onAccountsChanged?.();
      onNotice(`已启用发信：${pendingThreadAccount.emailAddress}`);
    } catch (failure) {
      setReplyError(errorMessage(failure));
    } finally {
      setEnablingSmtp(false);
    }
  }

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

  async function sendInlineReply() {
    const text = replyText.trim();
    if (!text || sending) return;
    if (!replySource) {
      setReplyError("当前尚无已启用发信的邮箱，请点击右下角「发信」或先在账户页配置发信。");
      return;
    }
    if (!replyToAddress || !replyToAddress.includes("@")) {
      setReplyError("未能解析有效的回复收件地址。");
      return;
    }
    const key = replyAttemptKey.current ?? crypto.randomUUID();
    replyAttemptKey.current = key;
    setSending(true);
    setReplyError("");
    const replySubject = /^re\s*:/i.test(subject) ? subject : `Re: ${subject}`;
    try {
      interface OutgoingReply { outgoing?: { state: string; error: string | null } }
      let outcome: OutgoingReply | null = null;
      if (replySource.kind === "platform" && replySource.mailboxId) {
        outcome = await api<OutgoingReply>(`/mailboxes/${replySource.mailboxId}/outgoing`, "POST", {
          to: [replyToAddress],
          subject: replySubject.slice(0, 200),
          text,
          ...(latest.sourceKind !== "normal" && latest.mailboxId === replySource.mailboxId
            ? { replyToMessageId: latest.id }
            : {}),
        }, { "idempotency-key": key });
      } else if (replySource.kind === "normal" && replySource.accountId) {
        const acc = accounts.find(a => a.id === replySource.accountId);
        outcome = await api<OutgoingReply>(`/normal-accounts/${replySource.accountId}/send`, "POST", {
          expectedRevision: acc?.revision ?? replySource.accountRevision,
          smtpRevision: replySource.smtpRevision,
          to: [replyToAddress],
          subject: replySubject.slice(0, 200),
          text,
          ...(latest.sourceKind === "normal" && latest.accountId === replySource.accountId
            ? { replyToMessageId: latest.id }
            : {}),
        }, { "idempotency-key": key });
      }
      const state = outcome?.outgoing?.state;
      if (state && state !== "accepted") {
        const code = outcome?.outgoing?.error || (state === "rejected" ? "invalid_send_request" : "send_outcome_unknown");
        if (state === "rejected") replyAttemptKey.current = null;
        setReplyError(errorMessage(new ApiError(state === "rejected" ? 409 : 502, code)));
        return;
      }
      replyAttemptKey.current = null;
      setReplyText("");
      onNotice("回复已发送");
      onSentReply();
      onRefresh();
    } catch (failure) {
      setReplyError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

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
          </div>
          <div className="conv-thread-meta">
            <span className="conv-meta-pill">{items.length || conversation.messageCount} 封</span>
            {mailboxAddress && <span className="conv-meta-pill">{mailboxAddress}</span>}
            {linkedTaskCode && (
              <Button
                type="button"
                variant="quiet"
                compact
                className="conv-task-link-pill"
                onClick={() => onOpenTaskCode(linkedTaskCode)}
              >
                <span className="nm-dot is-agent" aria-hidden="true" />
                <span>关联任务 #{linkedTaskCode}</span>
              </Button>
            )}
          </div>
        </div>
        <div className="conv-thread-actions">
          {mailboxAddress && (
            <IconButton type="button" variant="quiet" compact className="topbar-icon-btn" label="复制邮箱地址" onClick={() => void copyAddress()}>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
                <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            </IconButton>
          )}
          <IconButton type="button" variant="quiet" compact className="topbar-icon-btn" label="关闭会话" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </IconButton>
        </div>
      </header>

      <div className="conv-thread-scroll">
        {members.error && <Notice role="alert" tone="danger">{members.error}</Notice>}
        {members.pending && !items.length && <Notice role="status" tone="info">读取会话中…</Notice>}

        {items.map((m, idx) => {
          const key = `${m.sourceKind ?? "temporary"}:${m.id}`;
          return (
            <ConversationMessageCard
              key={key}
              item={m}
              cardKey={key}
              expanded={expandedKeys.has(key)}
              loaded={details[key]}
              isLatest={idx === items.length - 1}
              onToggle={toggleCard}
            />
          );
        })}
      </div>

      <footer className="conv-reply-dock">
        {replyError && <Notice role="alert" tone="danger">{replyError}</Notice>}
        <div className="conv-reply-box">
          <Textarea
            aria-label="直接回复会话"
            className="conv-reply-input"
            placeholder="直接在此回复会话…"
            rows={2}
            value={replyText}
            onChange={e => setReplyText(e.target.value)}
            disabled={sending}
          />
          <div className="conv-reply-bar">
            <div className="conv-reply-select-wrap">
              {sendSources.length > 1 ? (
                <Select
                  compact
                  aria-label="回复发件邮箱"
                  value={replySource?.id ?? ""}
                  disabled={sending}
                  onChange={e => setReplySourceId(e.target.value)}
                >
                  {sendSources.map(src => <option key={src.id} value={src.id}>{src.label}</option>)}
                </Select>
              ) : (
                <span className="conv-reply-from">
                  {replySource ? `发件邮箱：${replySource.address}` : "未配置发信邮箱"}
                </span>
              )}
              {pendingThreadAccount && pairedThreadSmtp && (
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  disabled={sending || enablingSmtp}
                  onClick={() => void enableThreadAccountSmtp()}
                >
                  {enablingSmtp ? "启用中…" : `启用 ${pendingThreadAccount.emailAddress} 发信`}
                </Button>
              )}
            </div>
            <div className="conv-reply-btns">
              <Button type="button" variant="secondary" compact onClick={handoffToTask}>
                转给任务委派
              </Button>
              <Button
                type="button"
                variant="primary"
                compact
                disabled={sending || !replyText.trim()}
                onClick={() => void sendInlineReply()}
              >
                {sending ? "发送中…" : "发送回复"}
              </Button>
            </div>
          </div>
        </div>
      </footer>
    </article>
  );
}
