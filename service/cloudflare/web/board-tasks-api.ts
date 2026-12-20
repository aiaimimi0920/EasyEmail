import { api } from "./api";

export type BoardTaskStatus = "todo" | "running" | "review" | "done";
export type BoardTaskSource = "manual" | "dispatch" | "reply" | "api" | "schedule";
export type BoardScheduleKind = "none" | "daily" | "weekly";

export interface BoardTaskEvent {
  id: string;
  kind: "created" | "dispatch" | "schedule" | "followup" | "reply" | "api" | "status";
  actor: string;
  summary: string;
  detail: string;
  statusAfter: BoardTaskStatus | null;
  createdAt: number;
}

export interface BoardTask {
  id: string;
  code: string;
  seqNumber: number;
  agentServiceId: string;
  agentName: string;
  agentEmail: string;
  agentKind: string;
  senderKind: "platform" | "normal";
  senderId: string;
  senderAddress: string;
  title: string;
  prompt: string;
  status: BoardTaskStatus;
  lastSource: BoardTaskSource | null;
  summary: string;
  scheduleKind: BoardScheduleKind;
  scheduleWeekday: number | null;
  scheduleTime: string | null;
  scheduleTzOffsetMin: number;
  nextRunAt: number | null;
  lastDispatchedAt: number | null;
  eventCount: number;
  createdAt: number;
  updatedAt: number;
  events?: BoardTaskEvent[];
}

export interface CreateBoardTaskPayload {
  agentServiceId: string;
  senderKind: "platform" | "normal";
  senderId: string;
  title: string;
  prompt: string;
  dispatchMode: "now" | "todo" | "cron";
  scheduleKind?: BoardScheduleKind;
  scheduleWeekday?: number | null;
  scheduleTime?: string | null;
  scheduleTzOffsetMin?: number;
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function formatBoardSchedule(task: Pick<BoardTask, "scheduleKind" | "scheduleWeekday" | "scheduleTime">): string | null {
  if (task.scheduleKind === "none" || !task.scheduleTime) return null;
  if (task.scheduleKind === "daily") return `每天 ${task.scheduleTime}`;
  const day = WEEKDAYS[task.scheduleWeekday ?? 1] ?? "周一";
  return `每${day} ${task.scheduleTime}`;
}

export async function fetchBoardTasks(opts?: { agentId?: string; syncReplies?: boolean }): Promise<BoardTask[]> {
  const params = new URLSearchParams();
  if (opts?.agentId) params.set("agentId", opts.agentId);
  if (opts?.syncReplies) params.set("syncReplies", "1");
  const qs = params.toString();
  const res = await api<{ items: BoardTask[] }>(`/board-tasks${qs ? `?${qs}` : ""}`);
  return res.items;
}

export async function fetchBoardTaskDetail(idOrCode: string): Promise<BoardTask> {
  const res = await api<{ task: BoardTask }>(`/board-tasks/${encodeURIComponent(idOrCode)}`);
  return res.task;
}

export async function createBoardTask(payload: CreateBoardTaskPayload, idempotencyKey?: string): Promise<BoardTask> {
  const res = await api<{ task: BoardTask }>(
    "/board-tasks",
    "POST",
    payload,
    idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
  );
  return res.task;
}

export async function patchBoardTask(
  idOrCode: string,
  patch: Partial<{ status: BoardTaskStatus; summary: string; title: string; prompt: string }>,
): Promise<BoardTask> {
  const res = await api<{ task: BoardTask }>(`/board-tasks/${encodeURIComponent(idOrCode)}`, "PATCH", patch);
  return res.task;
}

export async function dispatchBoardTask(idOrCode: string, idempotencyKey: string): Promise<BoardTask> {
  const res = await api<{ task: BoardTask }>(
    `/board-tasks/${encodeURIComponent(idOrCode)}/dispatch`,
    "POST",
    {},
    { "idempotency-key": idempotencyKey },
  );
  return res.task;
}

export async function followupBoardTask(idOrCode: string, text: string, idempotencyKey: string): Promise<BoardTask> {
  const res = await api<{ task: BoardTask }>(
    `/board-tasks/${encodeURIComponent(idOrCode)}/followup`,
    "POST",
    { text },
    { "idempotency-key": idempotencyKey },
  );
  return res.task;
}

export async function deleteBoardTask(idOrCode: string): Promise<void> {
  await api(`/board-tasks/${encodeURIComponent(idOrCode)}`, "DELETE");
}
