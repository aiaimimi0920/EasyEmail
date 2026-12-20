import type { Env, Identity } from "./contracts";
import { HttpError, json, readJson } from "./http";
import { requireScope, requireWriteScope } from "./identity";
import {
  boardTaskView,
  parseCreateBoardTask,
  parsePatchBoardTask,
} from "./board-task-model";
import {
  createBoardTaskRecord,
  deleteBoardTaskRecord,
  findOwnedBoardTask,
  listBoardTaskEvents,
  listBoardTasks,
  updateBoardTaskRecord,
} from "./board-task-store";
import {
  dispatchBoardTaskEmail,
  followupBoardTaskEmail,
  resolveTaskSenderAddress,
  syncBoardTaskReplies,
  verifyOwnedAgent,
} from "./board-task-dispatch";

const BOARD_TASK_PATH_RE = /^\/api\/v1\/board-tasks(?:\/([0-9a-f-]{36}|T-\d{4,9})(?:\/(dispatch|followup))?)?$/i;

export const isBoardTaskPath = (path: string) => BOARD_TASK_PATH_RE.test(path);

export async function boardTaskRoute(request: Request, env: Env, identity: Identity): Promise<Response> {
  const url = new URL(request.url);
  const match = BOARD_TASK_PATH_RE.exec(url.pathname);
  if (!match) throw new HttpError(404, "not_found");
  const [, rawId, action] = match;

  if (!rawId && request.method === "GET") {
    requireScope(identity, "agent-tasks:read");
    if (url.searchParams.get("syncReplies") === "1") {
      try { await syncBoardTaskReplies(env, identity.userId); } catch { /* Best-effort reply sync on read. */ }
    }
    const agentId = url.searchParams.get("agentId")?.trim() || null;
    const rows = await listBoardTasks(env, identity.userId, agentId);
    return json({ items: rows.map(row => boardTaskView(row)) });
  }

  if (!rawId && request.method === "POST") {
    requireWriteScope(request, env, identity, "agent-tasks:send");
    const input = parseCreateBoardTask(await readJson(request));
    await verifyOwnedAgent(env, identity.userId, input.agentServiceId);
    const senderAddress = await resolveTaskSenderAddress(env, identity.userId, input.senderKind, input.senderId);
    let task = await createBoardTaskRecord(env, identity.userId, input, senderAddress);
    if (input.dispatchMode === "now") {
      const key = request.headers.get("idempotency-key")?.trim() || `bt_${crypto.randomUUID().replace(/-/g, "")}`;
      task = await dispatchBoardTaskEmail(env, identity, task, "dispatch", key);
    }
    const events = await listBoardTaskEvents(env, identity.userId, task.id);
    return json({ task: boardTaskView(task, events) }, 201);
  }

  if (rawId && !action && request.method === "GET") {
    requireScope(identity, "agent-tasks:read");
    const row = await findOwnedBoardTask(env, identity.userId, rawId);
    const events = await listBoardTaskEvents(env, identity.userId, row.id);
    return json({ task: boardTaskView(row, events) });
  }

  if (rawId && !action && request.method === "PATCH") {
    requireWriteScope(request, env, identity, "agent-tasks:send");
    const row = await findOwnedBoardTask(env, identity.userId, rawId);
    const patch = parsePatchBoardTask(await readJson(request));
    const source = identity.kind === "apiKey" ? "api" : "manual";
    const defaultActor = identity.kind === "apiKey" ? `${row.agent_name} · API` : "我";
    const updated = await updateBoardTaskRecord(env, identity.userId, row, patch, source, defaultActor);
    const events = await listBoardTaskEvents(env, identity.userId, updated.id);
    return json({ task: boardTaskView(updated, events) });
  }

  if (rawId && !action && request.method === "DELETE") {
    requireWriteScope(request, env, identity, "agent-tasks:send");
    await deleteBoardTaskRecord(env, identity.userId, rawId);
    return json({ deleted: true });
  }

  if (rawId && action === "dispatch" && request.method === "POST") {
    requireWriteScope(request, env, identity, "agent-tasks:send");
    const row = await findOwnedBoardTask(env, identity.userId, rawId);
    const key = request.headers.get("idempotency-key")?.trim() || `bt_${crypto.randomUUID().replace(/-/g, "")}`;
    const updated = await dispatchBoardTaskEmail(env, identity, row, "dispatch", key);
    const events = await listBoardTaskEvents(env, identity.userId, updated.id);
    return json({ task: boardTaskView(updated, events) });
  }

  if (rawId && action === "followup" && request.method === "POST") {
    requireWriteScope(request, env, identity, "agent-tasks:send");
    const row = await findOwnedBoardTask(env, identity.userId, rawId);
    const body = await readJson(request);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 6000 || text.includes("\0")) throw new HttpError(400, "invalid_followup_text");
    const key = request.headers.get("idempotency-key")?.trim() || `bt_${crypto.randomUUID().replace(/-/g, "")}`;
    const updated = await followupBoardTaskEmail(env, identity, row, text, key);
    const events = await listBoardTaskEvents(env, identity.userId, updated.id);
    return json({ task: boardTaskView(updated, events) });
  }

  throw new HttpError(405, "method_not_allowed");
}
