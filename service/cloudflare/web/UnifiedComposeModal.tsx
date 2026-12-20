import { Button, Dialog, Input, Notice, SegmentedControl, Select, Textarea } from "@neuro/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "./api";
import type { AgentService } from "./agent-services-api";
import type { AgentSendSource } from "./agent-hub-model";
import type { CreateBoardTaskPayload } from "./board-tasks-api";

export type UnifiedComposeTab = "mail" | "task";

export interface UnifiedComposePrefill {
  tab: UnifiedComposeTab;
  to?: string;
  subject?: string;
  body?: string;
  agentId?: string;
  title?: string;
  prompt?: string;
  sourceId?: string;
}

const TAB_OPTIONS = [
  { value: "mail", label: "编写邮件" },
  { value: "task", label: "编写任务" },
];

const DISPATCH_MODES = [
  { value: "now", label: "立即派发" },
  { value: "todo", label: "存待派发" },
  { value: "cron", label: "定期发送" },
];

const SCHEDULE_PRESETS = [
  { value: "daily", label: "每天" },
  { value: "weekly:1", label: "每周一" },
  { value: "weekly:2", label: "每周二" },
  { value: "weekly:3", label: "每周三" },
  { value: "weekly:4", label: "每周四" },
  { value: "weekly:5", label: "每周五" },
  { value: "weekly:6", label: "每周六" },
  { value: "weekly:0", label: "每周日" },
];

