import { Button, Notice } from "@neuro/ui";
import { useState } from "react";
import { api, ApiError, dateText, errorMessage } from "./api";
import { addressText } from "./compose-recipients";
import type { CloudDraft } from "./cloud-drafts";
import { sendState, type Outgoing } from "./outgoing";
import { jobState, type SendJob } from "./send-jobs";
import { useConfirmation } from "./Confirmation";

export interface OutgoingSource {
  kind: "platform" | "normal";
  accountId?: string;
  label: string;
}

export interface DraftOpenIntent {
  nonce: string;
  kind: "platform" | "normal";
  draftId: string;
  accountId?: string;
}

export function DraftDetailPane({
  draft,
  source,
  pending,
  onEdit,
  onDelete,
}: {
  draft: CloudDraft;
  source: OutgoingSource;
  pending: boolean;
  onEdit(): void;
  onDelete(): void;
}) {
  const to = addressText(draft.to);
  return (
    <article className="message-detail" aria-label="草稿详情">
      <header className="letter-header">
        <h3>{draft.subject || "（无主题）"}</h3>
        <div className="letter-byline">
          <div className="letter-byline-meta">
            <div className="letter-sender-line">
              <strong>{source.label}</strong>
              {to && <span className="letter-sender-email">→ {to}</span>}
            </div>
            <div className="letter-recipient-line">
              <small>{draft.state === "submitted" ? "已提交发送" : "云端草稿"} · 版本 {draft.revision}</small>
            </div>
          </div>
          <small>{dateText(draft.updatedAt)}</small>
        </div>
      </header>
      <div className="row letter-actions">
        <Button type="button" variant="primary" compact disabled={pending} onClick={onEdit}>继续编辑</Button>
        <Button type="button" variant="quiet" compact disabled={pending} className="inbox-icon-btn inbox-icon-danger" onClick={onDelete}>删除草稿</Button>
      </div>
      {!!draft.cc?.length && <p className="outgoing-meta-line">抄送：{draft.cc.join(", ")}</p>}
      {!!draft.bcc?.length && <p className="outgoing-meta-line">密送：{draft.bcc.join(", ")}</p>}
      {!!draft.attachments?.length && (
        <ul className="outgoing-attach-list" aria-label="草稿附件">
          {draft.attachments.map(file => <li key={file.id}>{file.filename} · {file.size} 字节</li>)}
        </ul>
      )}
      <pre data-testid="mail-body" className="outgoing-body-pre">{draft.text || "（暂无正文）"}</pre>
    </article>
  );
}

export function SentDetailPane({ item, source }: { item: Outgoing; source: OutgoingSource }) {
  const subject = item.contentPurgedAt !== null ? "发送内容已清除" : (item.subject || "（无主题）");
  return (
    <article className="message-detail" aria-label="发送详情">
      <header className="letter-header">
        <h3>{subject}</h3>
        <div className="letter-byline">
          <div className="letter-byline-meta">
            <div className="letter-sender-line">
              <strong>{item.from || source.label}</strong>
              <span className="letter-sender-email">→ {addressText(item.to)}</span>
            </div>
            <div className="letter-recipient-line">
              <small>{sendState(item.state)}{item.error ? ` · ${item.error}` : ""}</small>
            </div>
          </div>
          <small>{dateText(item.createdAt)}</small>
        </div>
      </header>
      {!!item.cc?.length && <p className="outgoing-meta-line">抄送：{item.cc.join(", ")}</p>}
      {!!item.bcc?.length && <p className="outgoing-meta-line">密送：{item.bcc.join(", ")}</p>}
      {!!item.attachments?.length && (
        <ul className="outgoing-attach-list" aria-label="已提交附件">
          {item.attachments.map(file => <li key={file.id}>{file.filename} · {file.size} 字节</li>)}
        </ul>
      )}
      {item.contentPurgedAt !== null && (
        <Notice role="status" tone="info">发送内容已按策略清除 · {dateText(item.contentPurgedAt)}</Notice>
      )}
      <pre data-testid="mail-body" className="outgoing-body-pre">{item.text || "（无正文内容）"}</pre>
      <p className="outgoing-key-line">幂等键：<code>{item.requestKey}</code></p>
    </article>
  );
}

