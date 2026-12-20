import { unixNow, type Env } from "./contracts";
import { HttpError } from "./http";
import {
  computeNextRunAt,
  parseTaskIdentifier,
  type BoardEventKind,
  type BoardTaskEventRow,
  type BoardTaskRow,
  type BoardTaskSource,
  type BoardTaskStatus,
  type CreateBoardTaskInput,
  type PatchBoardTaskInput,
} from "./board-task-model";

const TASK_SELECT = `SELECT t.*,
  s.display_name AS agent_name,
  s.email_address AS agent_email,
  s.service_kind AS agent_kind,
  (SELECT COUNT(*) FROM board_task_events e WHERE e.task_id = t.id) AS event_count
  FROM board_tasks t
  JOIN agent_services s ON s.user_id = t.user_id AND s.id = t.agent_service_id`;

export async function listBoardTasks(env: Env, userId: string, agentServiceId?: string | null): Promise<BoardTaskRow[]> {
  const filter = agentServiceId ? "AND t.agent_service_id = ?" : "";
  const binds = agentServiceId ? [userId, agentServiceId] : [userId];
  const { results } = await env.DB.prepare(
    `${TASK_SELECT} WHERE t.user_id = ? ${filter} ORDER BY t.updated_at DESC, t.seq_number DESC LIMIT 200`,
  ).bind(...binds).all<BoardTaskRow>();
  return results;
}

export async function findOwnedBoardTask(env: Env, userId: string, rawId: string): Promise<BoardTaskRow> {
  const parsed = parseTaskIdentifier(rawId);
  if (!parsed) throw new HttpError(404, "not_found");
  const clause = parsed.kind === "uuid" ? "t.id = ?" : "t.seq_number = ?";
  const value = parsed.kind === "uuid" ? parsed.id : parsed.seq;
  const row = await env.DB.prepare(`${TASK_SELECT} WHERE t.user_id = ? AND ${clause}`)
    .bind(userId, value).first<BoardTaskRow>();
  if (!row) throw new HttpError(404, "not_found");
  return row;
}

export async function listBoardTaskEvents(env: Env, userId: string, taskId: string): Promise<BoardTaskEventRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM board_task_events WHERE user_id = ? AND task_id = ? ORDER BY created_at ASC, id ASC LIMIT 200",
  ).bind(userId, taskId).all<BoardTaskEventRow>();
  return results;
}

export async function appendBoardTaskEvent(
  env: Env,
  params: {
    taskId: string;
    userId: string;
    kind: BoardEventKind;
    actor: string;
    summary: string;
    detail?: string;
    statusAfter?: BoardTaskStatus | null;
    now?: number;
  },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO board_task_events (id, task_id, user_id, kind, actor, summary, detail, status_after, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(),
    params.taskId,
    params.userId,
    params.kind,
    params.actor,
    params.summary,
    params.detail ?? "",
    params.statusAfter ?? null,
    params.now ?? unixNow(),
  ).run();
}

