import { Button, Checkbox, Field, Input, Notice, Panel, Select, Textarea } from '@neuro/ui';
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, errorMessage, type ComposeRequest, type Mailbox, type Page } from "./api";
import { OutgoingHistory } from "./OutgoingHistory";
import { sendState, type Outgoing } from "./outgoing";
import { mailboxExpired, useMailboxExpiry } from "./mailbox-expiry";
import { draftFields, emptyDraft, type ComposeDraft } from "./cloud-drafts";
import { useCloudDraft } from "./useCloudDraft";
import { CloudDrafts } from "./CloudDrafts";
import { ContactPicker } from "./ContactPicker";
import { ComposeRecipients } from "./ComposeRecipients";
import { hasMultipleRecipients } from "./compose-recipients";
import { OutboxAttachments } from "./OutboxAttachments";
import { outboxRefs } from "./outbox-attachments";
import { SendSchedule, scheduledValue, preventImplicitSend, type SendMode } from "./SendSchedule";
import { SendJobs } from "./SendJobs";
import { jobState, type SendJob } from "./send-jobs";
import { useConfirmation } from "./Confirmation";
import { UndoSendBanner } from "./UndoSendBanner";
import { RichComposeToolbar } from "./RichComposeToolbar";
import { ComposeInlineAiHelper } from "./ComposeInlineAiHelper";

interface Provider { id: string; capabilities: { send: boolean; replyHeaders: boolean; multipleRecipients: boolean; attachmentSend: boolean } }
interface Attempt { key: string; draft: ComposeDraft; uncertain: boolean; scheduledAt?: number | null; cloud?: { draftId: string; draftRevision: number } }