interface QueueOp { id: string; kind: "cancel" | "retry"; key: string; revision: number; uncertain: boolean; basePath: string }

export function QueueDetailPane({
  job,
  basePath,
  onUpdated,
}: {
  job: SendJob;
  basePath: string;
  onUpdated(next: SendJob): void;
}) {
  const [op, setOp] = useState<QueueOp | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const confirm = useConfirmation([basePath, job.id, job.revision]);

  async function act(kind: "cancel" | "retry") {
    if (pending) return;
    if (!op && !(await confirm(kind === "cancel" ? "取消这个尚未预约发送的任务？已消费的草稿不会恢复。" : "确认只重试尚未建立发送预约的准备步骤？"))) {
      return;
    }
    const current: QueueOp = op ?? { id: job.id, kind, key: crypto.randomUUID(), revision: job.revision, uncertain: false, basePath };
    setOp(current);
    setPending(true);
    setError("");
    try {
      const res = await api<{ job: SendJob }>(
        `${current.basePath}/${current.id}/${current.kind}`,
        "POST",
        { expectedRevision: current.revision },
        { "idempotency-key": current.key },
      );
      setOp(null);
      onUpdated(res.job);
    } catch (failure) {
      setError(errorMessage(failure));
      if (!current.uncertain && failure instanceof ApiError && failure.status < 500) {
        setOp(null);
        try {
          const fresh = await api<{ job: SendJob }>(`${current.basePath}/${current.id}`);
          onUpdated(fresh.job);
        } catch {
          // Keep actionable error visible.
        }
      } else {
        setOp({ ...current, uncertain: true });
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <article className="message-detail" aria-label="任务详情">
      <header className="letter-header">
        <h3>{job.subject || "任务内容已清除"}</h3>
        <div className="letter-byline">
          <div className="letter-byline-meta">
            <div className="letter-sender-line">
              <strong>{jobState(job.state)}</strong>
              <span className="letter-sender-email">准备 {job.attempts}/5</span>
            </div>
            <div className="letter-recipient-line">
              <small>计划：{dateText(job.dueAt)} · 截止：{dateText(job.deadlineAt)}</small>
            </div>
          </div>
          <small>{dateText(job.updatedAt)}</small>
        </div>
      </header>
      <div className="row letter-actions">
        {job.cancellable && <Button type="button" variant="danger" compact disabled={pending || Boolean(op?.uncertain)} onClick={() => void act("cancel")}>取消排队</Button>}
        {job.retrySafe && <Button type="button" variant="secondary" compact disabled={pending || Boolean(op?.uncertain)} onClick={() => void act("retry")}>重试准备</Button>}
        {op?.uncertain && <Button type="button" variant="secondary" compact disabled={pending} onClick={() => void act(op.kind)}>核对原队列操作</Button>}
      </div>
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {job.content && <>
        <p className="outgoing-meta-line">收件：{addressText(job.content.to)}</p>
        {!!job.content.cc.length && <p className="outgoing-meta-line">抄送：{job.content.cc.join(", ")}</p>}
        {!!job.content.bcc.length && <p className="outgoing-meta-line">密送：{job.content.bcc.join(", ")}</p>}
        {!!job.content.attachments.length && (
          <ul className="outgoing-attach-list">
            {job.content.attachments.map(file => <li key={file.id}>{file.filename} · {file.size} 字节</li>)}
          </ul>
        )}
        <pre data-testid="mail-body" className="outgoing-body-pre">{job.content.text}</pre>
      </>}
      {job.error && <Notice role="status" tone="danger">状态码：{job.error}</Notice>}
      <p className="outgoing-key-line">原入队键：<code>{job.requestKey}</code></p>
    </article>
  );
}
