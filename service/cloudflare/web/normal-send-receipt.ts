import { parseRecipients } from "../src/outgoing-recipients";
import { HttpError } from "../src/http";
import { addressText } from "./compose-recipients";
import type { ComposeDraft } from "./cloud-drafts";
import type { NormalAccount } from "./normal-accounts";
import type { Outgoing } from "./outgoing";
import { OUTBOX_MAX_FILES, type OutboxAttachment } from "./outbox-attachments";
import type { SendJob } from "./send-jobs";

export interface PersonalOutgoing extends Omit<Outgoing, "mailboxId" | "threading"> {
  accountId: string;
  accountRevision: number;
  smtpRevision: number;
  replyToMessageId?: string;
  delivery: "unconfirmed";
  retrySafe: false;
}
export interface Attempt {
  accountId: string; from: string; key: string; body: Record<string, unknown>;
  maySubmit: boolean; kind: "direct" | "job";
}

export const receiptMismatch = "发送回执不匹配，请核对原操作，不要重复发送。";

// Both the initial response and a subsequent GET must identify the original operation.
export function matchesAttempt(current: Attempt, value: PersonalOutgoing | SendJob, previous?: PersonalOutgoing | SendJob | null) {
  if (!value || typeof value.id !== "string" || !value.id || value.requestKey !== current.key
    || value.accountId !== current.accountId || value.accountRevision !== current.body.expectedRevision
    || value.smtpRevision !== current.body.smtpRevision || (previous && previous.id !== value.id)) return false;
  if (previous && ["accepted", "rejected", "cancelled"].includes(previous.state) && previous.state !== value.state) return false;
  if (current.kind === "job") {
    return "outgoingId" in value && Number.isSafeInteger(value.revision) && value.revision >= 1
      && (!previous || !("revision" in previous) || value.revision >= previous.revision)
      && ["queued", "preparing", "cancelled", "failed", "pending", "accepted", "rejected", "unknown"].includes(value.state)
      && (value.state !== "rejected" || (typeof value.outgoingId === "string" && !!value.outgoingId
        && value.retrySafe === false && value.cancellable === false));
  }
  return "from" in value && (value.from === current.from || (value.from === "" && Number.isSafeInteger(value.contentPurgedAt)))
    && value.delivery === "unconfirmed" && value.retrySafe === false
    && ["pending", "accepted", "rejected", "unknown"].includes(value.state);
}

export function canRestore(row: PersonalOutgoing, account: NormalAccount) {
  return row?.state === "rejected" && row.contentPurgedAt === null && row.accountId === account.id
    && row.accountRevision === account.revision && row.from === account.emailAddress
    && row.delivery === "unconfirmed" && row.retrySafe === false && typeof row.requestKey === "string"
    && /^[a-zA-Z0-9_-]{16,128}$/.test(row.requestKey) && typeof row.id === "string" && !!row.id;
}

function validAttachment(item: OutboxAttachment) {
  return item && typeof item.id === "string" && /^[a-f0-9-]{36}$/.test(item.id)
    && typeof item.version === "string" && /^[a-f0-9]{64}$/.test(item.version)
    && typeof item.filename === "string" && !!item.filename && Number.isSafeInteger(item.size)
    && item.size > 0 && Number.isSafeInteger(item.expiresAt);
}

// Re-read the detail rather than trusting list data, which can be stale or redacted.
export function rejectedCopy(row: PersonalOutgoing, detail: PersonalOutgoing, account: NormalAccount): ComposeDraft | null {
  if (!canRestore(row, account) || !canRestore(detail, account) || detail.id !== row.id || detail.requestKey !== row.requestKey
    || detail.smtpRevision !== row.smtpRevision || detail.subject !== row.subject || typeof detail.subject !== "string"
    || !detail.subject.trim() || detail.subject.length > 200 || /[\x00-\x1f\x7f]/.test(detail.subject)
    || typeof detail.text !== "string" || !detail.text.trim() || detail.text.length > 6000 || detail.text.includes("\0")
    || detail.replyToMessageId !== row.replyToMessageId
    || (detail.replyToMessageId !== undefined && (typeof detail.replyToMessageId !== "string" || !/^[a-f0-9-]{36}$/.test(detail.replyToMessageId)))) return null;
  const { to, cc, bcc, attachments = [] } = detail;
  if (!Array.isArray(cc) || !Array.isArray(bcc) || !Array.isArray(attachments)
    || attachments.length > OUTBOX_MAX_FILES || !attachments.every(validAttachment)
    || JSON.stringify([to, cc, bcc, attachments]) !== JSON.stringify([row.to, row.cc, row.bcc, row.attachments ?? []])) return null;
  let recipients;
  try { recipients = parseRecipients({ to, cc, bcc }); }
  catch (failure) {
    if (failure instanceof HttpError) return null;
    throw failure;
  }
  return { mailboxId: "", normalAccountId: account.id, accountRevision: account.revision,
    to: addressText(recipients.to), cc: addressText(recipients.cc), bcc: addressText(recipients.bcc),
    subject: detail.subject, text: detail.text, replyToMessageId: detail.replyToMessageId, attachments };
}

export function rejectionReason(code: string | null) {
  switch (code) {
    case "smtp_recipient_rejected": return "请检查收件、抄送和密送地址。";
    case "smtp_message_rejected": return "请检查正文和附件，或联系邮箱服务商。";
    case "smtp_auth_failed": case "smtp_sender_rejected": return "请保存草稿后检查发信账号和授权。";
    default: return "请先保存草稿，再检查发信设置。";
  }
}
