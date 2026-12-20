import { Button, Dialog, Input, Notice, Select, Textarea } from "@neuro/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";
import type { AgentService } from "./agent-services-api";
import type { AgentDispatchPrefill, AgentSendSource } from "./agent-hub-model";

export function AgentDispatchDialog({
  open,
  prefill,
  agents,
  sendSources,
  onClose,
  onOpenBindAgent,
  onOpenBindMail,
  onSubmitTask,
  onDispatched,
}: {
  open: boolean;
  prefill: AgentDispatchPrefill | null;
  agents: readonly AgentService[];
  sendSources: readonly AgentSendSource[];
  onClose: () => void;
  onOpenBindAgent: () => void;
  onOpenBindMail: () => void;
  onSubmitTask: (params: {
    agent: AgentService;
    sourceId: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<void>;
  onDispatched: (agentId: string) => void;
}) {
  const subjectRef = useRef<HTMLInputElement>(null);
  const availableAgents = agents.filter(item => item.status === "active" && item.trustLevel !== "blocked");
  const [agentId, setAgentId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const attemptKey = useRef<string | null>(null);
  const confirm = useConfirmation([open, agentId, sourceId, subject, text]);

  useEffect(() => {
    if (!open) return;
    const preferredAgent = prefill?.agentId && availableAgents.some(a => a.id === prefill.agentId)
      ? prefill.agentId
      : (availableAgents[0]?.id ?? "");
    const preferredSource = prefill?.senderId && sendSources.some(s => s.id === prefill.senderId)
      ? prefill.senderId
      : (sendSources[0]?.id ?? "");
    setAgentId(preferredAgent);
    setSourceId(preferredSource);
    setSubject(prefill?.subject ?? "");
    setText(prefill?.text ?? "");
    setError("");
    attemptKey.current = null;
  }, [open, prefill]);

  useEffect(() => {
    if (!open) return;
    if (!agentId && availableAgents[0]) setAgentId(availableAgents[0].id);
    if (!sourceId && sendSources[0]) setSourceId(sendSources[0].id);
  }, [open, agentId, sourceId, availableAgents.length, sendSources.length]);

  const selectedAgent = availableAgents.find(item => item.id === agentId) ?? null;
  const selectedSource = sendSources.find(item => item.id === sourceId) ?? null;
  const canSubmit = !pending && !!selectedAgent && !!selectedSource && !!subject.trim() && !!text.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selectedAgent || !selectedSource) return;
    if (selectedAgent.trustLevel === "restricted") {
      const ok = await confirm(`外部 Agent「${selectedAgent.displayName}」当前为受限级别，确认通过 ${selectedSource.address} 向 ${selectedAgent.emailAddress} 派发任务？`);
      if (!ok) return;
    }
    const key = attemptKey.current ?? crypto.randomUUID();
    attemptKey.current = key;
    setPending(true);
    setError("");
    try {
      await onSubmitTask({
        agent: selectedAgent,
        sourceId: selectedSource.id,
        subject: subject.trim(),
        text: text.trim(),
        idempotencyKey: key,
      });
      attemptKey.current = null;
      onDispatched(selectedAgent.id);
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      title="派发任务给 Agent"
      className="gw-key-dialog gw-agent-dialog"
      closeLabel="关闭"
      busy={pending}
      initialFocusRef={subjectRef}
      open={open}
      onOpenChange={(next) => { if (!next && !pending) onClose(); }}
    >
      <form className="gw-key-dialog-body" onSubmit={(e) => void submit(e)}>
        {availableAgents.length === 0 && (
          <div className="agent-empty-callout">
            <Notice role="status" tone="warning">尚未绑定可用外部 Agent</Notice>
            <Button compact type="button" variant="secondary" onClick={() => { onClose(); onOpenBindAgent(); }}>
              绑定外部 Agent
            </Button>
          </div>
        )}

        {sendSources.length === 0 && (
          <div className="agent-empty-callout">
            <Notice role="status" tone="warning">尚无已启用发信的邮箱</Notice>
            <Button compact type="button" variant="secondary" onClick={() => { onClose(); onOpenBindMail(); }}>
              绑定外部邮箱
            </Button>
          </div>
        )}

        <label className="gw-prefix-field gw-prefix-full">
          <span className="gw-prefix-label">目标 Agent</span>
          <Select
            compact
            aria-label="目标 Agent"
            value={agentId}
            disabled={pending || availableAgents.length === 0}
            onChange={e => { attemptKey.current = null; setAgentId(e.target.value); }}
          >
            {availableAgents.length === 0 && <option value="">暂无可用 Agent</option>}
            {availableAgents.map(item => (
              <option key={item.id} value={item.id}>{item.displayName} · {item.emailAddress}</option>
            ))}
          </Select>
        </label>

        <label className="gw-prefix-field gw-prefix-full">
          <span className="gw-prefix-label">发件邮箱</span>
          <Select
            compact
            aria-label="发件邮箱"
            value={sourceId}
            disabled={pending || sendSources.length === 0}
            onChange={e => { attemptKey.current = null; setSourceId(e.target.value); }}
          >
            {sendSources.length === 0 && <option value="">暂无可发信邮箱</option>}
            {sendSources.map(item => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </Select>
        </label>

        <label className="gw-prefix-field gw-prefix-full">
          <span className="gw-prefix-label">任务主题</span>
          <Input
            ref={subjectRef}
            aria-label="任务主题"
            compact
            maxLength={200}
            required
            disabled={pending}
            placeholder="例如：核查本月账单异常并输出处理清单"
            value={subject}
            onChange={e => { attemptKey.current = null; setSubject(e.target.value); }}
          />
        </label>

        <Textarea
          aria-label="任务指令"
          rows={5}
          maxLength={6000}
          required
          disabled={pending}
          placeholder="输入发送给邮件型 Agent 的任务指令…"
          value={text}
          onChange={e => { attemptKey.current = null; setText(e.target.value); }}
        />

        {error && <Notice role="alert" tone="danger">{error}</Notice>}

        <footer className="gw-modal-footer">
          <Button compact type="button" variant="secondary" disabled={pending} onClick={onClose}>取消</Button>
          <Button compact type="submit" variant="primary" disabled={!canSubmit}>发送任务</Button>
        </footer>
      </form>
    </Dialog>
  );
}
