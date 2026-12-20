import { Button, Notice } from "@neuro/ui";
import { useMemo, useState } from "react";
import { formatBoardSchedule, type BoardTask, type BoardTaskStatus } from "./board-tasks-api";
import type { BoardTasksController } from "./useBoardTasks";
import { TaskDetailDrawer } from "./TaskDetailDrawer";

const LANES: readonly { id: BoardTaskStatus; name: string }[] = [
  { id: "todo", name: "待派发" },
  { id: "running", name: "执行中" },
  { id: "review", name: "待确认" },
  { id: "done", name: "已完成" },
];

export function TaskSwimlaneBoard({
  controller,
  agentFilter,
  query,
  onOpenNewTask,
}: {
  controller: BoardTasksController;
  agentFilter: string;
  query: string;
  onOpenNewTask: () => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [overLane, setOverLane] = useState<BoardTaskStatus | null>(null);

  const visibleTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return controller.tasks.filter(task => {
      if (agentFilter !== "all" && task.agentServiceId !== agentFilter) return false;
      if (q && !`${task.code} ${task.title} ${task.summary} ${task.agentName} ${task.agentEmail}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [controller.tasks, agentFilter, query]);

  return (
    <section className="task-swimlane-shell" aria-label="任务泳道">
      <h1 className="n-sr-only" aria-label="任务工作区">任务</h1>
      {controller.error && (
        <div className="task-board-alert">
          <Notice role="alert" tone="danger">{controller.error}</Notice>
        </div>
      )}

      <div className="task-board-scroll">
        <div className="task-lanes-grid">
          {LANES.map(lane => {
            const laneTasks = visibleTasks.filter(t => t.status === lane.id);
            return (
              <section
                key={lane.id}
                className="task-lane"
                data-dragover={overLane === lane.id ? "true" : "false"}
                aria-label={lane.name}
                onDragOver={e => { e.preventDefault(); setOverLane(lane.id); }}
                onDragLeave={() => setOverLane(prev => (prev === lane.id ? null : prev))}
                onDrop={e => {
                  e.preventDefault();
                  setOverLane(null);
                  if (!dragId) return;
                  const target = controller.tasks.find(t => t.id === dragId);
                  setDragId(null);
                  if (target && target.status !== lane.id) void controller.moveTask(target.id, lane.id);
                }}
              >
                <header className="task-lane-head">
                  <span className="task-lane-title">
                    <span className={`task-lane-dot is-${lane.id}`} aria-hidden="true" />
                    <span>{lane.name}</span>
                  </span>
                  <span className="task-lane-count">{laneTasks.length}</span>
                </header>

                <div className="task-lane-cards">
                  {laneTasks.map(task => {
                    const cronLabel = formatBoardSchedule(task);
                    const isSelected = controller.selectedTask?.id === task.id;
                    return (
                      <article
                        key={task.id}
                        className="task-card"
                        data-selected={isSelected ? "true" : "false"}
                        draggable
                        onDragStart={() => setDragId(task.id)}
                        onDragEnd={() => { setDragId(null); setOverLane(null); }}
                      >
                        <Button
                          type="button"
                          variant="quiet"
                          className="task-card-open"
                          aria-label={`查看任务 #${task.code} ${task.title}`}
                          onClick={() => void controller.openTask(task.id)}
                          wrap
                        >
                          <span className="tc-top">
                            <span className="tc-id">#{task.code}</span>
                            <span className="tc-chips">
                              {cronLabel && <span className="tc-chip is-cron">↻ {cronLabel}</span>}
                              {task.lastSource === "api" && <span className="tc-chip is-api">API 更新</span>}
                              {task.lastSource === "reply" && <span className="tc-chip is-reply">收到回信</span>}
                            </span>
                          </span>
                          <span className="tc-title">{task.title}</span>
                          {task.summary && <span className="tc-sum">{task.summary}</span>}
                        </Button>

                        <footer className="tc-foot">
                          <span className="tc-agent" title={task.agentEmail}>
                            <span className="nm-dot is-agent" aria-hidden="true" />
                            <span className="tc-agent-name">{task.agentName}</span>
                          </span>
                          {task.status === "todo" ? (
                            <Button
                              type="button"
                              variant="quiet"
                              compact
                              className="tc-quick-btn"
                              onClick={() => void controller.dispatchTask(task.id)}
                            >
                              立即派发
                            </Button>
                          ) : task.status === "review" ? (
                            <Button
                              type="button"
                              variant="quiet"
                              compact
                              className="tc-quick-btn"
                              onClick={() => void controller.moveTask(task.id, "done")}
                            >
                              ✓ 完成
                            </Button>
                          ) : (
                            <span className="tc-id">{task.eventCount} 条记录</span>
                          )}
                        </footer>
                      </article>
                    );
                  })}

                  {lane.id === "todo" && (
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      className="task-lane-add"
                      onClick={onOpenNewTask}
                    >
                      + 添加任务
                    </Button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <TaskDetailDrawer
        task={controller.selectedTask}
        loading={controller.detailLoading}
        onClose={controller.closeTask}
        onMove={controller.moveTask}
        onDispatch={controller.dispatchTask}
        onFollowup={controller.sendFollowup}
        onDelete={controller.removeTask}
      />
    </section>
  );
}