export async function createBoardTaskRecord(
  env: Env,
  userId: string,
  input: CreateBoardTaskInput,
  senderAddress: string,
): Promise<BoardTaskRow> {
  const now = unixNow();
  const id = crypto.randomUUID();
  const initialStatus: BoardTaskStatus = input.dispatchMode === "todo" ? "todo" : "running";
  const nextRunAt = input.scheduleKind !== "none"
    ? computeNextRunAt(input.scheduleKind, input.scheduleWeekday, input.scheduleTime, input.scheduleTzOffsetMin, now)
    : null;
  const summary = input.dispatchMode === "todo"
    ? "待派发"
    : input.dispatchMode === "cron"
      ? "已启用定期派发"
      : "准备发信派发…";

  for (let attempt = 0; attempt < 4; attempt++) {
    const seqRow = await env.DB.prepare(
      "SELECT COALESCE(MAX(seq_number), 1000) + 1 AS next_seq FROM board_tasks WHERE user_id = ?",
    ).bind(userId).first<{ next_seq: number }>();
    const seq = seqRow?.next_seq ?? 1001;
    try {
      await env.DB.prepare(
        `INSERT INTO board_tasks (
          id, user_id, seq_number, agent_service_id, sender_kind, sender_id, sender_address,
          title, prompt, status, last_source, summary,
          schedule_kind, schedule_weekday, schedule_time, schedule_tz_offset_min, next_run_at,
          last_dispatched_at, last_reply_key, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
      ).bind(
        id, userId, seq, input.agentServiceId, input.senderKind, input.senderId, senderAddress,
        input.title, input.prompt, initialStatus, "manual", summary,
        input.scheduleKind, input.scheduleWeekday, input.scheduleTime, input.scheduleTzOffsetMin, nextRunAt,
        now, now,
      ).run();
      await appendBoardTaskEvent(env, {
        taskId: id,
        userId,
        kind: "created",
        actor: "我",
        summary: input.dispatchMode === "todo" ? "创建任务（待派发）" : "创建任务",
        detail: input.prompt,
        statusAfter: initialStatus,
        now,
      });
      return findOwnedBoardTask(env, userId, id);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (attempt < 3 && msg.includes("UNIQUE")) continue;
      throw error;
    }
  }
  throw new HttpError(503, "board_task_storage_failed");
}

export async function updateBoardTaskRecord(
  env: Env,
  userId: string,
  row: BoardTaskRow,
  patch: PatchBoardTaskInput,
  source: BoardTaskSource,
  defaultActor: string,
): Promise<BoardTaskRow> {
  const now = unixNow();
  const nextStatus = patch.status ?? row.status;
  const nextTitle = patch.title ?? row.title;
  const nextPrompt = patch.prompt ?? row.prompt;
  const nextSummary = patch.summary !== undefined
    ? patch.summary
    : (patch.status && patch.status !== row.status ? statusSummaryText(source, patch.status) : row.summary);
  const nextKind = patch.scheduleKind ?? row.schedule_kind;
  const nextWeekday = patch.scheduleKind !== undefined ? (patch.scheduleWeekday ?? null) : row.schedule_weekday;
  const nextTime = patch.scheduleKind !== undefined ? (patch.scheduleTime ?? null) : row.schedule_time;
  const nextTz = patch.scheduleTzOffsetMin ?? row.schedule_tz_offset_min;
  const nextRunAt = patch.scheduleKind !== undefined
    ? computeNextRunAt(nextKind, nextWeekday, nextTime, nextTz, now)
    : row.next_run_at;

  await env.DB.prepare(
    `UPDATE board_tasks
     SET title = ?, prompt = ?, status = ?, last_source = ?, summary = ?,
         schedule_kind = ?, schedule_weekday = ?, schedule_time = ?, schedule_tz_offset_min = ?, next_run_at = ?,
         updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).bind(
    nextTitle, nextPrompt, nextStatus, source, nextSummary,
    nextKind, nextWeekday, nextTime, nextTz, nextRunAt,
    now, row.id, userId,
  ).run();

  const eventKind: BoardEventKind = source === "api" ? "api" : "status";
  const actor = patch.actor || defaultActor;
  const eventSummary = patch.summary || statusSummaryText(source, nextStatus);
  await appendBoardTaskEvent(env, {
    taskId: row.id,
    userId,
    kind: eventKind,
    actor,
    summary: eventSummary,
    detail: patch.detail ?? "",
    statusAfter: nextStatus,
    now,
  });
  return findOwnedBoardTask(env, userId, row.id);
}

export async function deleteBoardTaskRecord(env: Env, userId: string, rawId: string): Promise<void> {
  const row = await findOwnedBoardTask(env, userId, rawId);
  await env.DB.prepare("DELETE FROM board_tasks WHERE id = ? AND user_id = ?").bind(row.id, userId).run();
}

function statusSummaryText(source: BoardTaskSource, status: BoardTaskStatus): string {
  const label = status === "todo" ? "待派发" : status === "running" ? "执行中" : status === "review" ? "待确认" : "已完成";
  if (source === "api") return `API 更新状态为「${label}」`;
  return `状态已调整为「${label}」`;
}