export function Composer({ visible, request }: { visible: boolean; request: ComposeRequest | null }) {
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [draft, setDraft] = useState<ComposeDraft>(emptyDraft);
  const [confirmed, setConfirmed] = useState(false);
  const [newConfirmed, setNewConfirmed] = useState(false);
  const [result, setResult] = useState<Outgoing | null>(null);
  const [job, setJob] = useState<SendJob | null>(null);
  const [mode, setMode] = useState<SendMode>("direct"), [scheduleTime, setScheduleTime] = useState("");
  const [replyIdentityUnlocked, setReplyIdentityUnlocked] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [uploadLocked, setUploadLocked] = useState(false), [assetsReady, setAssetsReady] = useState(true);
  const uploadBusy = useRef(false);
  const attempt = useRef<Attempt | null>(null);
  const busy = useRef(false);
  const active = useRef(false);
  const consumedRequest = useRef("");
  const ids = useId();
  const cloud = useCloudDraft(draft, (next, reason) => {
    if (reason !== "save") { setReplyIdentityUnlocked(false); setMode("direct"); setScheduleTime(""); setJob(null); }
    if (JSON.stringify(outboxRefs(next.attachments)) !== JSON.stringify(outboxRefs(draft.attachments))) setAssetsReady(!next.attachments?.length);
    setDraft(next); setConfirmed(false); setResult(null); setError("");
  }, !!attempt.current || uploadLocked,
    { replacementIdentity: request?.nonce,
      dispatched: !!attempt.current && (result?.state === "accepted" || !!job && job.state !== "cancelled") });
  useMailboxExpiry(boxes);

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!visible) return;
    let current = true;
    Promise.all([api<Page<Mailbox>>("/mailboxes?limit=100"), api<{ items: Provider[] }>("/providers")])
      .then(([mail, catalog]) => {
        if (!current) return;
        setBoxes(mail.items); setProviders(catalog.items); setRevision((value) => value + 1);
      }).catch((failure) => { if (current) setError(errorMessage(failure)); });
    return () => { current = false; };
  }, [visible, request?.nonce]);

  useEffect(() => {
    if (!request || request.nonce === consumedRequest.current) return;
    consumedRequest.current = request.nonce;
    if (attempt.current || cloud.busy.current || uploadBusy.current) { setError("请先处理当前发送、上传或草稿保存，或显式新建另一封邮件。"); return; }
    let current = true;
    void (async () => {
      if (!await cloud.canReplace() || !current || !active.current || consumedRequest.current !== request.nonce
        || attempt.current || busy.current || cloud.busy.current || uploadBusy.current) return;
      cloud.reset();
      setDraft({ mailboxId: request.mailboxId, to: request.message?.replyAddress ?? "", text: "",
        subject: request.message ? (/^re:/i.test(request.message.subject) ? request.message.subject : `Re: ${request.message.subject}`).slice(0, 200) : "",
        ...(request.message ? { replyToMessageId: request.message.id } : {}) });
      setConfirmed(false); setError(""); setMode("direct"); setScheduleTime(""); setJob(null); setReplyIdentityUnlocked(false);
    })();
    return () => { current = false; };
  }, [request]);

  const confirm = useConfirmation([draft.mailboxId, draft.replyToMessageId, visible]);

  const selected = boxes.find((box) => box.id === draft.mailboxId);
  const capability = providers.find((provider) => provider.id === selected?.providerId)?.capabilities;
  const usable = selected?.status === "active" && !mailboxExpired(selected) && !selected.disabled && selected.releasedAt === null;
  const locked = !!attempt.current || cloud.saved?.state === "submitted";
  const recipientsSupported = !hasMultipleRecipients(draft) || !!capability?.multipleRecipients;
  const filesSupported = !draft.attachments?.length || !!capability?.attachmentSend;

  function update(fields: Partial<ComposeDraft>) { setDraft((old) => ({ ...old, ...fields })); setConfirmed(false); }
  async function newDraft() {
    const held = attempt.current;
    if (busy.current || cloud.busy.current || uploadBusy.current || (uncertain && !newConfirmed)) return;
    if (!held && !await cloud.canReplace()) return;
    if (!active.current || busy.current || cloud.busy.current || uploadBusy.current || attempt.current !== held) return;
    cloud.reset();
    attempt.current = null; setDraft(emptyDraft()); setAssetsReady(true); setResult(null); setUncertain(false);
    setJob(null); setMode("direct"); setScheduleTime(""); setReplyIdentityUnlocked(false);
    setConfirmed(false); setNewConfirmed(false); setError("");
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy.current || cloud.busy.current || uploadBusy.current || (!attempt.current && (cloud.saved?.state === "submitted" || !confirmed || !capability?.send || !usable || !recipientsSupported || !filesSupported || !assetsReady))) return;
    if (!attempt.current && cloud.saved && cloud.dirty) { setError("请先保存草稿更改后再发送。"); return; }
    let scheduledAt: number | null | undefined;
    if (!attempt.current) {
      try { scheduledAt = scheduledValue(mode, scheduleTime); }
      catch (failure) { setError(failure instanceof Error ? failure.message : "计划时间无效"); return; }
    }
    const current: Attempt = attempt.current ?? { key: crypto.randomUUID(), draft: { ...draft }, uncertain: false, scheduledAt,
      ...(cloud.saved ? { cloud: { draftId: cloud.saved.id, draftRevision: cloud.saved.revision } } : {}) };
    const { mailboxId, ...body } = draftFields(current.draft);
    const payload = { ...body, ...current.cloud, scheduledAt: current.scheduledAt };
    if (!attempt.current && !cloud.preflight(payload)) return;
    attempt.current = current;
    busy.current = true; setPending(true); setError("");
    try {
      if (current.scheduledAt !== undefined) {
        const value = await api<{ job: SendJob }>(`/mailboxes/${mailboxId}/send-jobs`, "POST", payload, { "idempotency-key": current.key });
        if (active.current) {
          current.uncertain = false; setJob(value.job); setUncertain(false); setRevision(old => old + 1);
          if (current.cloud) cloud.submitted(null);
        }
      } else {
        const value = await api<{ outgoing: Outgoing }>(`/mailboxes/${mailboxId}/outgoing`, "POST", payload, { "idempotency-key": current.key });
        if (active.current) {
          current.uncertain = value.outgoing.state === "pending" || value.outgoing.state === "unknown";
          setResult(value.outgoing); setUncertain(current.uncertain); setRevision((value) => value + 1);
          if (current.cloud) cloud.submitted(value.outgoing.id);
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

  const editingLocked = locked || pending || cloud.pending || uploadLocked;
  return <div className="compose-workspace">
    <Panel className="card compose-editor" aria-label="写信"><h2>{draft.replyToMessageId ? "回复邮件" : "写信"}</h2>
      <ContactPicker visible={visible} disabled={editingLocked} onPick={(address, target, append) => {
        if (busy.current || cloud.busy.current || uploadBusy.current || attempt.current || cloud.saved?.state === "submitted") return;
        update({ [target]: append && draft[target] ? `${draft[target]}, ${address}` : address });
      }} />
      <form onSubmit={send} onKeyDown={preventImplicitSend}>
        <Field label="发件邮箱"><Select id={`${ids}-from`} value={draft.mailboxId} disabled={editingLocked || (!!draft.replyToMessageId && !replyIdentityUnlocked)} onChange={(event) => update({ mailboxId: event.target.value, replyToMessageId: undefined })} required>
          <option value="">选择发件邮箱</option>{boxes.filter((box) => box.status === "active" && !mailboxExpired(box) && !box.disabled && box.releasedAt === null).map((box) => <option key={box.id} value={box.id}>{box.address}</option>)}
        </Select></Field>
        {draft.replyToMessageId && !replyIdentityUnlocked && <div className="row">
          <small>已锁定原收件身份以防多邮箱串号</small>
          <Button type="button" variant="quiet" disabled={editingLocked} onClick={async () => {
            if (await confirm("解锁并更换发件邮箱将解除与原邮件的回复关联，确认继续？")) setReplyIdentityUnlocked(true);
          }} wrap>解锁更换发件身份</Button>
        </div>}
        {selected && !capability?.send && <Notice role="status" tone="info">此邮箱尚未启用发送</Notice>}
        {selected && mailboxExpired(selected) && <Notice role="status" tone="info">平台访问已到期；仍可核对原发送结果</Notice>}
        {draft.replyToMessageId && <p>{capability?.replyHeaders ? "可用的原邮件线程头将随回复提交；未验证实际会话归并。" : "此通道不支持线程头，回复将作为普通邮件发送。"} 收件地址来自原发件人，请核对。</p>}
        <ComposeRecipients ids={ids} value={draft} disabled={editingLocked} onChange={update} />
        {selected && !recipientsSupported && <Notice role="status" tone="info">此发送通道仅支持单个收件地址，不支持抄送或密送；草稿仍可保存。</Notice>}
        <Field label="邮件主题"><Input id={`${ids}-subject`} value={draft.subject} maxLength={200} required disabled={editingLocked} onChange={(event) => update({ subject: event.target.value })} /></Field>
        <Field label="纯文本正文"><Textarea id={`${ids}-text`} value={draft.text} maxLength={6000} required disabled={editingLocked} onChange={(event) => update({ text: event.target.value })} /></Field>
        <RichComposeToolbar text={draft.text} disabled={editingLocked} onUpdateText={(nextText) => update({ text: nextText })} />
        <ComposeInlineAiHelper draft={draft} disabled={editingLocked} onApplyPolished={(nextText) => update({ text: nextText })} />
        <OutboxAttachments value={draft.attachments ?? []} disabled={locked || pending || cloud.pending} supported={!!capability?.attachmentSend}
          onChange={attachments => { setAssetsReady(!attachments.length); update({ attachments }); }} onReady={setAssetsReady}
          onLock={value => { uploadBusy.current = value; setUploadLocked(value); setConfirmed(false); }} />
        <SendSchedule mode={mode} time={scheduleTime} disabled={editingLocked} onChange={(next, time) => {
          setMode(next); setScheduleTime(time); setConfirmed(false);
        }} />
        <Checkbox checked={confirmed} disabled={editingLocked} onChange={(event) => setConfirmed(event.target.checked)} label="我已核对收件地址和内容，确认提交一次发送" />
        <Button disabled={pending || cloud.pending || uploadLocked || (!locked && (!confirmed || !capability?.send || !usable || !recipientsSupported || !filesSupported || !assetsReady)) || (locked && (!uncertain || !attempt.current))} variant="primary" type="submit" wrap>{uncertain ? "检查本次发送结果" : mode === "direct" ? "确认发送" : mode === "scheduled" ? "确认定时发送" : "确认加入队列"}</Button>
      </form>
      <div className="row"><Button disabled={editingLocked} onClick={() => void cloud.save()} variant="quiet" wrap>保存云端草稿</Button>
        {(cloud.saved || cloud.error) && <Button disabled={pending || cloud.pending || uploadLocked || !!attempt.current} onClick={() => void cloud.check()} variant="quiet" wrap>核对云端版本</Button>}</div>
      {!cloud.saved && cloud.dirty && !locked && <small>尚未保存到云端</small>}
      {cloud.saved && <Notice role="status" tone="info">{cloud.saved.state === "submitted" ? "此草稿已提交发送，请查看发送记录" : cloud.dirty ? "有未保存的修改" : `已保存到云端 · 版本 ${cloud.saved.revision}`}</Notice>}
      {cloud.error && <Notice role="alert" tone="danger">{cloud.error}</Notice>}
      {cloud.issue && <Notice role="alert" tone="danger">{cloud.issue}</Notice>}
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {result && <Notice role="status" tone="info">{sendState(result.state)}</Notice>}
      {job && <Notice role="status" tone="info">{job.state === "cancelled" ? "已撤回，内容保留在编辑器中，请另存草稿。" : jobState(job.state)}</Notice>}
      <UndoSendBanner key={job?.id} job={job} basePath="/send-jobs" onUndone={(cancelled) => {
        const held = attempt.current;
        if (!held || held.key !== cancelled.requestKey || held.draft.mailboxId !== cancelled.mailboxId) return;
        cloud.reset(); setError(""); setNewConfirmed(false);
        attempt.current = null;
        setJob(cancelled);
        setUncertain(false);
        setConfirmed(false);
        setDraft(held.draft);
        setRevision((old) => old + 1);
      }} onStatusError={setError} />
      {uncertain && !result && <Notice role="status" tone="info">发送结果待确认，请勿重复发送</Notice>}
      {attempt.current && <p>本次幂等键：<code data-testid="send-attempt-key">{attempt.current.key}</code></p>}
      {uncertain && <Checkbox checked={newConfirmed} onChange={(event) => setNewConfirmed(event.target.checked)} label="我已核对发送记录，另起一封邮件，不会重试本次发送" />}
      <Button disabled={pending || cloud.pending || uploadLocked || (uncertain && !newConfirmed)} onClick={newDraft} variant="quiet" wrap>新建另一封邮件</Button>
    </Panel>
    <aside className="compose-library" aria-label="草稿与发送记录"><CloudDrafts visible={visible} revision={cloud.revision} disabled={pending || cloud.pending || uploadLocked || !!attempt.current}
      onOpen={(id) => void cloud.open(id)} onDelete={(id, revision) => void cloud.remove(id, revision)} />
    {visible && <OutgoingHistory revision={revision} />}
    <SendJobs revision={revision} visible={visible} />
    </aside>
  </div>;
}
