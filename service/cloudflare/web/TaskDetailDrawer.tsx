import { Button, IconButton, Input, Notice, SegmentedControl } from "@neuro/ui";
import { useEffect, useState, type FormEvent } from "react";
import { dateText, errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";
import { formatBoardSchedule, type BoardTask, type BoardTaskStatus } from "./board-tasks-api";

const STATUS_OPTIONS = [
  { value: "todo", label: "待派发" },
  { value: "running", label: "执行中" },
  { value: "review", label: "待确认" },
  { value: "done", label: "已完成" },
];

export function TaskDetailDrawer({
  task,
  loading,
  onClose,
  onMove,
  onDispatch,
  onFollowup,
  onDelete,
}: {
  task: BoardTask | null;
  loading: boolean;
  onClose: () => void;
  onMove: (taskId: string, status: BoardTaskStatus) => Promise<void>;
  onDispatch: (taskId: string) => Promise<void>;
  onFollowup: (taskId: string, text: string) => Promise<void>;
  onDelete: (taskId: string) => Promise<void>;
}) {
  const [followText, setFollowText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const confirm = useConfirmation([task?.id]);

  useEffect(() => {
    setFollowText("");
    setError("");
  }, [task?.id]);

  useEffect(() => {
    if (!task) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [task, onClose]);

  if (!task) return null;
  const cronLabel = formatBoardSchedule(task);

  async function submitFollowup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!task || !followText.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      await onFollowup(task.id, followText.trim());
      setFollowText("");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  async function handleDelete() {
    if (!task) return;
    const ok = await confirm(`确认删除任务 #${task.code}「${task.title}」？`);
    if (!ok) return;
    try {
      await onDelete(task.id);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return (
    <div
      className="task-drawer-backdrop"
      role="presentation"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <aside className="task-drawer" role="dialog" aria-label={`任务详情 #${task.code}`}>
        <header className="task-drawer-head">
          <div className="task-drawer-id-row">
            <span className="tc-id">#{task.code}</span>
            {cronLabel && <span className="tc-chip is-cron">↻ {cronLabel}</span>}
          </div>
          <div className="task-drawer-head-acts">
            <Button type="button" variant="quiet" compact onClick={() => void handleDelete()}>删除</Button>
            <IconButton type="button" variant="quiet" compact className="topbar-icon-btn" label="关闭任务详情" onClick={onClose}>
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </IconButton>
          </div>
        </header>

        <div className="task-drawer-body">
          <h2 className="task-drawer-title">{task.title}</h2>

          <div className="task-drawer-agent-row">
            <span className="tc-agent">
              <span className="nm-dot is-agent" aria-hidden="true" />
              <strong>{task.agentName}</strong>
              <span className="task-drawer-email">{task.agentEmail}</span>
            </span>
            {task.status === "todo" && (
              <Button type="button" variant="primary" compact onClick={() => void onDispatch(task.id)}>
                立即派发
              </Button>
            )}
          </div>

          <SegmentedControl
            name={`task-status-${task.id}`}
            label="任务状态"
            hideLabel
            value={task.status}
            options={STATUS_OPTIONS}
            onValueChange={next => void onMove(task.id, next as BoardTaskStatus)}
          />

          <div className="task-drawer-prompt">{task.prompt}</div>

          {error && <Notice role="alert" tone="danger">{error}</Notice>}
          {loading && !task.events && <Notice role="status" tone="info">读取任务记录…</Notice>}

          <div className="task-timeline">
            {(task.events ?? []).map(ev => (
              <div key={ev.id} className="task-tl-item">
                <div className="task-tl-head">
                  <strong>{ev.actor}</strong>
                  <time className="tc-id">{dateText(ev.createdAt)}</time>
                </div>
                <div className="task-tl-sum">{ev.summary}</div>
                {ev.detail && <div className="task-tl-detail">{ev.detail}</div>}
              </div>
            ))}
          </div>
        </div>

        <form className="task-drawer-foot" onSubmit={e => void submitFollowup(e)}>
          <Input
            aria-label="发送追问邮件"
            placeholder="给 Agent 发送追问邮件…"
            value={followText}
            onChange={e => setFollowText(e.target.value)}
            disabled={sending}
          />
          <Button type="submit" variant="primary" compact disabled={sending || !followText.trim()}>
            {sending ? "发送中…" : "发送"}
          </Button>
        </form>
      </aside>
    </div>
  );
}
