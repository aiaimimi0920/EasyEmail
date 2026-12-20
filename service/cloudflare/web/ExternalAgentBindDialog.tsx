import { Button, Dialog, Input, Notice, SegmentedControl, Textarea } from "@neuro/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";
import {
  agentTrustLabels,
  readAgentServiceReceipt,
  type AgentService,
  type AgentServiceAttempt,
} from "./agent-services-api";
import { AGENT_PLATFORM_PRESETS, presetForAgent, type AgentPlatformPreset } from "./agent-hub-model";

const TRUST_OPTIONS = [
  { value: "trusted", label: "可信" },
  { value: "restricted", label: "受限" },
  { value: "unknown", label: "待确认" },
] as const;

const STATUS_OPTIONS = [
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
] as const;

export function ExternalAgentBindDialog({
  open,
  editing,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: AgentService | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const uid = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const initialPreset = editing ? presetForAgent(editing.serviceKind, editing.emailAddress).id : "muse";
  const [presetId, setPresetId] = useState<AgentPlatformPreset["id"]>(initialPreset);
  const [name, setName] = useState(editing?.displayName ?? "");
  const [email, setEmail] = useState(editing?.emailAddress ?? "");
  const [trust, setTrust] = useState<AgentService["trustLevel"]>(editing?.trustLevel ?? "trusted");
  const [status, setStatus] = useState<AgentService["status"]>(editing?.status === "disabled" ? "disabled" : "active");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const pendingAttempt = useRef<AgentServiceAttempt | null>(null);
  const confirm = useConfirmation([open, editing, name, email, trust, status, description]);

  useEffect(() => {
    if (!open) return;
    setPresetId(editing ? presetForAgent(editing.serviceKind, editing.emailAddress).id : "muse");
    setName(editing?.displayName ?? "");
    setEmail(editing?.emailAddress ?? "");
    setTrust(editing?.trustLevel ?? "trusted");
    setStatus(editing?.status === "disabled" ? "disabled" : "active");
    setDescription(editing?.description ?? "");
    setError("");
    pendingAttempt.current = null;
  }, [open, editing]);

  const preset = AGENT_PLATFORM_PRESETS.find(item => item.id === presetId) ?? AGENT_PLATFORM_PRESETS[4]!;
  const canSubmit = !pending && !!name.trim() && (!!editing || !!email.trim());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (editing && trust !== editing.trustLevel) {
      const ok = await confirm(`将外部 Agent「${trimmedName}」信任级别调整为「${agentTrustLabels[trust]}」？`);
      if (!ok) return;
    }
    const attempt: AgentServiceAttempt = pendingAttempt.current ?? {
      path: editing ? `/agent-services/${editing.id}` : "/agent-services",
      method: editing ? "PATCH" : "POST",
      key: crypto.randomUUID(),
      body: {
        displayName: trimmedName,
        description: description.trim() || null,
        serviceKind: presetId,
        trustLevel: trust,
        status,
        ...(editing ? { expectedVersion: editing.version } : { emailAddress: trimmedEmail }),
      },
    };
    pendingAttempt.current = attempt;
    setPending(true);
    setError("");
    try {
      const res = await api(attempt.path, attempt.method, attempt.body, { "idempotency-key": attempt.key });
      readAgentServiceReceipt(res, attempt);
      pendingAttempt.current = null;
      onSaved(editing ? `已更新外部 Agent：${trimmedName}` : `已绑定外部 Agent：${trimmedName}`);
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      title={editing ? "编辑外部 Agent" : "绑定外部 Agent"}
      className="gw-key-dialog gw-agent-dialog"
      closeLabel="关闭"
      busy={pending}
      initialFocusRef={nameRef}
      open={open}
      onOpenChange={(next) => { if (!next && !pending) onClose(); }}
    >
      <form className="gw-key-dialog-body" onSubmit={(e) => void submit(e)}>
        <div className="agent-preset-strip" role="group" aria-label="Agent 平台预设">
          {AGENT_PLATFORM_PRESETS.map(item => (
            <Button
              key={item.id}
              type="button"
              compact
              variant={presetId === item.id ? "secondary" : "quiet"}
              className={`agent-preset-pill${presetId === item.id ? " is-active" : ""}`}
              disabled={pending}
              onClick={() => setPresetId(item.id)}
            >
              <span className="agent-mini-badge" style={{ background: item.bg, color: item.color }} aria-hidden="true">
                {item.badge}
              </span>
              <span>{item.label}</span>
            </Button>
          ))}
        </div>

        <label className="gw-prefix-field gw-prefix-full">
          <span className="gw-prefix-label">名称</span>
          <Input
            ref={nameRef}
            aria-label="Agent 名称"
            compact
            maxLength={80}
            required
            disabled={pending}
            placeholder={`例如：${preset.namePlaceholder}`}
            value={name}
            onChange={e => { setError(""); pendingAttempt.current = null; setName(e.target.value); }}
          />
        </label>

        <label className="gw-prefix-field gw-prefix-full">
          <span className="gw-prefix-label">Agent 邮箱</span>
          <Input
            aria-label="Agent 邮箱"
            compact
            type="email"
            maxLength={512}
            required
            disabled={pending || !!editing}
            placeholder={`例如：${preset.emailPlaceholder}`}
            value={email}
            onChange={e => { setError(""); pendingAttempt.current = null; setEmail(e.target.value); }}
          />
        </label>

        <div className="gw-prefix-field gw-prefix-full gw-prefix-segments">
          <span className="gw-prefix-label">信任级别</span>
          <SegmentedControl
            hideLabel
            name={`${uid}-trust`}
            label="信任级别"
            value={trust === "blocked" ? "restricted" : trust}
            disabled={pending}
            options={TRUST_OPTIONS}
            onValueChange={next => { pendingAttempt.current = null; setTrust(next as AgentService["trustLevel"]); }}
          />
        </div>

        <div className="gw-prefix-field gw-prefix-full gw-prefix-segments">
          <span className="gw-prefix-label">状态</span>
          <SegmentedControl
            hideLabel
            name={`${uid}-status`}
            label="状态"
            value={status === "archived" ? "disabled" : status}
            disabled={pending}
            options={STATUS_OPTIONS}
            onValueChange={next => { pendingAttempt.current = null; setStatus(next as AgentService["status"]); }}
          />
        </div>

        <Textarea
          aria-label="备注"
          rows={2}
          maxLength={2000}
          disabled={pending}
          placeholder="备注（可选，如该 Agent 负责的后方动作）"
          value={description}
          onChange={e => { pendingAttempt.current = null; setDescription(e.target.value); }}
        />

        {error && <Notice role="alert" tone="danger">{error}</Notice>}

        <footer className="gw-modal-footer">
          <Button compact type="button" variant="secondary" disabled={pending} onClick={onClose}>取消</Button>
          <Button compact type="submit" variant="primary" disabled={!canSubmit}>
            {editing ? "保存修改" : "保存绑定"}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