export function UnifiedComposeModal({
  open,
  prefill,
  agents,
  sendSources,
  onClose,
  onOpenCreateMailbox,
  onOpenBindMail,
  onOpenBindAgent,
  onCreateTask,
  onMailSent,
  onTaskCreated,
}: {
  open: boolean;
  prefill: UnifiedComposePrefill | null;
  agents: readonly AgentService[];
  sendSources: readonly AgentSendSource[];
  onClose: () => void;
  onOpenCreateMailbox: () => void;
  onOpenBindMail: () => void;
  onOpenBindAgent: () => void;
  onCreateTask: (payload: CreateBoardTaskPayload, idempotencyKey: string) => Promise<unknown>;
  onMailSent: () => void;
  onTaskCreated: () => void;
}) {
  const activeAgents = agents.filter(a => a.status === "active" && a.trustLevel !== "blocked");
  const [tab, setTab] = useState<UnifiedComposeTab>("mail");
  const [sourceId, setSourceId] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");

  const [agentId, setAgentId] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskPrompt, setTaskPrompt] = useState("");
  const [dispatchMode, setDispatchMode] = useState<"now" | "todo" | "cron">("now");
  const [schedulePreset, setSchedulePreset] = useState("daily");
  const [scheduleTime, setScheduleTime] = useState("09:00");

  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const attemptKey = useRef<string | null>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const nextTab = prefill?.tab ?? "mail";
    setTab(nextTab);
    setSourceId(prefill?.sourceId && sendSources.some(s => s.id === prefill.sourceId) ? prefill.sourceId : (sendSources[0]?.id ?? ""));
    setTo(prefill?.to ?? "");
    setSubject(prefill?.subject ?? "");
    setBody(prefill?.body ?? "");
    setAgentId(prefill?.agentId && activeAgents.some(a => a.id === prefill.agentId) ? prefill.agentId : (activeAgents[0]?.id ?? ""));
    setTaskTitle(prefill?.title ?? "");
    setTaskPrompt(prefill?.prompt ?? "");
    setDispatchMode("now");
    setSchedulePreset("daily");
    setScheduleTime("09:00");
    setError("");
    attemptKey.current = null;
  }, [open, prefill]);

  useEffect(() => {
    if (!open) return;
    if (!sourceId && sendSources[0]) setSourceId(sendSources[0].id);
    if (!agentId && activeAgents[0]) setAgentId(activeAgents[0].id);
  }, [open, sourceId, agentId, sendSources.length, activeAgents.length]);

  const selectedSource = sendSources.find(s => s.id === sourceId) ?? null;
  const selectedAgent = activeAgents.find(a => a.id === agentId) ?? null;

  const canSubmitMail = !pending && !!selectedSource && !!to.trim() && !!subject.trim() && !!body.trim();
  const canSubmitTask = !pending && !!selectedSource && !!selectedAgent && !!taskTitle.trim() && !!taskPrompt.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");

    if (tab === "mail") {
      if (!canSubmitMail || !selectedSource) return;
      const recipients = to.split(/[,;，；\s]+/).map(x => x.trim()).filter(Boolean);
      if (!recipients.length) { setError("请输入有效的收件地址"); return; }
      const key = attemptKey.current ?? crypto.randomUUID();
      attemptKey.current = key;
      setPending(true);
      try {
        if (selectedSource.kind === "platform" && selectedSource.mailboxId) {
          await api(`/mailboxes/${selectedSource.mailboxId}/outgoing`, "POST", {
            to: recipients,
            subject: subject.trim(),
            text: body.trim(),
          }, { "idempotency-key": key });
        } else if (selectedSource.kind === "normal" && selectedSource.accountId) {
          await api(`/normal-accounts/${selectedSource.accountId}/send`, "POST", {
            expectedRevision: selectedSource.accountRevision,
            smtpRevision: selectedSource.smtpRevision,
            to: recipients,
            subject: subject.trim(),
            text: body.trim(),
          }, { "idempotency-key": key });
        }
        attemptKey.current = null;
        onMailSent();
        onClose();
      } catch (failure) {
        setError(errorMessage(failure));
      } finally {
        setPending(false);
      }
      return;
    }

    if (!canSubmitTask || !selectedSource || !selectedAgent) return;
    const key = attemptKey.current ?? `bt_${crypto.randomUUID().replace(/-/g, "")}`;
    attemptKey.current = key;
    const isWeekly = schedulePreset.startsWith("weekly:");
    const weekday = isWeekly ? Number(schedulePreset.split(":")[1]) : null;
    const tzOffsetMin = -new Date().getTimezoneOffset();
    setPending(true);
    try {
      await onCreateTask({
        agentServiceId: selectedAgent.id,
        senderKind: selectedSource.kind,
        senderId: selectedSource.kind === "platform" ? selectedSource.mailboxId! : selectedSource.accountId!,
        title: taskTitle.trim(),
        prompt: taskPrompt.trim(),
        dispatchMode,
        ...(dispatchMode === "cron" ? {
          scheduleKind: isWeekly ? "weekly" : "daily",
          scheduleWeekday: weekday,
          scheduleTime,
          scheduleTzOffsetMin: tzOffsetMin,
        } : {}),
      }, key);
      attemptKey.current = null;
      onTaskCreated();
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      title="发信"
      className="unified-compose-dialog"
      closeLabel="关闭"
      busy={pending}
      initialFocusRef={tab === "mail" ? toRef : titleRef}
      open={open}
      onOpenChange={next => { if (!next && !pending) onClose(); }}
    >
      <form className="uc-form" onSubmit={e => void submit(e)}>
        <div className="uc-tab-row">
          <SegmentedControl
            name="unified-compose-tab"
            label="发信类型"
            hideLabel
            value={tab}
            options={TAB_OPTIONS}
            onValueChange={next => { setTab(next as UnifiedComposeTab); setError(""); attemptKey.current = null; }}
          />
        </div>

        {sendSources.length === 0 && (
          <div className="uc-callout">
            <Notice role="status" tone="warning">暂无可发信邮箱</Notice>
            <div className="uc-callout-acts">
              <Button type="button" variant="secondary" compact onClick={() => { onClose(); onOpenCreateMailbox(); }}>创建邮箱</Button>
              <Button type="button" variant="secondary" compact onClick={() => { onClose(); onOpenBindMail(); }}>绑定外部邮箱</Button>
            </div>
          </div>
        )}

        {tab === "task" && activeAgents.length === 0 && (
          <div className="uc-callout">
            <Notice role="status" tone="warning">尚未绑定可用外部 Agent</Notice>
            <Button type="button" variant="secondary" compact onClick={() => { onClose(); onOpenBindAgent(); }}>绑定外部 Agent</Button>
          </div>
        )}

        {tab === "mail" ? (
          <>
            <div className="uc-grid-2">
              <label className="uc-field">
                <span>发件邮箱</span>
                <Select aria-label="发件邮箱" value={sourceId} onChange={e => setSourceId(e.target.value)} disabled={!sendSources.length || pending}>
                  {sendSources.map(src => <option key={src.id} value={src.id}>{src.label}</option>)}
                </Select>
              </label>
              <label className="uc-field">
                <span>收件人</span>
                <Input ref={toRef} aria-label="收件人" placeholder="name@example.com" value={to} onChange={e => setTo(e.target.value)} disabled={pending} />
              </label>
            </div>
            <label className="uc-field">
              <span>主题</span>
              <Input aria-label="邮件主题" placeholder="输入邮件主题" value={subject} onChange={e => setSubject(e.target.value)} disabled={pending} />
            </label>
            <label className="uc-field">
              <span>正文</span>
              <Textarea aria-label="邮件正文" rows={6} placeholder="输入邮件内容…" value={body} onChange={e => setBody(e.target.value)} disabled={pending} />
            </label>
          </>
        ) : (
          <>
            <div className="uc-grid-2">
              <label className="uc-field">
                <span>委派 Agent</span>
                <Select aria-label="委派 Agent" value={agentId} onChange={e => setAgentId(e.target.value)} disabled={!activeAgents.length || pending}>
                  {activeAgents.map(ag => <option key={ag.id} value={ag.id}>{ag.displayName} ({ag.emailAddress})</option>)}
                </Select>
              </label>
              <label className="uc-field">
                <span>发件身份</span>
                <Select aria-label="发件身份" value={sourceId} onChange={e => setSourceId(e.target.value)} disabled={!sendSources.length || pending}>
                  {sendSources.map(src => <option key={src.id} value={src.id}>{src.label}</option>)}
                </Select>
              </label>
            </div>
            <label className="uc-field">
              <span>任务标题</span>
              <Input ref={titleRef} aria-label="任务标题" placeholder="例如：每日检查 10 个自建域名 MX 路由" value={taskTitle} onChange={e => setTaskTitle(e.target.value)} disabled={pending} />
            </label>
            <label className="uc-field">
              <span>任务指令</span>
              <Textarea aria-label="任务指令" rows={5} placeholder="发给 Agent 的具体执行目标、输出格式或验收条件…" value={taskPrompt} onChange={e => setTaskPrompt(e.target.value)} disabled={pending} />
            </label>
            <div className="uc-field">
              <span>派发方式</span>
              <SegmentedControl
                name="task-dispatch-mode"
                label="派发方式"
                hideLabel
                value={dispatchMode}
                options={DISPATCH_MODES}
                onValueChange={next => setDispatchMode(next as "now" | "todo" | "cron")}
              />
            </div>
            {dispatchMode === "cron" && (
              <div className="uc-grid-2">
                <label className="uc-field">
                  <span>周期</span>
                  <Select aria-label="周期" value={schedulePreset} onChange={e => setSchedulePreset(e.target.value)} disabled={pending}>
                    {SCHEDULE_PRESETS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </Select>
                </label>
                <label className="uc-field">
                  <span>执行时间</span>
                  <Input aria-label="执行时间" type="time" value={scheduleTime} onChange={e => setScheduleTime(e.target.value)} disabled={pending} />
                </label>
              </div>
            )}
          </>
        )}

        {error && <Notice role="alert" tone="danger">{error}</Notice>}

        <footer className="uc-foot">
          <Button type="button" variant="quiet" compact disabled={pending} onClick={onClose}>取消</Button>
          <Button
            type="submit"
            variant="primary"
            compact
            disabled={tab === "mail" ? !canSubmitMail : !canSubmitTask}
          >
            {pending
              ? "提交中…"
              : tab === "mail"
                ? "发送邮件"
                : dispatchMode === "todo"
                  ? "存入待派发"
                  : dispatchMode === "cron"
                    ? "创建定期任务"
                    : "派发任务"}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
