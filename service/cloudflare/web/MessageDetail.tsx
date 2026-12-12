import { Button, Notice } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, type Compose, type Message, type MessageState } from "./api";
import { MessageHeader } from './MessageHeader';
import { SafeMailBody } from "./SafeMailBody";
import { AttachmentList } from "./AttachmentList";
import { MessageLifecycle } from "./MessageLifecycle";
import { RemoteDeletion } from "./RemoteDeletion";
import { MessageLabels } from "./MessageLabels";
import { MessageFolder } from "./MessageFolder";

export function MessageDetail({ mailboxId, id, onStateChanged, onRemoved, onCompose, onLabelsChanged }: {
  mailboxId: string; id: string; onStateChanged: (state: MessageState) => void; onRemoved: () => void; onCompose: Compose;
  onLabelsChanged?: () => void;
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
        <Button disabled={!message.replyAddress} onClick={() => onCompose(mailboxId, message)} variant="quiet" wrap>回复</Button>
        <Button disabled={pending} onClick={() => patch({ isRead: !message.isRead })} variant="quiet" wrap>{message.isRead ? "标为未读" : "标为已读"}</Button>
        <Button disabled={pending} onClick={() => patch({ starred: !message.starred })} variant="quiet" wrap>{message.starred ? "取消星标" : "加星标"}</Button>
        <Button disabled={pending} onClick={() => patch({ archived: !message.archived })} variant="quiet" wrap>{message.archived ? "移回收件箱" : "归档"}</Button>
        <Button aria-expanded={organizing} onClick={() => setOrganizing(value => !value)} variant="quiet" wrap>整理邮件</Button>
      </div>
      <div hidden={!organizing} className="letter-filing">
        <MessageLabels key={`labels-${path}`} path={path} id={id} onChanged={onLabelsChanged} />
        <MessageFolder key={`folder-${path}`} path={path} id={id} onChanged={onLabelsChanged} />
      </div>
      <SafeMailBody key={path} subject={message.subject} text={message.textBody} html={message.htmlBody} sender={message.sender} replyAddress={message.replyAddress} attachmentFilenames={message.attachments.map(a => a.filename)} />
      <AttachmentList key={`attachments-${path}`} path={path} items={message.attachments} truncated={message.attachmentsTruncated} />
      <MessageLifecycle key={`lifecycle-${path}`} path={path} id={id} trashed={message.trashedAt !== null} onRemoved={onRemoved} />
      <RemoteDeletion key={`remote-${path}`} path={path} id={id} address={message.recipient} available={message.remoteDeleteAvailable} />
    </>}
  </article>;
}
