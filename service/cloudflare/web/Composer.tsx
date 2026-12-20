import { Button, Checkbox, Input, Notice, Select, Textarea } from "@neuro/ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { api, ApiError, errorMessage, type ComposeRequest, type Mailbox, type Page } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { sendState, type Outgoing } from "./outgoing";
import { mailboxExpired, useMailboxExpiry } from "./mailbox-expiry";
import { draftFields, emptyDraft, type ComposeDraft } from "./cloud-drafts";
import { useCloudDraft } from "./useCloudDraft";
import { ContactPicker } from "./ContactPicker";
import { ComposeRecipients } from "./ComposeRecipients";
import { hasMultipleRecipients } from "./compose-recipients";
import { OutboxAttachments } from "./OutboxAttachments";
import { outboxRefs } from "./outbox-attachments";
import { SendSchedule, scheduledValue, preventImplicitSend, type SendMode } from "./SendSchedule";
import { jobState, type SendJob } from "./send-jobs";
import { useConfirmation } from "./Confirmation";
import { UndoSendBanner } from "./UndoSendBanner";
import { RichComposeToolbar } from "./RichComposeToolbar";
import { ComposeInlineAiHelper } from "./ComposeInlineAiHelper";
import { ComposeActionBar } from "./ComposeActionBar";
import type { ComposeDockMeta } from "./ComposeDock";
import type { DraftOpenIntent } from "./InboxOutgoingDetail";

interface Provider { id: string; capabilities: { send: boolean; replyHeaders: boolean; multipleRecipients: boolean; attachmentSend: boolean } }
interface Attempt { key: string; draft: ComposeDraft; uncertain: boolean; scheduledAt?: number | null; cloud?: { draftId: string; draftRevision: number } }

