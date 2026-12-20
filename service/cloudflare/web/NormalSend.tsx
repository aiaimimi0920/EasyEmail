import { useConfirmation } from "./Confirmation";
import { Button, Field, Input, Notice, Select, Textarea } from "@neuro/ui";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, dateText, errorMessage, type Page } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { ComposeRecipients } from "./ComposeRecipients";
import { recipientFields } from "./compose-recipients";
import { emptyDraft, type ComposeDraft } from "./cloud-drafts";
import { useCloudDraft } from "./useCloudDraft";
import { CloudDrafts } from "./CloudDrafts";
import { useNormalReply, type NormalReplyIntent, type ReplyGuard } from "./NormalReply";
import { OutboxAttachments } from "./OutboxAttachments";
import { outboxRefs } from "./outbox-attachments";
import { SendSchedule, scheduledValue, preventImplicitSend, type SendMode } from "./SendSchedule";
import { SendJobs } from "./SendJobs";
import { jobState, type SendJob } from "./send-jobs";
import { UndoSendBanner } from "./UndoSendBanner";
import { RichComposeToolbar } from "./RichComposeToolbar";
import { ComposeInlineAiHelper } from "./ComposeInlineAiHelper";
import { ComposeActionBar } from "./ComposeActionBar";
import type { ComposeDockMeta } from "./ComposeDock";
import type { DraftOpenIntent } from "./InboxOutgoingDetail";
import { canRestore, matchesAttempt, receiptMismatch, rejectedCopy, rejectionReason, type Attempt, type PersonalOutgoing as Outgoing } from "./normal-send-receipt";

