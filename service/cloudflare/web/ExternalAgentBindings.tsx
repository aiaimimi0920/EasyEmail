import { Badge, Button, Notice, Panel } from "@neuro/ui";
import { useState } from "react";
import { api, errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";
import {
  agentStatusLabels,
  agentTrustLabels,
  readAgentServiceReceipt,
  type AgentService,
  type AgentServiceAttempt,
} from "./agent-services-api";
import { presetForAgent } from "./agent-hub-model";

function trustTone(trust: AgentService["trustLevel"]): "success" | "warning" | "neutral" {
  if (trust === "trusted") return "success";
  if (trust === "restricted" || trust === "blocked") return "warning";
  return "neutral";
}

export function ExternalAgentBindings({
  agents,
  leaving,
  onOpenBind,
  onOpenEdit,
  onDispatch,
  onChanged,
}: {
  agents: readonly AgentService[];
  leaving: boolean;
  onOpenBind: () => void;
  onOpenEdit: (agent: AgentService) => void;
  onDispatch: (agent: AgentService) => void;
  onChanged: () => void;
}) {
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const confirm = useConfirmation([agents, leaving]);
  const busy = leaving || actingId !== null;

  async function remove(agent: AgentService) {
    if (busy) return;
    const accepted = await confirm(`移除外部 Agent「${agent.displayName}」（${agent.emailAddress}）？仅从本站目录移除，不影响历史邮件。`);
    if (!accepted) return;
    setActingId(agent.id);
    setError("");
    setNotice("");
    const attempt: AgentServiceAttempt = {
      path: `/agent-services/${agent.id}`,
      method: "DELETE",
      key: crypto.randomUUID(),
      body: { expectedVersion: agent.version },
    };
    try {
      const res = await api(attempt.path, attempt.method, attempt.body, { "idempotency-key": attempt.key });
      readAgentServiceReceipt(res, attempt);
      setNotice(`已移除外部 Agent：${agent.displayName}`);
      onChanged();
    } catch (failure) {
      setError(`移除外部 Agent 失败：${errorMessage(failure)}`);
    } finally {
      setActingId(null);
    }
  }

  return (
    <Panel className="card security-settings external-bindings external-agent-bindings" aria-label="外部 Agent 认证">
      <div className="card-header">
        <h2>外部 Agent 认证</h2>
        <div className="row external-bindings-header-actions">
          <Button
            type="button"
            variant="primary"
            compact
            disabled={busy}
            onClick={() => { setNotice(""); setError(""); onOpenBind(); }}
          >
            绑定外部 Agent
          </Button>
        </div>
      </div>

      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {notice && <Notice role="status" tone="info">{notice}</Notice>}

      {agents.length > 0 ? (
        <ul className="bound-mail-list" aria-label="已绑定外部 Agent 列表">
          {agents.map(agent => {
            const preset = presetForAgent(agent.serviceKind, agent.emailAddress);
            const active = agent.status === "active" && agent.trustLevel !== "blocked";
            return (
              <li key={agent.id}>
                <div className="bound-mail-identity">
                  <span
                    className="bound-mail-icon agent-platform-icon"
                    style={{ background: preset.bg, color: preset.color }}
                    aria-hidden="true"
                  >
                    {preset.badge}
                  </span>
                  <div className="bound-mail-meta">
                    <strong><bdi>{agent.displayName}</bdi></strong>
                    <small>
                      <bdi>{agent.emailAddress}</bdi> · {preset.label}
                      {agent.description ? ` · ${agent.description}` : ""}
                    </small>
                  </div>
                </div>
                <div className="bound-mail-actions">
                  <Badge tone={trustTone(agent.trustLevel)}>{agentTrustLabels[agent.trustLevel]}</Badge>
                  {agent.status !== "active" && <Badge tone="neutral">{agentStatusLabels[agent.status]}</Badge>}
                  {active && (
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      disabled={busy}
                      onClick={() => onDispatch(agent)}
                    >
                      派发任务
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    compact
                    disabled={busy}
                    onClick={() => { setNotice(""); setError(""); onOpenEdit(agent); }}
                  >
                    编辑
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    compact
                    disabled={busy}
                    onClick={() => void remove(agent)}
                  >
                    移除
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="external-bindings-empty">暂无外部 Agent</p>
      )}
    </Panel>
  );
}