export function Composer({
  visible,
  request,
  externalAccounts = [],
  canSwitchExternal = true,
  onSwitchExternal,
  openDraft,
  onMetaChange,
  onOutgoingChanged,
}: {
  visible: boolean;
  request: ComposeRequest | null;
  externalAccounts?: readonly NormalAccount[];
  canSwitchExternal?: boolean;
  onSwitchExternal?: (accountId: string) => void;
  openDraft?: DraftOpenIntent | null;
  onMetaChange?: (meta: ComposeDockMeta) => void;
  onOutgoingChanged?: () => void;
}) {
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [draft, setDraft] = useState<ComposeDraft>(emptyDraft);
  const [newConfirmed, setNewConfirmed] = useState(false);
  const [result, setResult] = useState<Outgoing | null>(null);
  const [job, setJob] = useState<SendJob | null>(null);
  const [mode, setMode] = useState<SendMode>("direct"), [scheduleTime, setScheduleTime] = useState("");
  const [replyIdentityUnlocked, setReplyIdentityUnlocked] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [uploadLocked, setUploadLocked] = useState(false), [assetsReady, setAssetsReady] = useState(true);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);

  const uploadBusy = useRef(false);
  const attempt = useRef<Attempt | null>(null);
  const busy = useRef(false);
  const active = useRef(false);
  const consumedRequest = useRef("");
  const consumedDraft = useRef("");
  const ids = useId();

  const usableBoxes = useMemo(
    () => boxes.filter(box => box.status === "active" && !mailboxExpired(box) && !box.disabled && box.releasedAt === null),
    [boxes],
  );
  const defaultMailboxId = useMemo(() => {
    const sendable = usableBoxes.find(box => providers.find(p => p.id === box.providerId)?.capabilities.send);
    return (sendable ?? usableBoxes[0])?.id ?? "";
  }, [usableBoxes, providers]);

  const createEmpty = useCallback(
    (): ComposeDraft => ({ ...emptyDraft(), mailboxId: defaultMailboxId }),
    [defaultMailboxId],
  );

  const cloud = useCloudDraft(draft, (next, reason) => {
    if (reason !== "save") { setReplyIdentityUnlocked(false); setMode("direct"); setScheduleTime(""); setJob(null); }
    if (JSON.stringify(outboxRefs(next.attachments)) !== JSON.stringify(outboxRefs(draft.attachments))) setAssetsReady(!next.attachments?.length);
    setDraft(next); setResult(null); setError("");
    if (reason === "save" || reason === "remove") onOutgoingChanged?.();
  }, !!attempt.current || uploadLocked, {
    createEmpty,
    replacementIdentity: request?.nonce ?? openDraft?.nonce,
    dispatched: !!attempt.current && (result?.state === "accepted" || !!job && job.state !== "cancelled"),
  });
  useMailboxExpiry(boxes);

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!visible) return;
    let current = true;
    Promise.all([api<Page<Mailbox>>("/mailboxes?limit=100"), api<{ items: Provider[] }>("/providers")])
      .then(([mail, catalog]) => {
        if (!current) return;
        setBoxes(mail.items); setProviders(catalog.items);
      }).catch(failure => { if (current) setError(errorMessage(failure)); });
    return () => { current = false; };
  }, [visible, request?.nonce, openDraft?.nonce]);

  useEffect(() => {
    if (!defaultMailboxId || draft.mailboxId || attempt.current || cloud.saved) return;
    setDraft(old => (old.mailboxId ? old : { ...old, mailboxId: defaultMailboxId }));
  }, [defaultMailboxId, draft.mailboxId, cloud.saved]);

  useEffect(() => {
    if (!request || request.nonce === consumedRequest.current) return;
    consumedRequest.current = request.nonce;
    if (attempt.current || cloud.busy.current || uploadBusy.current) { setError("请先处理当前发送、上传或草稿保存，再新建另一封邮件。"); return; }
    let current = true;
    void (async () => {
      if (!await cloud.canReplace() || !current || !active.current || consumedRequest.current !== request.nonce
        || attempt.current || busy.current || cloud.busy.current || uploadBusy.current) return;
      cloud.reset();
      setDraft({
        mailboxId: request.mailboxId || defaultMailboxId,
        to: request.message?.replyAddress ?? "",
        text: "",
        subject: request.message ? (/^re:/i.test(request.message.subject) ? request.message.subject : `Re: ${request.message.subject}`).slice(0, 200) : "",
        ...(request.message ? { replyToMessageId: request.message.id } : {}),
      });
      setError(""); setMode("direct"); setScheduleTime(""); setJob(null); setReplyIdentityUnlocked(false);
    })();
    return () => { current = false; };
  }, [request, defaultMailboxId]);

  useEffect(() => {
    if (!openDraft || openDraft.kind !== "platform" || openDraft.nonce === consumedDraft.current) return;
    consumedDraft.current = openDraft.nonce;
    void cloud.open(openDraft.draftId);
  }, [openDraft]);

  useEffect(() => {
    if (!visible || !onMetaChange) return;
    const prefix = draft.replyToMessageId ? "回复" : "新邮件";
    const title = draft.subject.trim() ? `${draft.replyToMessageId ? "回复 · " : ""}${draft.subject.trim()}` : prefix;
    const pill = cloud.saved
      ? { text: cloud.saved.state === "submitted" ? "已提交" : cloud.dirty ? "未保存" : `云端 v${cloud.saved.revision}`, tone: (cloud.dirty ? "dirty" : "saved") as "dirty" | "saved" }
      : cloud.dirty ? { text: "未保存", tone: "dirty" as const } : null;
    onMetaChange({ title, pill });
  }, [visible, draft.subject, draft.replyToMessageId, cloud.saved, cloud.dirty, onMetaChange]);

  const confirm = useConfirmation([draft.mailboxId, draft.replyToMessageId, visible]);

  const selected = boxes.find(box => box.id === draft.mailboxId);
  const capability = providers.find(provider => provider.id === selected?.providerId)?.capabilities;
  const usable = selected?.status === "active" && !mailboxExpired(selected) && !selected.disabled && selected.releasedAt === null;
  const locked = !!attempt.current || cloud.saved?.state === "submitted";
  const recipientsSupported = !hasMultipleRecipients(draft) || !!capability?.multipleRecipients;
  const filesSupported = !draft.attachments?.length || !!capability?.attachmentSend;

  function update(fields: Partial<ComposeDraft>) { setDraft(old => ({ ...old, ...fields })); }

  async function newDraft() {
    const held = attempt.current;
    if (busy.current || cloud.busy.current || uploadBusy.current || (uncertain && !newConfirmed)) return;
    if (!held && !await cloud.canReplace()) return;
    if (!active.current || busy.current || cloud.busy.current || uploadBusy.current || attempt.current !== held) return;
    cloud.reset();
    attempt.current = null; setDraft(createEmpty()); setAssetsReady(true); setResult(null); setUncertain(false);
    setJob(null); setMode("direct"); setScheduleTime(""); setReplyIdentityUnlocked(false);
    setNewConfirmed(false); setError(""); setAttachOpen(false); setScheduleOpen(false); setAiOpen(false); setFormatOpen(false);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy.current || cloud.busy.current || uploadBusy.current || (!attempt.current && (cloud.saved?.state === "submitted" || !capability?.send || !usable || !recipientsSupported || !filesSupported || !assetsReady))) return;
    if (!attempt.current && cloud.saved && cloud.dirty) { setError("请先保存草稿更改后再发送。"); return; }
    let scheduledAt: number | null | undefined;
    if (!attempt.current) {
      try { scheduledAt = scheduledValue(mode, scheduleTime); }
      catch (failure) { setError(failure instanceof Error ? failure.message : "计划时间无效"); return; }
    }
    const current: Attempt = attempt.current ?? {
      key: crypto.randomUUID(), draft: { ...draft }, uncertain: false, scheduledAt,
      ...(cloud.saved ? { cloud: { draftId: cloud.saved.id, draftRevision: cloud.saved.revision } } : {}),
    };
    const { mailboxId, ...body } = draftFields(current.draft);
    const payload = { ...body, ...current.cloud, scheduledAt: current.scheduledAt };
    if (!attempt.current && !cloud.preflight(payload)) return;
    attempt.current = current;
    busy.current = true; setPending(true); setError("");
    try {
      if (current.scheduledAt !== undefined) {
        const value = await api<{ job: SendJob }>(`/mailboxes/${mailboxId}/send-jobs`, "POST", payload, { "idempotency-key": current.key });
        if (active.current) {
          current.uncertain = false; setJob(value.job); setUncertain(false);
          if (current.cloud) cloud.submitted(null);
          onOutgoingChanged?.();
        }
      } else {
        const value = await api<{ outgoing: Outgoing }>(`/mailboxes/${mailboxId}/outgoing`, "POST", payload, { "idempotency-key": current.key });
        if (active.current) {
          current.uncertain = value.outgoing.state === "pending" || value.outgoing.state === "unknown";
          setResult(value.outgoing); setUncertain(current.uncertain);
          if (current.cloud) cloud.submitted(value.outgoing.id);
          onOutgoingChanged?.();
        }
      }
    } catch (failure) {
      if (active.current) {
        setError(errorMessage(failure));
        if (!current.uncertain && failure instanceof ApiError && failure.status < 500) attempt.current = null;
        else { current.uncertain = true; setUncertain(true); }
      }
    } finally { busy.current = false; if (active.current) setPending(false); }
  }

  function handleFromChange(raw: string) {
    if (raw.startsWith("normal:")) {
      const accountId = raw.slice("normal:".length);
      if (canSwitchExternal) onSwitchExternal?.(accountId);
      return;
    }
    update({ mailboxId: raw, replyToMessageId: undefined });
  }

  const editingLocked = locked || pending || cloud.pending || uploadLocked;
  const sendDisabled = pending || cloud.pending || uploadLocked
    || (!locked && (!capability?.send || !usable || !recipientsSupported || !filesSupported || !assetsReady))
    || (locked && (!uncertain || !attempt.current));
  const sendLabel = uncertain ? "检查本次发送结果"
    : mode === "direct" ? "发送"
      : mode === "scheduled" ? "定时发送"
        : mode === "queued" ? "加入队列"
          : "延时发送";
  const sendAriaLabel = uncertain ? "检查本次发送结果"
    : mode === "direct" ? "发送"
      : mode === "scheduled" ? "确认定时发送"
        : "确认加入队列";
  const activeExternal = externalAccounts.filter(acc => !acc.deleted);

  return (
    <section className="compose-pane" aria-label="写信">
      <form className="compose-form" onSubmit={send} onKeyDown={preventImplicitSend}>
        <div className="compose-scroll">
          <div className="compose-hdr-row">
            <label className="compose-hdr-lbl" htmlFor={`${ids}-from`}>发件</label>
            <Select
              id={`${ids}-from`}
              aria-label="发件邮箱"
              className="compose-hdr-select"
              value={draft.mailboxId}
              disabled={editingLocked || (!!draft.replyToMessageId && !replyIdentityUnlocked)}
              onChange={event => handleFromChange(event.target.value)}
              required
            >
              <option value="">选择发件邮箱</option>
              <optgroup label="平台邮箱">
                {usableBoxes.map(box => (
                  <option key={box.id} value={box.id}>{box.address} · {box.providerId}</option>
                ))}
              </optgroup>
              {activeExternal.length > 0 && canSwitchExternal && onSwitchExternal && (
                <optgroup label="外部邮箱 (SMTP)">
                  {activeExternal.map(acc => (
                    <option key={acc.id} value={`normal:${acc.id}`}>{acc.emailAddress}</option>
                  ))}
                </optgroup>
              )}
            </Select>
            {draft.replyToMessageId && !replyIdentityUnlocked && (
              <Button
                type="button"
                variant="quiet"
                compact
                disabled={editingLocked}
                className="compose-reply-lock"
                title="已锁定原收件邮箱，点击可解锁切换"
                onClick={async () => {
                  if (await confirm("解锁并更换发件邮箱将解除与原邮件的回复关联，确认继续？")) setReplyIdentityUnlocked(true);
                }}
              >
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
                原信回复
              </Button>
            )}
          </div>

          <ComposeRecipients
            ids={ids}
            value={draft}
            disabled={editingLocked}
            onChange={update}
            contactTrigger={
              <Button
                type="button"
                variant="quiet"
                compact
                className="compose-hdr-link"
                aria-pressed={contactsOpen}
                disabled={editingLocked}
                onClick={() => setContactsOpen(old => !old)}
              >
                通讯录
              </Button>
            }
          />

          <ContactPicker
            visible={visible}
            disabled={editingLocked}
            open={contactsOpen}
            onOpenChange={setContactsOpen}
            onPick={(address, target, append) => {
              if (busy.current || cloud.busy.current || uploadBusy.current || attempt.current || cloud.saved?.state === "submitted") return;
              update({ [target]: append && draft[target] ? `${draft[target]}, ${address}` : address });
            }}
          />

          <div className="compose-hdr-row">
            <label className="compose-hdr-lbl" htmlFor={`${ids}-subject`}>主题</label>
            <Input
              id={`${ids}-subject`}
              aria-label="邮件主题"
              className="compose-hdr-input compose-subject-input"
              value={draft.subject}
              maxLength={200}
              required
              disabled={editingLocked}
              placeholder="邮件主题"
              onChange={event => update({ subject: event.target.value })}
            />
          </div>

          {selected && !capability?.send && <div className="compose-inline-notice"><Notice role="status" tone="info">此邮箱尚未启用发送</Notice></div>}
          {selected && mailboxExpired(selected) && <div className="compose-inline-notice"><Notice role="status" tone="info">平台访问已到期；仍可核对原发送结果</Notice></div>}
          {selected && !recipientsSupported && <div className="compose-inline-notice"><Notice role="status" tone="info">此通道仅支持单个收件地址，不支持抄送或密送。</Notice></div>}

          <Textarea
            id={`${ids}-text`}
            aria-label="纯文本正文"
            className="compose-editor-textarea"
            value={draft.text}
            maxLength={6000}
            required
            disabled={editingLocked}
            placeholder="输入正文…"
            onChange={event => update({ text: event.target.value })}
          />

          <div className="compose-drawer" hidden={!attachOpen && !(draft.attachments?.length)}>
            <OutboxAttachments
              value={draft.attachments ?? []}
              disabled={locked || pending || cloud.pending}
              supported={!!capability?.attachmentSend}
              onChange={attachments => { setAssetsReady(!attachments.length); update({ attachments }); }}
              onReady={setAssetsReady}
              onLock={value => { uploadBusy.current = value; setUploadLocked(value); }}
            />
          </div>

          <div className="compose-drawer" hidden={!scheduleOpen}>
            <SendSchedule
              compact
              mode={mode}
              time={scheduleTime}
              disabled={editingLocked}
              onChange={(next, time) => { setMode(next); setScheduleTime(time); }}
            />
          </div>

          <div className="compose-drawer" hidden={!aiOpen}>
            <ComposeInlineAiHelper inline draft={draft} disabled={editingLocked} onApplyPolished={nextText => update({ text: nextText })} />
          </div>

          <div className="compose-drawer" hidden={!formatOpen}>
            <RichComposeToolbar inline text={draft.text} disabled={editingLocked} onUpdateText={nextText => update({ text: nextText })} />
          </div>

          {(cloud.saved || cloud.error || cloud.issue || error || result || job || uncertain || attempt.current) && (
            <div className="compose-feedback">
              {cloud.saved && (
                <div className="row compose-feedback-row">
                  <Notice role="status" tone="info">
                    {cloud.saved.state === "submitted" ? "此草稿已提交发送" : cloud.dirty ? "有未保存修改" : `已保存到云端 · 版本 ${cloud.saved.revision}`}
                  </Notice>
                  <Button type="button" variant="quiet" compact disabled={pending || cloud.pending || uploadLocked || !!attempt.current} onClick={() => void cloud.check()}>核对云端版本</Button>
                </div>
              )}
              {!cloud.saved && cloud.error && (
                <div className="row compose-feedback-row">
                  <Notice role="alert" tone="danger">{cloud.error}</Notice>
                  <Button type="button" variant="quiet" compact disabled={pending || cloud.pending || uploadLocked || !!attempt.current} onClick={() => void cloud.check()}>核对云端版本</Button>
                </div>
              )}
              {cloud.saved && cloud.error && <Notice role="alert" tone="danger">{cloud.error}</Notice>}
              {cloud.issue && <Notice role="alert" tone="danger">{cloud.issue}</Notice>}
              {error && <Notice role="alert" tone="danger">{error}</Notice>}
              {result && <Notice role="status" tone="info">{sendState(result.state)}</Notice>}
              {job && <Notice role="status" tone="info">{job.state === "cancelled" ? "已撤回，内容保留在编辑器中。" : jobState(job.state)}</Notice>}
              <UndoSendBanner
                key={job?.id}
                job={job}
                basePath="/send-jobs"
                onUndone={cancelled => {
                  const held = attempt.current;
                  if (!held || held.key !== cancelled.requestKey || held.draft.mailboxId !== cancelled.mailboxId) return;
                  cloud.reset(); setError(""); setNewConfirmed(false);
                  attempt.current = null; setJob(cancelled); setUncertain(false);
                  setDraft(held.draft); onOutgoingChanged?.();
                }}
                onStatusError={setError}
              />
              {uncertain && !result && <Notice role="status" tone="info">发送结果待确认，请勿重复发送</Notice>}
              {attempt.current && (
                <p className="outgoing-key-line">幂等键：<code data-testid="send-attempt-key">{attempt.current.key}</code></p>
              )}
              {uncertain && (
                <Checkbox
                  checked={newConfirmed}
                  onChange={event => setNewConfirmed(event.target.checked)}
                  label="我已核对发送记录，另起一封邮件，不会重试本次发送"
                />
              )}
            </div>
          )}
        </div>

        <ComposeActionBar
          sendLabel={sendLabel}
          sendAriaLabel={sendAriaLabel}
          sendDisabled={sendDisabled}
          mode={mode}
          scheduleTime={scheduleTime}
          scheduleOpen={scheduleOpen}
          onToggleSchedule={() => setScheduleOpen(old => !old)}
          attachOpen={attachOpen}
          attachCount={draft.attachments?.length ?? 0}
          onToggleAttach={() => setAttachOpen(old => !old)}
          aiOpen={aiOpen}
          onToggleAi={() => setAiOpen(old => !old)}
          formatOpen={formatOpen}
          onToggleFormat={() => setFormatOpen(old => !old)}
          saveDisabled={editingLocked}
          saveAriaLabel="保存云端草稿"
          onSave={() => void cloud.save()}
          newDisabled={pending || cloud.pending || uploadLocked || (uncertain && !newConfirmed)}
          newAriaLabel="新建另一封邮件"
          onNew={() => void newDraft()}
          toolsDisabled={editingLocked}
        />
      </form>
    </section>
  );
}