export function NormalSend({
  account,
  smtp,
  disabled,
  onBusy,
  onDirty,
  focused,
  reply,
  replyGuard,
  onReplyConsumed,
  allAccounts = [],
  canSwitchIdentity = true,
  onSwitchIdentity,
  openDraft,
  onMetaChange,
  onOutgoingChanged,
}: {
  focused: boolean;
  onDirty(dirty: boolean): void;
  account: NormalAccount;
  smtp: { revision: number; enabled: boolean; current: boolean; credentialConfigured: boolean };
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  reply: NormalReplyIntent | null;
  replyGuard: ReplyGuard;
  onReplyConsumed: () => void;
  allAccounts?: readonly NormalAccount[];
  canSwitchIdentity?: boolean;
  onSwitchIdentity?: (targetId: string) => void;
  openDraft?: DraftOpenIntent | null;
  onMetaChange?: (meta: ComposeDockMeta) => void;
  onOutgoingChanged?: () => void;
}) {
  const createEmpty = (): ComposeDraft => ({ ...emptyDraft(), normalAccountId: account.id, accountRevision: account.revision });
  const [draft, setDraft] = useState<ComposeDraft>(createEmpty);
  const [attempt, setAttempt] = useState<Attempt | null>(null), [receipt, setReceipt] = useState<Outgoing | null>(null);
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [unverifiedKey, setUnverifiedKey] = useState("");
  const [history, setHistory] = useState<Page<Outgoing> | null>(null);
  const [mode, setMode] = useState<SendMode>("direct"), [time, setTime] = useState("");
  const [job, setJob] = useState<SendJob | null>(null), [queueRevision, setQueueRevision] = useState(0), [queueLocked, setQueueLocked] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false), [scheduleOpen, setScheduleOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false), [formatOpen, setFormatOpen] = useState(false);
  const queueBusy = useRef(false);
  const reportQueue = useCallback((value: boolean) => { queueBusy.current = value; setQueueLocked(value); }, []);
  const resetSchedule = () => { setMode("direct"); setTime(""); };
  const [uploadLocked, setUploadLocked] = useState(false), [assetsReady, setAssetsReady] = useState(true);
  const uploadBusy = useRef(false), busy = useRef(false), active = useRef(false), latestAttempt = useRef(attempt);
  const consumedDraft = useRef("");
  latestAttempt.current = attempt;
  const editor = useRef<HTMLFormElement>(null), focusCopy = useRef(false);

  useLayoutEffect(() => {
    if (!focusCopy.current || pending) return;
    focusCopy.current = false;
    editor.current?.querySelector("textarea")?.focus();
  }, [draft, pending, attempt]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  const basePath = `/normal-accounts/${account.id}/drafts`;
  const cloud = useCloudDraft(draft, (next, reason) => {
    if (JSON.stringify(outboxRefs(next.attachments)) !== JSON.stringify(outboxRefs(draft.attachments))) setAssetsReady(!next.attachments?.length);
    if (reason !== "save") { resetSchedule(); setJob(null); setNotice(""); setError(""); }
    setDraft(next);
    if (reason === "save" || reason === "remove") onOutgoingChanged?.();
  }, pending || !!attempt || uploadLocked || queueLocked, {
    basePath, createEmpty, replacementIdentity: `${account.id}:${account.revision}`,
    dispatched: !!attempt && attempt.key !== unverifiedKey && (receipt?.state === "accepted" || !!job && !["cancelled", "rejected"].includes(job.state)),
  });

  const baseLocked = pending || !!attempt || cloud.pending || cloud.saved?.state === "submitted" || queueLocked;
  const locked = baseLocked || uploadLocked;
  const staleSource = draft.accountRevision !== account.revision;
  const navigationLocked = pending || !!attempt || cloud.pending || uploadLocked || queueLocked;
  const intents = useNormalReply(), consumed = useRef("");

  useLayoutEffect(() => {
    const check = () => !disabled && !busy.current && !cloud.busy.current && !uploadBusy.current && !queueBusy.current && !pending && !attempt && !cloud.dirty;
    replyGuard.current = check;
    return () => { if (replyGuard.current === check) replyGuard.current = null; };
  });
  useLayoutEffect(() => {
    if (!reply || consumed.current === reply.nonce) return;
    consumed.current = reply.nonce; onReplyConsumed();
    if (busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current || pending || attempt || cloud.dirty
      || reply.account.id !== account.id || reply.reply.accountRevision !== account.revision) { intents.reject(); return; }
    cloud.reset(); resetSchedule(); setJob(null); setAssetsReady(true);
    setDraft({ ...createEmpty(), to: reply.reply.to, subject: reply.reply.subject, replyToMessageId: reply.reply.messageId });
    setReceipt(null); setError(""); setNotice(reply.reply.threading === "unavailable" ? "原信缺少有效 Message-ID，本次回复不附线程头" : "");
  }, [reply]);
  useLayoutEffect(() => { onBusy(navigationLocked); onDirty(cloud.dirty); }, [navigationLocked, cloud.dirty, onBusy, onDirty]);

  useEffect(() => {
    if (!openDraft || openDraft.kind !== "normal" || openDraft.accountId !== account.id || openDraft.nonce === consumedDraft.current) return;
    consumedDraft.current = openDraft.nonce;
    void cloud.open(openDraft.draftId);
  }, [openDraft, account.id]);

  useEffect(() => {
    if (!focused || !onMetaChange) return;
    const prefix = draft.replyToMessageId ? "回复" : "新邮件";
    const title = draft.subject.trim() ? `${draft.replyToMessageId ? "回复 · " : ""}${draft.subject.trim()}` : prefix;
    const pill = cloud.saved
      ? { text: cloud.saved.state === "submitted" ? "已提交" : cloud.dirty ? "未保存" : `云端 v${cloud.saved.revision}`, tone: (cloud.dirty ? "dirty" : "saved") as "dirty" | "saved" }
      : cloud.dirty ? { text: "未保存", tone: "dirty" as const } : null;
    onMetaChange({ title, pill });
  }, [focused, draft.subject, draft.replyToMessageId, cloud.saved, cloud.dirty, onMetaChange]);

  const update = (fields: Partial<ComposeDraft>) => setDraft(old => ({ ...old, ...fields }));
  const outcome = attempt?.kind === "job" ? job : receipt;
  const rejected = attempt && unverifiedKey !== attempt.key && outcome?.state === "rejected" && matchesAttempt(attempt, outcome);
  const emptyEditor = !attempt && !cloud.saved && !cloud.dirty && !draft.to && !draft.cc && !draft.bcc && mode === "direct";

  function editCopy(next: ComposeDraft) {
    latestAttempt.current = null;
    cloud.reset(); resetSchedule(); setAttempt(null); setReceipt(null); setJob(null);
    if (next !== draft) setAssetsReady(!next.attachments?.length);
    setDraft(next); setError(""); setNotice("已恢复副本，原发送记录保持不变。");
    focusCopy.current = true;
  }
  function continueEditing() {
    if (!rejected || disabled || latestAttempt.current !== attempt || busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current) return;
    editCopy(draft);
  }
  async function restoreHistory(row: Outgoing) {
    if (!emptyEditor || disabled || locked || busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current || !canRestore(row, account)) return;
    busy.current = true; setPending(true); setError(""); setNotice("");
    try {
      const result = await api<{ outgoing: Outgoing }>(`/normal-accounts/${account.id}/outgoing?requestKey=${encodeURIComponent(row.requestKey)}`);
      if (!active.current || latestAttempt.current || cloud.busy.current || uploadBusy.current || queueBusy.current) return;
      const copy = rejectedCopy(row, result.outgoing, account);
      if (copy) editCopy(copy);
      else setError("原发送记录已变化或内容不可用，请刷新发送记录。");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { busy.current = false; setPending(false); }
  }
  function acceptResult(current: Attempt, result: { outgoing: Outgoing; job: SendJob }) {
    if (!matchesAttempt(current, current.kind === "job" ? result?.job : result?.outgoing, outcome)) {
      setUnverifiedKey(current.key); setError(receiptMismatch); return;
    }
    setUnverifiedKey("");
    if (current.kind === "job") {
      setJob(result.job); setQueueRevision(old => old + 1);
      if (current.body.draftId) cloud.submitted(null);
    } else {
      setReceipt(result.outgoing);
      if (current.body.draftId) cloud.submitted(result.outgoing.id);
    }
    onOutgoingChanged?.();
  }
  async function startNew() {
    const held = latestAttempt.current;
    if (busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current) return;
    const accepted = held && unverifiedKey !== held.key && receipt?.state === "accepted" && receipt.requestKey === held.key && receipt.accountId === held.accountId;
    const warning = rejected ? "将清空编辑器，原拒收记录会保留。确认另起邮件？"
      : "原邮件可能已发送或排队。另起邮件不会撤销原操作，重复提交可能产生重复邮件。确认另起？";
    if (held ? !accepted && !(await confirm(warning)) : !await cloud.canReplace()) return;
    if (!active.current || busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current || latestAttempt.current !== held) return;
    cloud.reset(); resetSchedule(); setJob(null); setAssetsReady(true); setDraft(createEmpty()); setAttempt(null); setReceipt(null); setNotice(""); setError("");
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy.current || cloud.busy.current || uploadBusy.current || queueBusy.current || (!attempt && (disabled || !account.enabled || !smtp.enabled || !smtp.current || !smtp.credentialConfigured || cloud.saved?.state === "submitted" || staleSource || !assetsReady))) return;
    if (!attempt && cloud.saved && cloud.dirty) { setError("请先保存草稿更改后再发送。"); return; }
    let scheduledAt: number | null | undefined;
    if (!attempt) { try { scheduledAt = scheduledValue(mode, time); } catch (failure) { setError((failure as Error).message); return; } }
    const current = attempt ?? {
      accountId: account.id, from: account.emailAddress, key: crypto.randomUUID(), maySubmit: true,
      kind: mode === "direct" ? "direct" as const : "job" as const,
      body: {
        expectedRevision: account.revision, smtpRevision: smtp.revision, ...recipientFields(draft), subject: draft.subject, text: draft.text,
        ...(scheduledAt === undefined ? {} : { scheduledAt }),
        ...(draft.replyToMessageId ? { replyToMessageId: draft.replyToMessageId } : {}),
        ...(draft.attachments?.length ? { attachments: outboxRefs(draft.attachments) } : {}),
        ...(cloud.saved ? { draftId: cloud.saved.id, draftRevision: cloud.saved.revision } : {}),
      },
    };
    if (!attempt && !cloud.preflight(current.body)) return;
    busy.current = true;
    setAttempt({ ...current, maySubmit: false }); setPending(true); setError(""); setNotice("");
    try {
      const result = await api<{ outgoing: Outgoing; job: SendJob }>(`/normal-accounts/${current.accountId}/${current.kind === "direct" ? "send" : "send-jobs"}`, "POST", current.body, { "idempotency-key": current.key });
      acceptResult(current, result);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { busy.current = false; setPending(false); }
  }
  async function check() {
    if (!attempt || busy.current) return; busy.current = true; setPending(true); setError(""); setNotice("");
    if (attempt.maySubmit) setAttempt({ ...attempt, maySubmit: false });
    try {
      const result = await api<{ outgoing: Outgoing; job: SendJob }>(`/normal-accounts/${attempt.accountId}/${attempt.kind === "direct" ? "outgoing" : "send-jobs"}?requestKey=${encodeURIComponent(attempt.key)}`);
      if (latestAttempt.current?.key !== attempt.key) return;
      acceptResult(attempt, result);
    } catch (failure) {
      if (latestAttempt.current?.key !== attempt.key) return;
      if (!outcome && unverifiedKey !== attempt.key && failure instanceof ApiError && failure.status === 404 && failure.message === "not_found") {
        setAttempt({ ...attempt, maySubmit: true }); setNotice(attempt.kind === "job" ? "暂未找到入队记录，可显式提交原入队" : "暂未找到发送预约，可显式提交原发送");
      } else setError(errorMessage(failure));
    } finally { busy.current = false; setPending(false); }
  }
  async function loadHistory(more = false) {
    if (busy.current || queueBusy.current) return; busy.current = true; setPending(true); setError("");
    try {
      const page = await api<Page<Outgoing>>(`/normal-accounts/${account.id}/outgoing${more && history?.nextCursor ? `?cursor=${history.nextCursor}` : ""}`);
      setHistory({ ...page, items: more ? [...(history?.items ?? []), ...page.items] : page.items });
    } catch (failure) { setError(errorMessage(failure)); } finally { busy.current = false; setPending(false); }
  }

  const stateText = (state: string) => ({ accepted: "服务器已接受，投递未确认", rejected: "服务器未接受", pending: "处理中，禁止重复提交", unknown: "结果未知，禁止自动重发" }[state] ?? state);
  const confirm = useConfirmation([account.id, account.revision, account.emailAddress, disabled, locked, draft, attempt, mode, time]);
  const sendLabel = mode === "direct" ? "发送普通邮件" : mode === "scheduled" ? "普通邮件定时发送" : "普通邮件加入队列";
  const action = mode === "direct" ? "发送" : mode === "scheduled" ? "定时发送" : mode === "queued" ? "加入队列" : "延时发送";
  const sendDisabled = disabled || locked || !assetsReady || staleSource || (!!cloud.saved && cloud.dirty) || !account.enabled || !smtp.enabled || !smtp.current || !smtp.credentialConfigured;

  const feedback = <>
    {(cloud.saved || cloud.error) && (
      <div className="row compose-feedback-row">
        {cloud.saved && <Notice role="status" tone="info">{cloud.saved.state === "submitted" ? "此普通草稿已提交发送" : cloud.dirty ? "有未保存修改" : `已保存到云端 · 版本 ${cloud.saved.revision}`}</Notice>}
        {cloud.error && <Notice role="alert" tone="danger">{cloud.error}</Notice>}
        <Button type="button" variant="quiet" compact disabled={pending || cloud.pending || !!attempt || uploadLocked || queueLocked} onClick={() => void cloud.check()}>核对普通草稿云端版本</Button>
      </div>
    )}
    {cloud.issue && <Notice role="alert" tone="danger">{cloud.issue}</Notice>}
    {rejected && (
      <div className="row compose-feedback-row">
        <Notice role="status" tone="danger">服务器未接受。{rejectionReason(outcome.error)}</Notice>
        <Button type="button" compact disabled={disabled || pending || queueLocked} onClick={continueEditing}>继续编辑</Button>
      </div>
    )}
    {attempt && (
      <div className="row compose-feedback-row">
        <code>{attempt.key}</code>
        <Button type="button" compact disabled={pending || queueLocked} onClick={() => void check()}>{attempt.kind === "job" ? "核对原普通邮件入队" : "核对原普通邮件发送"}</Button>
        {attempt.maySubmit && <Button type="button" compact disabled={disabled || pending || queueLocked} onClick={() => void submit()}>{attempt.kind === "job" ? "提交原普通邮件入队" : "提交原普通邮件发送"}</Button>}
        <Button type="button" compact disabled={pending || queueLocked} onClick={startNew} aria-label="另起普通邮件" variant="quiet">写下一封</Button>
      </div>
    )}
    {receipt && !rejected && unverifiedKey !== attempt?.key && <Notice role="status" tone="info">{stateText(receipt.state)}{receipt.error ? ` · ${receipt.error}` : ""}</Notice>}
    {job && !rejected && unverifiedKey !== attempt?.key && <Notice role="status" tone="info">{jobState(job.state)} · {dateText(job.dueAt)}</Notice>}
    <UndoSendBanner
      key={job?.id}
      job={job}
      basePath={`/normal-accounts/${account.id}/send-jobs`}
      onUndone={cancelled => {
        if (latestAttempt.current?.key !== cancelled.requestKey || account.id !== cancelled.accountId) return;
        latestAttempt.current = null;
        cloud.reset(); setError(""); setAttempt(null); setJob(cancelled); setQueueRevision(old => old + 1); setNotice("已撤回，内容保留在编辑器中。");
        onOutgoingChanged?.();
      }}
      onStatusError={setError}
    />
    {notice && <Notice role="status" tone="info">{notice}</Notice>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
  </>;

  if (focused) {
    const otherAccounts = allAccounts.filter(item => item.id !== account.id && !item.deleted);
    return (
      <section aria-label="普通邮箱发信" className="compose-pane">
        <form ref={editor} className="compose-form" onSubmit={event => void submit(event)} onKeyDown={preventImplicitSend}>
          <div className="compose-scroll">
            <div className="compose-hdr-row">
              <label className="compose-hdr-lbl" htmlFor="normal-from-select">发件</label>
              <Select
                id="normal-from-select"
                aria-label="发件身份"
                className="compose-hdr-select"
                value={account.id}
                disabled={!canSwitchIdentity || disabled || locked}
                onChange={event => onSwitchIdentity?.(event.target.value)}
              >
                <option value={account.id}>{account.emailAddress}</option>
                {otherAccounts.map(row => <option key={row.id} value={row.id}>{row.emailAddress}</option>)}
                <option value="platform">平台邮箱</option>
              </Select>
              {draft.replyToMessageId && (
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  disabled={disabled || locked}
                  className="compose-reply-lock"
                  onClick={async () => {
                    if (await confirm("解除与原邮件的回复关联将不再附带原线程头，确认改为独立新邮件？")) update({ replyToMessageId: undefined });
                  }}
                >
                  改为新邮件
                </Button>
              )}
            </div>

            {staleSource && (
              <div className="compose-inline-notice" role="status">
                <Notice role="status" tone="info">
                  草稿关联版本 {draft.accountRevision}，当前 {account.revision}
                  <Button type="button" variant="quiet" compact disabled={disabled || locked} onClick={async () => {
                    if (await confirm(`确认以当前发件地址 ${account.emailAddress} 继续编辑并重新保存此草稿？`)) update({ accountRevision: account.revision });
                  }}>关联到当前账号版本</Button>
                </Notice>
              </div>
            )}

            <ComposeRecipients ids="normal-send" value={draft} disabled={disabled || locked} onChange={update} />

            <div className="compose-hdr-row">
              <label className="compose-hdr-lbl" htmlFor="normal-send-subject">主题</label>
              <Input
                id="normal-send-subject"
                aria-label="普通邮件主题"
                className="compose-hdr-input compose-subject-input"
                value={draft.subject}
                maxLength={200}
                required
                disabled={disabled || locked}
                placeholder="邮件主题"
                onChange={event => update({ subject: event.target.value })}
              />
            </div>

            <Textarea
              id="normal-send-text"
              aria-label="普通邮件正文"
              className="compose-editor-textarea"
              value={draft.text}
              maxLength={6000}
              required
              disabled={disabled || locked}
              placeholder="输入正文…"
              onChange={event => update({ text: event.target.value })}
            />

            <div className="compose-drawer" hidden={!attachOpen && !(draft.attachments?.length)}>
              <OutboxAttachments
                value={draft.attachments ?? []}
                disabled={disabled || baseLocked}
                supported
                onChange={attachments => { setAssetsReady(!attachments.length); update({ attachments }); }}
                onReady={setAssetsReady}
                onLock={value => { uploadBusy.current = value; setUploadLocked(value); }}
              />
            </div>

            <div className="compose-drawer" hidden={!scheduleOpen}>
              <SendSchedule compact mode={mode} time={time} disabled={disabled || locked} onChange={(next, value) => { setMode(next); setTime(value); }} />
            </div>

            <div className="compose-drawer" hidden={!aiOpen}>
              <ComposeInlineAiHelper inline draft={draft} disabled={disabled || locked} onApplyPolished={nextText => update({ text: nextText })} />
            </div>

            <div className="compose-drawer" hidden={!formatOpen}>
              <RichComposeToolbar inline text={draft.text} disabled={disabled || locked} onUpdateText={nextText => update({ text: nextText })} />
            </div>

            <div className="compose-feedback">{feedback}</div>
          </div>

          <ComposeActionBar
            sendLabel={action}
            sendAriaLabel={sendLabel}
            sendDisabled={sendDisabled}
            mode={mode}
            scheduleTime={time}
            scheduleOpen={scheduleOpen}
            onToggleSchedule={() => setScheduleOpen(old => !old)}
            attachOpen={attachOpen}
            attachCount={draft.attachments?.length ?? 0}
            onToggleAttach={() => setAttachOpen(old => !old)}
            aiOpen={aiOpen}
            onToggleAi={() => setAiOpen(old => !old)}
            formatOpen={formatOpen}
            onToggleFormat={() => setFormatOpen(old => !old)}
            saveDisabled={disabled || locked || staleSource}
            saveAriaLabel="保存普通邮箱云端草稿"
            onSave={() => void cloud.save()}
            newDisabled={pending || cloud.pending || uploadLocked || queueLocked}
            newAriaLabel="新建普通邮件"
            onNew={() => void startNew()}
            showNew={!attempt}
            toolsDisabled={disabled || locked}
          />
        </form>
      </section>
    );
  }

  return (
    <section aria-label="普通邮箱发信">
      <div className="personal-editor">
        <h3>普通邮箱发信</h3>
        <p>{attempt?.from ?? account.emailAddress}</p>
        {draft.replyToMessageId && <div className="row"><p className="reply-origin">回复原邮件 <span className="n-sr-only">{draft.replyToMessageId}</span></p>
          <Button disabled={disabled || locked} onClick={async () => {
            if (await confirm("解除与原邮件的回复关联将不再附带原线程头，确认改为独立新邮件？")) update({ replyToMessageId: undefined });
          }} variant="quiet" wrap>改为新邮件</Button></div>}
        {staleSource && <div role="status">草稿关联账号版本 {draft.accountRevision}，当前版本 {account.revision}
          <Button disabled={disabled || locked} onClick={async () => {
            if (await confirm(`确认以当前发件地址 ${account.emailAddress} 继续编辑并重新保存此草稿？`)) update({ accountRevision: account.revision });
          }} wrap>关联到当前账号版本</Button>
        </div>}
        <form ref={editor} onSubmit={event => void submit(event)} onKeyDown={preventImplicitSend}>
          <ComposeRecipients ids="normal-send" value={draft} disabled={disabled || locked} onChange={update} />
          <Field label="主题"><Input id="normal-send-subject" aria-label="普通邮件主题" value={draft.subject} maxLength={200} required disabled={disabled || locked} onChange={event => update({ subject: event.target.value })} /></Field>
          <Field label="正文"><Textarea id="normal-send-text" aria-label="普通邮件正文" value={draft.text} maxLength={6000} required disabled={disabled || locked} onChange={event => update({ text: event.target.value })} /></Field>
          <div className="row compose-actions">
            <Button disabled={sendDisabled} type="submit" variant="primary" aria-label={sendLabel} wrap>{action}</Button>
            <Button disabled={disabled || locked || staleSource} type="button" onClick={() => void cloud.save()} aria-label="保存普通邮箱云端草稿" variant="quiet" wrap>存草稿</Button>
            {!attempt && <Button type="button" disabled={pending || cloud.pending || uploadLocked || queueLocked} onClick={startNew} aria-label="新建普通邮件" variant="quiet" wrap>新建</Button>}
          </div>
        </form>
        {feedback}
        <div className="compose-extras">
          <SendSchedule mode={mode} time={time} disabled={disabled || locked} onChange={(next, value) => { setMode(next); setTime(value); }} />
          <OutboxAttachments value={draft.attachments ?? []} disabled={disabled || baseLocked} supported onChange={attachments => { setAssetsReady(!attachments.length); update({ attachments }); }} onReady={setAssetsReady} onLock={value => { uploadBusy.current = value; setUploadLocked(value); }} />
          <RichComposeToolbar text={draft.text} disabled={disabled || locked} onUpdateText={nextText => update({ text: nextText })} />
          <ComposeInlineAiHelper draft={draft} disabled={disabled || locked} onApplyPolished={nextText => update({ text: nextText })} />
        </div>
      </div>
      <aside className="compose-library" aria-label="个人草稿与发送记录">
        <CloudDrafts visible revision={cloud.revision} disabled={disabled || pending || cloud.pending || !!attempt || uploadLocked || queueLocked}
          basePath={basePath} title="普通邮箱云端草稿" heading="云端草稿" onOpen={id => void cloud.open(id)} onDelete={(id, revision) => void cloud.remove(id, revision)} />
        <Button disabled={pending || queueLocked} onClick={() => void loadHistory()} variant="quiet" aria-label="刷新普通发送记录" wrap>{history ? "刷新发送记录" : "查看发送记录"}</Button>
        <ul>{history?.items.map(row => <li key={row.id}><div><strong>{row.subject || "内容已清理"}</strong>
          <small>{stateText(row.state)} · {dateText(row.createdAt)}</small><code>{row.requestKey}</code>
          {canRestore(row, account) && <Button disabled={disabled || locked || !emptyEditor} onClick={() => void restoreHistory(row)} wrap>恢复到编辑器</Button>}
        </div></li>)}</ul>
        {history?.nextCursor && <Button disabled={pending || queueLocked} onClick={() => void loadHistory(true)} wrap>更多普通发送记录</Button>}
        <SendJobs visible revision={queueRevision} basePath={`/normal-accounts/${account.id}/send-jobs`} title="普通邮箱发送队列" heading="发送队列"
          disabled={disabled || pending || cloud.pending || uploadLocked || !!attempt} onLock={reportQueue} />
      </aside>
    </section>
  );
}
