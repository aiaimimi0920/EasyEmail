import { unixNow, type Env, type Identity } from "./contracts";
import { HttpError } from "./http";
import { executeSend } from "./send-message";
import { sendInputData } from "./send-input";
import { executeNormalSend } from "./normal-send";
import { normalSendInput } from "./normal-send-input";
import { normalAccount } from "./normal-account-store";
import { smtpConfig } from "./smtp-config-store";
import { computeNextRunAt, formatTaskCode, type BoardTaskRow } from "./board-task-model";
import { appendBoardTaskEvent, findOwnedBoardTask } from "./board-task-store";
import { isMissingTableError } from "./schema-capabilities";

export async function resolveTaskSenderAddress(
  env: Env,
  userId: string,
  senderKind: "platform" | "normal",
  senderId: string,
): Promise<string> {
  if (senderKind === "platform") {
    const box = await env.DB.prepare(
      "SELECT address FROM mailboxes WHERE id = ? AND user_id = ? AND status = 'active' AND disabled_at IS NULL AND released_at IS NULL",
    ).bind(senderId, userId).first<{ address: string }>();
    if (!box) throw new HttpError(409, "sender_mailbox_unavailable");
    return box.address;
  }
  const acc = await normalAccount(env, userId, senderId);
  if (!acc || acc.deleted_at !== null || !acc.enabled) throw new HttpError(409, "sender_account_unavailable");
  const smtp = await smtpConfig(env, userId, senderId);
  if (!smtp || !smtp.enabled || !smtp.credential_cipher || smtp.account_revision !== acc.revision) {
    throw new HttpError(409, "sender_smtp_unavailable");
  }
  return acc.email_address;
}

export async function verifyOwnedAgent(env: Env, userId: string, agentServiceId: string): Promise<{ id: string; display_name: string; email_address: string }> {
  const row = await env.DB.prepare(
    "SELECT id, display_name, email_address FROM agent_services WHERE id = ? AND user_id = ? AND status = 'active' AND trust_level != 'blocked'",
  ).bind(agentServiceId, userId).first<{ id: string; display_name: string; email_address: string }>();
  if (!row) throw new HttpError(404, "agent_service_not_found");
  return row;
}

async function sendTaskEmail(
  env: Env,
  identity: Identity,
  row: BoardTaskRow,
  subject: string,
  text: string,
  idempotencyKey: string,
): Promise<void> {
  if (row.sender_kind === "platform") {
    const input = sendInputData({ to: row.agent_email, subject, text }, idempotencyKey);
    const res = await executeSend(env, identity, row.sender_id, input);
    const data = await res.json() as { outgoing?: { state?: string; error?: string | null } };
    if (data.outgoing?.state !== "accepted") {
      throw new HttpError(data.outgoing?.state === "rejected" ? 409 : 502, data.outgoing?.error || "send_outcome_unknown");
    }
    return;
  }
  const acc = await normalAccount(env, identity.userId, row.sender_id);
  if (!acc || acc.deleted_at !== null || !acc.enabled) throw new HttpError(409, "sender_account_unavailable");
  const smtp = await smtpConfig(env, identity.userId, row.sender_id);
  if (!smtp || !smtp.enabled || !smtp.credential_cipher || smtp.account_revision !== acc.revision) {
    throw new HttpError(409, "sender_smtp_unavailable");
  }
  const input = normalSendInput({
    expectedRevision: acc.revision,
    smtpRevision: smtp.revision,
    to: row.agent_email,
    subject,
    text,
  }, idempotencyKey);
  const res = await executeNormalSend(env, identity, row.sender_id, input);
  const data = await res.json() as { outgoing?: { state?: string; error?: string | null } };
  if (data.outgoing?.state !== "accepted") {
    throw new HttpError(data.outgoing?.state === "rejected" ? 409 : 502, data.outgoing?.error || "smtp_outcome_unknown");
  }
}

