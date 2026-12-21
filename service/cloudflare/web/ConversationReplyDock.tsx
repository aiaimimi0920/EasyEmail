import { Button, Notice, Select, Textarea } from "@neuro/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "./api";
import {
  enableAccountSmtp,
  isAccountSmtpReady,
  matchSmtpEndpointForAccount,
  useSmtpEndpoints,
} from "./external-mail-smtp";
import type { NormalAccount } from "./normal-accounts";
import type { UnifiedMessageSummary } from "./normal-inbox";
import type { Conversation } from "./conversations-api";
import type { AgentSendSource } from "./agent-hub-model";

const NO_REPLY_RE = /(?:^|[.<+-])(?:no[-_.]?reply|donotreply|do[-_.]not[-_.]reply|mailer-daemon|postmaster)(?:[.+@-]|$)/i;

export function ConversationReplyDock({
  conversation,
  latest,
  subject,
  senderDisplayName,
  replyToAddress,
  userId,
  accounts,
  sendSources,
  injectedDraft,
  onClearInjectedDraft,
  onAccountsChanged,
  onHandoffToTask,
  onSentReply,
  onRefresh,
  onNotice,
}: {
  conversation: Conversation;
  latest: UnifiedMessageSummary;
  subject: string;
  senderDisplayName: string;
  replyToAddress: string;
  userId?: string;
  accounts: readonly NormalAccount[];
  sendSources: readonly AgentSendSource[];
  injectedDraft?: string | null;
  onClearInjectedDraft?: () => void;
  onAccountsChanged?: () => void;
  onHandoffToTask: () => void;
  onSentReply: () => void;
  onRefresh: () => void;
  onNotice: (msg: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replySourceId, setReplySourceId] = useState("");
  const [sending, setSending] = useState(false);
  const [enablingSmtp, setEnablingSmtp] = useState(false);
  const [replyError, setReplyError] = useState("");
  const replyAttemptKey = useRef<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!injectedDraft) return;
    setReplyText(injectedDraft);
    setExpanded(true);
    onClearInjectedDraft?.();
    window.setTimeout(() => textareaRef.current?.focus(), 20);
  }, [injectedDraft, onClearInjectedDraft]);

  const isNoReply = useMemo(
    () => NO_REPLY_RE.test(replyToAddress) || NO_REPLY_RE.test(latest.sender),
    [replyToAddress, latest.sender],
  );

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

  async function sendInlineReply() {
    const text = replyText.trim();
    if (!text || sending) return;
    if (!replySource) {
      setReplyError("当前尚无已启用发信的邮箱，请点击右上角「发信」或先在账户页配置发信。");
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
      setExpanded(false);
      onNotice("回复已发送");
      onSentReply();
      onRefresh();
    } catch (failure) {
      setReplyError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  function openComposer() {
    setExpanded(true);
    window.setTimeout(() => textareaRef.current?.focus(), 20);
  }

  const isOpen = expanded || Boolean(replyText.trim()) || sending || Boolean(replyError);

  return (
    <footer className="conv-reply-dock">
      {replyError && <Notice role="alert" tone="danger">{replyError}</Notice>}
      {!isOpen ? (
        <div className="conv-reply-collapsed">
          <Button
            type="button"
            variant="quiet"
            compact
            className={`conv-reply-trigger${isNoReply ? " is-noreply" : ""}`}
            aria-label="展开快捷回复"
            onClick={openComposer}
          >
            <span>
              {isNoReply
                ? "系统通知地址（noreply）通常不接收回信 · 点击仍可撰写…"
                : `回复 ${senderDisplayName}…`}
            </span>
          </Button>
          <Button type="button" variant="secondary" compact onClick={onHandoffToTask}>
            委派任务
          </Button>
        </div>
      ) : (
        <div className="conv-reply-box">
          <Textarea
            ref={textareaRef}
            aria-label="直接回复会话"
            className="conv-reply-input"
            placeholder={`回复 ${senderDisplayName}${replyToAddress ? ` <${replyToAddress}>` : ""}…`}
            rows={3}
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
                  {replySource ? replySource.address : "未配置发信邮箱"}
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
              {!replyText.trim() && !sending && (
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  onClick={() => { setReplyError(""); setExpanded(false); }}
                >
                  收起
                </Button>
              )}
              <Button type="button" variant="secondary" compact onClick={onHandoffToTask}>
                委派任务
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
      )}
    </footer>
  );
}
