import { Button, Icon, Notice } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, type Compose, type Message, type MessageState } from "./api";
import { MessageHeader } from './MessageHeader';
import { OtpBanner } from "./OtpBanner";
import { SafeMailBody } from "./SafeMailBody";
import { AttachmentList } from "./AttachmentList";
import { MessageLifecycle } from "./MessageLifecycle";
import { RemoteDeletion } from "./RemoteDeletion";
import { MessageLabels } from "./MessageLabels";
import { MessageFolder } from "./MessageFolder";
import type { AgentDispatchPrefill } from "./agent-hub-model";

export function MessageDetail({ mailboxId, id, onStateChanged, onRemoved, onCompose, onLabelsChanged, onForwardToAgent }: {
  mailboxId: string; id: string; onStateChanged: (state: MessageState) => void; onRemoved: () => void; onCompose: Compose;
  onLabelsChanged?: () => void;
  onForwardToAgent?: (prefill: AgentDispatchPrefill) => void;
}) {
  const [message, setMessage] = useState<Message | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const busy = useRef(false);
  const path = `/mailboxes/${mailboxId}/messages/${id}`;

  useEffect(() => {
    const controller = new AbortController();
    active.current = true;
    api<{ message: Message }>(path, "GET", undefined, undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setMessage(value.message); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => { controller.abort(); active.current = false; };
  }, [path, readAttempt]);

  async function patch(fields: Partial<Omit<MessageState, "id">>) {
    if (busy.current) return;
    busy.current = true; setPending(true); setError("");
    try {
      const result = await api<{ state: MessageState }>(path, "PATCH", fields);
      if (active.current) { setMessage((old) => old ? { ...old, ...result.state } : old); onStateChanged(result.state); }
    } catch (failure) { if (active.current) setError(errorMessage(failure)); }
    finally { busy.current = false; if (active.current) setPending(false); }
  }

  return <article className="message-detail" aria-label="邮件详情">
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {!message && error && <Button type="button" variant="quiet" onClick={() => {
      setError(""); setReadAttempt(attempt => attempt + 1);
    }} wrap>重新读取邮件</Button>}
    {!message && !error && <Notice role="status" tone="info">读取邮件…</Notice>}
    {message && <>
      <MessageHeader {...message} />
      <div className="row letter-actions">
        <div className="letter-primary-actions">
          <Button disabled={!message.replyAddress} onClick={() => onCompose(mailboxId, message)} variant="secondary" compact wrap>
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 17 4 12l5-5M4 12h11a5 5 0 0 1 5 5v2" /></svg>
            回复
          </Button>
          {onForwardToAgent && (
            <Button
              type="button"
              variant="secondary"
              compact
              wrap
              onClick={() => {
                const body = message.textBody?.trim()
                  || message.htmlBody?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
                  || "";
                onForwardToAgent({
                  subject: `转交处理：${message.subject || "邮件"}`,
                  text: `请处理以下来信并回复结果：\n\n发件人：${message.sender}\n主题：${message.subject || "（无主题）"}\n\n${body}`.slice(0, 5800),
                });
              }}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8V4H8M4 10h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM9 15h.01M15 15h.01" /></svg>
              转给 Agent
            </Button>
          )}
        </div>
        <div className="letter-icon-actions">
          <Button disabled={pending} onClick={() => patch({ isRead: !message.isRead })} variant="quiet" compact className="inbox-icon-btn"
            aria-label={message.isRead ? "标为未读" : "标为已读"} title={message.isRead ? "标为未读" : "标为已读"}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16v12H4zM4 7l8 6 8-6" /></svg>
          </Button>
          <Button disabled={pending} onClick={() => patch({ starred: !message.starred })} variant="quiet" compact className="inbox-icon-btn"
            aria-label={message.starred ? "取消星标" : "加星标"} title={message.starred ? "取消星标" : "加星标"} aria-pressed={message.starred}>
            <Icon name="star" />
          </Button>
          <Button disabled={pending} onClick={() => patch({ archived: !message.archived })} variant="quiet" compact className="inbox-icon-btn"
            aria-label={message.archived ? "移回收件箱" : "归档"} title={message.archived ? "移回收件箱" : "归档"}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18v4H3zM5 10v10h14V10M10 14h4" /></svg>
          </Button>
          <Button aria-expanded={organizing} onClick={() => setOrganizing(value => !value)} variant="quiet" compact className="inbox-icon-btn"
            aria-label="整理邮件" title="标签与文件夹">
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
          </Button>
        </div>
      </div>
      <div hidden={!organizing} className="letter-filing">
        <MessageLabels key={`labels-${path}`} path={path} id={id} onChanged={onLabelsChanged} />
        <MessageFolder key={`folder-${path}`} path={path} id={id} onChanged={onLabelsChanged} />
      </div>
      <OtpBanner code={message.otpCode} />
      <SafeMailBody key={path} subject={message.subject} text={message.textBody} html={message.htmlBody} sender={message.sender} replyAddress={message.replyAddress} attachmentFilenames={message.attachments.map(a => a.filename)} />
      <AttachmentList key={`attachments-${path}`} path={path} items={message.attachments} truncated={message.attachmentsTruncated} />
      <MessageLifecycle key={`lifecycle-${path}`} path={path} id={id} trashed={message.trashedAt !== null} onRemoved={onRemoved} />
      <RemoteDeletion key={`remote-${path}`} path={path} id={id} address={message.recipient} available={message.remoteDeleteAvailable} />
    </>}
  </article>;
}
