import { HttpError } from "./http";

export type BoardTaskStatus = "todo" | "running" | "review" | "done";
export type BoardTaskSource = "manual" | "dispatch" | "reply" | "api" | "schedule";
export type BoardScheduleKind = "none" | "daily" | "weekly";
export type BoardEventKind = "created" | "dispatch" | "schedule" | "followup" | "reply" | "api" | "status";

export const BOARD_TASK_STATUSES: readonly BoardTaskStatus[] = ["todo", "running", "review", "done"];
export const BOARD_SCHEDULE_KINDS: readonly BoardScheduleKind[] = ["none", "daily", "weekly"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_RE = /^T-(\d{4,9})$/i;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface BoardTaskRow {
  id: string;
  user_id: string;
  seq_number: number;
  agent_service_id: string;
  agent_name: string;
  agent_email: string;
  agent_kind: string;
  sender_kind: "platform" | "normal";
  sender_id: string;
  sender_address: string;
  title: string;
  prompt: string;
  status: BoardTaskStatus;
  last_source: BoardTaskSource | null;
  summary: string;
  schedule_kind: BoardScheduleKind;
  schedule_weekday: number | null;
  schedule_time: string | null;
  schedule_tz_offset_min: number;
  next_run_at: number | null;
  last_dispatched_at: number | null;
  last_reply_key: string | null;
  event_count: number;
  created_at: number;
  updated_at: number;
}

export interface BoardTaskEventRow {
  id: string;
  task_id: string;
  user_id: string;
  kind: BoardEventKind;
  actor: string;
  summary: string;
  detail: string;
  status_after: BoardTaskStatus | null;
  created_at: number;
}

export interface CreateBoardTaskInput {
  agentServiceId: string;
  senderKind: "platform" | "normal";
  senderId: string;
  title: string;
  prompt: string;
  dispatchMode: "now" | "todo" | "cron";
  scheduleKind: BoardScheduleKind;
  scheduleWeekday: number | null;
  scheduleTime: string | null;
  scheduleTzOffsetMin: number;
}

export interface PatchBoardTaskInput {
  status?: BoardTaskStatus;
  summary?: string;
  detail?: string;
  actor?: string;
  title?: string;
  prompt?: string;
  scheduleKind?: BoardScheduleKind;
  scheduleWeekday?: number | null;
  scheduleTime?: string | null;
  scheduleTzOffsetMin?: number;
}

export function formatTaskCode(seq: number): string {
  return `T-${seq}`;
}

export function parseTaskIdentifier(raw: string): { kind: "uuid"; id: string } | { kind: "seq"; seq: number } | null {
  if (UUID_RE.test(raw)) return { kind: "uuid", id: raw.toLowerCase() };
  const match = CODE_RE.exec(raw);
  if (match) return { kind: "seq", seq: Number(match[1]) };
  return null;
}

export function parseSchedule(
  kindRaw: unknown,
  weekdayRaw: unknown,
  timeRaw: unknown,
  tzRaw: unknown,
): { scheduleKind: BoardScheduleKind; scheduleWeekday: number | null; scheduleTime: string | null; scheduleTzOffsetMin: number } {
  const kind = (kindRaw ?? "none") as string;
  if (!BOARD_SCHEDULE_KINDS.includes(kind as BoardScheduleKind)) throw new HttpError(400, "invalid_schedule");
  const tzOffset = tzRaw === undefined || tzRaw === null ? 480 : Number(tzRaw);
  if (!Number.isSafeInteger(tzOffset) || tzOffset < -720 || tzOffset > 840) throw new HttpError(400, "invalid_schedule");
  if (kind === "none") return { scheduleKind: "none", scheduleWeekday: null, scheduleTime: null, scheduleTzOffsetMin: tzOffset };
  const time = typeof timeRaw === "string" ? timeRaw.trim() : "";
  if (!TIME_RE.test(time)) throw new HttpError(400, "invalid_schedule");
  if (kind === "daily") return { scheduleKind: "daily", scheduleWeekday: null, scheduleTime: time, scheduleTzOffsetMin: tzOffset };
  const weekday = Number(weekdayRaw);
  if (!Number.isSafeInteger(weekday) || weekday < 0 || weekday > 6) throw new HttpError(400, "invalid_schedule");
  return { scheduleKind: "weekly", scheduleWeekday: weekday, scheduleTime: time, scheduleTzOffsetMin: tzOffset };
}

export function computeNextRunAt(
  kind: BoardScheduleKind,
  weekday: number | null,
  time: string | null,
  tzOffsetMin: number,
  nowSec: number,
): number | null {
  if (kind === "none" || !time) return null;
  const match = TIME_RE.exec(time);
  if (!match) return null;
  const targetHour = Number(match[1]);
  const targetMin = Number(match[2]);
  const offsetMs = tzOffsetMin * 60_000;
  const shiftedNow = new Date(nowSec * 1000 + offsetMs);
  const baseUtc = Date.UTC(shiftedNow.getUTCFullYear(), shiftedNow.getUTCMonth(), shiftedNow.getUTCDate(), targetHour, targetMin, 0);
  let candidateMs = baseUtc - offsetMs;
  if (kind === "daily") {
    if (candidateMs <= nowSec * 1000 + 30_000) candidateMs += 86_400_000;
    return Math.floor(candidateMs / 1000);
  }
  const targetDay = weekday ?? 1;
  const currentDay = shiftedNow.getUTCDay();
  let deltaDays = (targetDay - currentDay + 7) % 7;
  if (deltaDays === 0 && candidateMs <= nowSec * 1000 + 30_000) deltaDays = 7;
  return Math.floor((candidateMs + deltaDays * 86_400_000) / 1000);
}

export function parseCreateBoardTask(body: Record<string, unknown>): CreateBoardTaskInput {
  const agentServiceId = typeof body.agentServiceId === "string" ? body.agentServiceId.trim() : "";
  const senderKind = body.senderKind === "normal" ? "normal" : body.senderKind === "platform" ? "platform" : "";
  const senderId = typeof body.senderId === "string" ? body.senderId.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const dispatchMode = body.dispatchMode === "todo" ? "todo" : body.dispatchMode === "cron" ? "cron" : "now";
  if (!UUID_RE.test(agentServiceId) || !senderKind || !UUID_RE.test(senderId)) throw new HttpError(400, "invalid_board_task_request");
  if (!title || title.length > 160 || /[\x00-\x1f\x7f]/.test(title)) throw new HttpError(400, "invalid_board_task_title");
  if (!prompt || prompt.length > 6000 || prompt.includes("\0")) throw new HttpError(400, "invalid_board_task_prompt");
  const schedule = dispatchMode === "cron"
    ? parseSchedule(body.scheduleKind ?? "daily", body.scheduleWeekday, body.scheduleTime ?? "09:00", body.scheduleTzOffsetMin)
    : { scheduleKind: "none" as const, scheduleWeekday: null, scheduleTime: null, scheduleTzOffsetMin: 480 };
  if (dispatchMode === "cron" && schedule.scheduleKind === "none") throw new HttpError(400, "invalid_schedule");
  return { agentServiceId, senderKind, senderId, title, prompt, dispatchMode, ...schedule };
}

export function parsePatchBoardTask(body: Record<string, unknown>): PatchBoardTaskInput {
  const patch: PatchBoardTaskInput = {};
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !BOARD_TASK_STATUSES.includes(body.status as BoardTaskStatus)) throw new HttpError(400, "invalid_board_task_status");
    patch.status = body.status as BoardTaskStatus;
  }
  if (body.summary !== undefined) {
    if (typeof body.summary !== "string" || body.summary.length > 500 || body.summary.includes("\0")) throw new HttpError(400, "invalid_board_task_request");
    patch.summary = body.summary.trim();
  }
  if (body.detail !== undefined) {
    if (typeof body.detail !== "string" || body.detail.length > 4000 || body.detail.includes("\0")) throw new HttpError(400, "invalid_board_task_request");
    patch.detail = body.detail.trim();
  }
  if (body.actor !== undefined) {
    if (typeof body.actor !== "string" || body.actor.length > 80 || /[\x00-\x1f\x7f]/.test(body.actor)) throw new HttpError(400, "invalid_board_task_request");
    patch.actor = body.actor.trim();
  }
  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 160 || /[\x00-\x1f\x7f]/.test(body.title)) throw new HttpError(400, "invalid_board_task_title");
    patch.title = body.title.trim();
  }
  if (body.prompt !== undefined) {
    if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.trim().length > 6000 || body.prompt.includes("\0")) throw new HttpError(400, "invalid_board_task_prompt");
    patch.prompt = body.prompt.trim();
  }
  if (body.scheduleKind !== undefined) {
    Object.assign(patch, parseSchedule(body.scheduleKind, body.scheduleWeekday, body.scheduleTime, body.scheduleTzOffsetMin));
  }
  if (Object.keys(patch).length === 0) throw new HttpError(400, "invalid_board_task_request");
  return patch;
}

export function boardTaskView(row: BoardTaskRow, events?: BoardTaskEventRow[]) {
  return {
    id: row.id,
    code: formatTaskCode(row.seq_number),
    seqNumber: row.seq_number,
    agentServiceId: row.agent_service_id,
    agentName: row.agent_name,
    agentEmail: row.agent_email,
    agentKind: row.agent_kind,
    senderKind: row.sender_kind,
    senderId: row.sender_id,
    senderAddress: row.sender_address,
    title: row.title,
    prompt: row.prompt,
    status: row.status,
    lastSource: row.last_source,
    summary: row.summary,
    scheduleKind: row.schedule_kind,
    scheduleWeekday: row.schedule_weekday,
    scheduleTime: row.schedule_time,
    scheduleTzOffsetMin: row.schedule_tz_offset_min,
    nextRunAt: row.next_run_at,
    lastDispatchedAt: row.last_dispatched_at,
    eventCount: row.event_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(events ? {
      events: events.map(e => ({
        id: e.id,
        kind: e.kind,
        actor: e.actor,
        summary: e.summary,
        detail: e.detail,
        statusAfter: e.status_after,
        createdAt: e.created_at,
      })),
    } : {}),
  };
}
