import { Button, Icon, Notice, Textarea } from "@neuro/ui";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "./api";
import { presetForAgent, type AgentDispatchPrefill, type AgentHubThread, type AgentNavKey } from "./agent-hub-model";
import type { AgentHubController } from "./useAgentHub";

function shortTime(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" });
}

export function AgentHubWorkspace({
  navKey,
  hub,
  onOpenDispatch,
  onOpenManage,
}: {
  navKey: AgentNavKey;
  hub: AgentHubController;
  onOpenDispatch: (prefill?: AgentDispatchPrefill) => void;
  onOpenManage: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [followup, setFollowup] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const followupKey = useRef<string | null>(null);

  const selectedAgent = navKey.startsWith("agent:")
    ? hub.agents.find(item => item.id === navKey.slice(6)) ?? null
    : null;

  const visibleThreads = useMemo(() => {
    if (navKey === "open") return hub.threads.filter(t => t.state === "open");
    if (navKey === "completed") return hub.threads.filter(t => t.state === "completed");
    if (navKey.startsWith("agent:")) {
      const aid = navKey.slice(6);
      return hub.threads.filter(t => t.agent.id === aid);
    }
    return hub.threads;
  }, [hub.threads, navKey]);

  const activeThread: AgentHubThread | null = useMemo(() => {
    if (!visibleThreads.length) return null;
    return visibleThreads.find(item => item.id === selectedId) ?? visibleThreads[0]!;
  }, [visibleThreads, selectedId]);

  useEffect(() => {
    if (activeThread) void hub.loadBodies(activeThread);
  }, [activeThread?.id, activeThread?.messages.length]);

  useEffect(() => {
    setFollowup("");
    setSendError("");
    followupKey.current = null;
  }, [activeThread?.id]);

  const headingTitle = selectedAgent ? selectedAgent.displayName
    : navKey === "open" ? "进行中任务"
    : navKey === "completed" ? "已完成任务"
    : "全部任务";

  async function submitFollowup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeThread || sending || !followup.trim()) return;
    const sourceId = activeThread.senderSourceId ?? hub.sendSources[0]?.id;
    if (!sourceId) {
      setSendError("当前没有已启用发信的邮箱");
      return;
    }
    const key = followupKey.current ?? crypto.randomUUID();
    followupKey.current = key;
    setSending(true);
    setSendError("");
    try {
      await hub.dispatchTask({
        agent: activeThread.agent,
        sourceId,
        subject: `Re: ${activeThread.subject}`,
        text: followup.trim(),
        idempotencyKey: key,
      });
      followupKey.current = null;
      setFollowup("");
    } catch (failure) {
      setSendError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="agent-hub-workspace" aria-label="Agent 任务工作区">
      <header className="workbench-heading agent-hub-heading">
        <div className="agent-hub-lead">
          <h1 aria-label="Agent工作区">{headingTitle}</h1>
          {selectedAgent && <code className="gw-code-badge">{selectedAgent.emailAddress}</code>}
        </div>
        <div className="agent-hub-actions">
          <Button type="button" variant="secondary" compact onClick={onOpenManage}>管理外部 Agent</Button>
          <Button
            type="button"
            variant="primary"
            compact
            onClick={() => onOpenDispatch(selectedAgent ? { agentId: selectedAgent.id } : undefined)}
          >
            <Icon name="plus" /><span>派发任务</span>
          </Button>
        </div>
      </header>

      {hub.error && <div className="agent-hub-banner"><Notice role="alert" tone="danger">{hub.error}</Notice></div>}

      <div className="agent-hub-split" data-reading={activeThread ? "true" : "false"}>
        <div className="agent-thread-list-pane">
          <div className="agent-list-bar">
            <span role="status">{hub.loading ? "同步中…" : `${visibleThreads.length} 条任务对话`}</span>
            <Button type="button" variant="quiet" compact disabled={hub.loading} onClick={hub.refresh}>刷新</Button>
          </div>
          {visibleThreads.length === 0 ? (
            <div className="agent-empty-pane">
              <p>暂无任务对话</p>
            </div>
          ) : (
            <ul className="agent-thread-list" aria-label="Agent 任务对话列表">
              {visibleThreads.map(thread => {
                const preset = presetForAgent(thread.agent.serviceKind, thread.agent.emailAddress);
                const last = thread.messages[thread.messages.length - 1]!;
                const active = activeThread?.id === thread.id;
                const statusLabel = thread.state === "completed" ? "已完成"
                  : last.direction === "incoming" ? "已回信" : "等待回信";
                const statusTone = thread.state === "completed" ? "ok"
                  : last.direction === "incoming" ? "signal" : "warn";
                return (
                  <li key={thread.id}>
                    <Button
                      type="button"
                      variant="quiet"
                      className="agent-thread-card"
                      data-active={active ? "true" : undefined}
                      onClick={() => setSelectedId(thread.id)}
                    >
                      <div className="agent-thread-top">
                        <span className="agent-thread-who">
                          <span className="agent-mini-badge" style={{ background: preset.bg, color: preset.color }} aria-hidden="true">
                            {preset.badge}
                          </span>
                          <span>{thread.agent.displayName}</span>
                        </span>
                        <time className="agent-thread-time">{shortTime(thread.updatedAt)}</time>
                      </div>
                      <strong className="agent-thread-subj">{thread.subject}</strong>
                      <span className="agent-thread-snip">
                        {last.direction === "outgoing" ? "我方：" : ""}{last.snippet}
                      </span>
                      <div className="agent-thread-meta">
                        <code className="gw-code-badge">{thread.senderAddress || "平台邮箱"}</code>
                        <span className="gw-inline-tag" data-tone={statusTone}>{statusLabel}</span>
                      </div>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="agent-thread-detail-pane">
          {!activeThread ? (
            <div className="agent-empty-pane"><p>选择一条任务对话</p></div>
          ) : (
            <>
              <div className="agent-detail-head">
                <div className="agent-detail-meta">
                  <h2>{activeThread.subject}</h2>
                  <span className="agent-detail-route">
                    {activeThread.senderAddress} ↔ {activeThread.agent.displayName} &lt;{activeThread.agent.emailAddress}&gt;
                  </span>
                </div>
                <div className="agent-detail-acts">
                  <Button type="button" variant="secondary" compact onClick={() => void hub.toggleThreadCompleted(activeThread)}>
                    {activeThread.state === "completed" ? "恢复进行中" : "标记完成"}
                  </Button>
                  <Button type="button" variant="quiet" compact onClick={hub.refresh}>刷新回信</Button>
                </div>
              </div>

              <div className="agent-timeline">
                {activeThread.messages.map(msg => {
                  const preset = presetForAgent(activeThread.agent.serviceKind, activeThread.agent.emailAddress);
                  const bodyText = hub.bodies[msg.key] ?? msg.snippet;
                  return (
                    <article key={msg.key} className={`agent-msg-card${msg.direction === "outgoing" ? " is-out" : ""}`}>
                      <header className="agent-msg-head">
                        <span className="agent-msg-who">
                          {msg.direction === "outgoing" ? (
                            <span className="gw-inline-tag" data-tone="warn">发给 Agent</span>
                          ) : (
                            <span className="agent-mini-badge" style={{ background: preset.bg, color: preset.color }} aria-hidden="true">
                              {preset.badge}
                            </span>
                          )}
                          <span className="agent-msg-addr">{msg.from} → {msg.to}</span>
                        </span>
                        <time className="agent-thread-time">{shortTime(msg.timestamp)}</time>
                      </header>
                      <pre className="agent-msg-body">{bodyText}</pre>
                    </article>
                  );
                })}
              </div>

              <form className="agent-followup-form" onSubmit={(e) => void submitFollowup(e)}>
                {sendError && <Notice role="alert" tone="danger">{sendError}</Notice>}
                <Textarea
                  aria-label="追问指令"
                  rows={2}
                  maxLength={6000}
                  required
                  disabled={sending || hub.sendSources.length === 0}
                  placeholder={`继续向 ${activeThread.agent.displayName} 发送后续指令…`}
                  value={followup}
                  onChange={e => { followupKey.current = null; setSendError(""); setFollowup(e.target.value); }}
                />
                <div className="agent-followup-foot">
                  <code className="gw-code-badge">
                    发件：{hub.sendSources.find(s => s.id === activeThread.senderSourceId)?.address ?? hub.sendSources[0]?.address ?? "未配置发信邮箱"}
                  </code>
                  <Button type="submit" variant="primary" compact disabled={sending || !followup.trim() || hub.sendSources.length === 0}>
                    发送追问
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