export async function dispatchBoardTaskEmail(
  env: Env,
  identity: Identity,
  row: BoardTaskRow,
  kind: "dispatch" | "schedule",
  idempotencyKey: string,
): Promise<BoardTaskRow> {
  const code = formatTaskCode(row.seq_number);
  const subject = `${row.title} [#${code}]`.slice(0, 200);
  const body = `[Task #${code}]\n\n${row.prompt}`;
  await sendTaskEmail(env, identity, row, subject, body, idempotencyKey);
  const now = unixNow();
  const summary = kind === "schedule"
    ? `定时已派发至 ${row.agent_name}，等待回信或 API 回写`
    : `已发信派发至 ${row.agent_name}，等待回信或 API 回写`;
  await env.DB.prepare(
    `UPDATE board_tasks SET status = 'running', last_source = ?, summary = ?, last_dispatched_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).bind(kind, summary, now, now, row.id, identity.userId).run();
  await appendBoardTaskEvent(env, {
    taskId: row.id,
    userId: identity.userId,
    kind,
    actor: kind === "schedule" ? "定时触发" : "我",
    summary: kind === "schedule" ? `定时发信派发至 ${row.agent_email}` : `发信派发至 ${row.agent_email}`,
    detail: row.prompt,
    statusAfter: "running",
    now,
  });
  return findOwnedBoardTask(env, identity.userId, row.id);
}

export async function followupBoardTaskEmail(
  env: Env,
  identity: Identity,
  row: BoardTaskRow,
  text: string,
  idempotencyKey: string,
): Promise<BoardTaskRow> {
  const code = formatTaskCode(row.seq_number);
  const subject = `Re: ${row.title} [#${code}]`.slice(0, 200);
  await sendTaskEmail(env, identity, row, subject, text, idempotencyKey);
  const now = unixNow();
  const summary = `已发送追问邮件给 ${row.agent_name}`;
  await env.DB.prepare(
    `UPDATE board_tasks SET status = 'running', last_source = 'dispatch', summary = ?, last_dispatched_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).bind(summary, now, now, row.id, identity.userId).run();
  await appendBoardTaskEvent(env, {
    taskId: row.id,
    userId: identity.userId,
    kind: "followup",
    actor: "我 · 追问",
    summary,
    detail: text,
    statusAfter: "running",
    now,
  });
  return findOwnedBoardTask(env, identity.userId, row.id);
}

function extractEmail(raw: string): string {
  const angle = /<([^<>\s]+@[^<>\s]+)>/.exec(raw);
  if (angle) return angle[1]!.trim().toLowerCase();
  const bare = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(raw);
  return bare ? bare[0].trim().toLowerCase() : raw.trim().toLowerCase();
}

function cleanSnippet(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 180 ? `${flat.slice(0, 179)}…` : flat;
}

export async function syncBoardTaskReplies(env: Env, userId: string): Promise<number> {
  const { results: tasks } = await env.DB.prepare(
    `SELECT t.*, s.display_name AS agent_name, s.email_address AS agent_email, s.service_kind AS agent_kind, 0 AS event_count
     FROM board_tasks t
     JOIN agent_services s ON s.user_id = t.user_id AND s.id = t.agent_service_id
     WHERE t.user_id = ? AND t.status IN ('running', 'review')
     ORDER BY t.updated_at DESC LIMIT 200`,
  ).bind(userId).all<BoardTaskRow>();
  if (!tasks.length) return 0;
  const agentEmails = new Set(tasks.map(t => t.agent_email.trim().toLowerCase()));
  const minTime = Math.min(...tasks.map(t => t.last_dispatched_at ?? t.created_at)) - 60;

  interface CandidateMail { key: string; sender: string; subject: string; body: string; at: number }
  const candidates: CandidateMail[] = [];

  const platformRows = await env.DB.prepare(
    `SELECT id, sender, subject, SUBSTR(text_body, 1, 1500) AS body, COALESCE(received_at, observed_at) AS at
     FROM messages WHERE user_id = ? AND COALESCE(received_at, observed_at) >= ?
     ORDER BY COALESCE(received_at, observed_at) DESC LIMIT 120`,
  ).bind(userId, minTime).all<{ id: string; sender: string; subject: string; body: string; at: number }>();
  for (const r of platformRows.results) {
    const email = extractEmail(r.sender);
    if (agentEmails.has(email)) candidates.push({ key: `p:${r.id}`, sender: email, subject: r.subject, body: r.body, at: r.at });
  }

  const normalRows = await env.DB.prepare(
    `SELECT m.id, p.sender, p.subject, SUBSTR(p.text_body, 1, 1500) AS body, m.received_at AS at
     FROM normal_inbox_messages m
     JOIN normal_accounts a ON a.id = m.account_id
     JOIN normal_inbox_search p ON p.message_id = m.id AND p.content_sha256 = m.content_sha256
     WHERE a.user_id = ? AND a.deleted_at IS NULL AND m.received_at >= ?
     ORDER BY m.received_at DESC LIMIT 120`,
  ).bind(userId, minTime).all<{ id: string; sender: string; subject: string; body: string; at: number }>();
  for (const r of normalRows.results) {
    const email = extractEmail(r.sender);
    if (agentEmails.has(email)) candidates.push({ key: `n:${r.id}`, sender: email, subject: r.subject, body: r.body, at: r.at });
  }

  candidates.sort((a, b) => b.at - a.at || b.key.localeCompare(a.key));

  let matched = 0;
  for (const task of tasks) {
    const agentEmail = task.agent_email.trim().toLowerCase();
    const codeTag = `#${formatTaskCode(task.seq_number)}`.toLowerCase();
    const bareCode = formatTaskCode(task.seq_number).toLowerCase();
    const titleLower = task.title.trim().toLowerCase();
    const after = task.last_dispatched_at ?? task.created_at;

    const hit = candidates.find(c => {
      if (c.sender !== agentEmail || c.at < after) return false;
      const hay = `${c.subject}\n${c.body}`.toLowerCase();
      return hay.includes(codeTag) || hay.includes(bareCode) || (titleLower.length >= 4 && c.subject.toLowerCase().includes(titleLower));
    });
    if (!hit || hit.key === task.last_reply_key) continue;

    const snippet = cleanSnippet(hit.body || hit.subject) || "收到 Agent 回信";
    const now = unixNow();
    const nextStatus = task.status === "running" ? "review" : task.status;
    const updated = await env.DB.prepare(
      `UPDATE board_tasks SET status = ?, last_source = 'reply', summary = ?, last_reply_key = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND (last_reply_key IS NULL OR last_reply_key != ?)`,
    ).bind(nextStatus, `回信触发：${snippet}`, hit.key, now, task.id, userId, hit.key).run();
    if (!updated.meta.changes) continue;
    await appendBoardTaskEvent(env, {
      taskId: task.id,
      userId,
      kind: "reply",
      actor: `${task.agent_name} · 邮件回信`,
      summary: hit.subject || "收到 Agent 回信",
      detail: snippet,
      statusAfter: nextStatus,
      now,
    });
    matched++;
  }
  return matched;
}

export async function runBoardTaskSchedules(env: Env): Promise<void> {
  const now = unixNow();
  let results: BoardTaskRow[];
  try {
    ({ results } = await env.DB.prepare(
      `SELECT t.*, s.display_name AS agent_name, s.email_address AS agent_email, s.service_kind AS agent_kind,
         0 AS event_count
       FROM board_tasks t
       JOIN agent_services s ON s.user_id = t.user_id AND s.id = t.agent_service_id
       WHERE t.schedule_kind != 'none' AND t.next_run_at IS NOT NULL AND t.next_run_at <= ?
         AND s.status = 'active' AND s.trust_level != 'blocked'
       ORDER BY t.next_run_at ASC LIMIT 3`,
    ).bind(now).all<BoardTaskRow>());
  } catch (error) {
    if (isMissingTableError(error, "board_tasks")) return;
    throw error;
  }

  for (const row of results) {
    const nextRun = computeNextRunAt(row.schedule_kind, row.schedule_weekday, row.schedule_time, row.schedule_tz_offset_min, now + 60);
    const claim = await env.DB.prepare(
      "UPDATE board_tasks SET next_run_at = ?, updated_at = ? WHERE id = ? AND next_run_at = ?",
    ).bind(nextRun, now, row.id, row.next_run_at).run();
    if (!claim.meta.changes) continue;

    const owner = await env.DB.prepare("SELECT id, username FROM users WHERE id = ? AND status = 'active'")
      .bind(row.user_id).first<{ id: string; username: string }>();
    if (!owner) continue;

    const identity: Identity = {
      userId: owner.id,
      username: owner.username,
      kind: "session",
      credentialId: `board-cron:${row.id}`,
      scopes: ["messages:send", "mail-accounts:send", "agent-tasks:send", "agent-tasks:read"],
    };
    const key = `bt_cron_${row.id.replace(/-/g, "").slice(0, 12)}_${row.next_run_at}`;
    try {
      await dispatchBoardTaskEmail(env, identity, row, "schedule", key);
    } catch (error) {
      const code = error instanceof HttpError ? error.code : "schedule_dispatch_failed";
      await appendBoardTaskEvent(env, {
        taskId: row.id,
        userId: row.user_id,
        kind: "schedule",
        actor: "定时触发",
        summary: `定时派发失败（${code}）`,
        statusAfter: row.status,
        now: unixNow(),
      });
    }
  }
}
