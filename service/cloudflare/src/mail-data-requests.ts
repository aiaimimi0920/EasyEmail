import { ADMIN_EXISTS, requireAdministrator } from "./admin-access";
import type { Env, Identity } from "./contracts";
import { HttpError, json, pageOptions, readJson } from "./http";
import { identityCredentialFence, requireSession } from "./identity";

// The current row is the per-user lock. A terminal decision contains an
// immutable copy of the request, so changing the current id never loses history.
function fields(admin: boolean) {
  return `r.id, r.scope, r.requested_at AS requestedAt, r.reviewed_at AS reviewedAt,
    d.recorded_at AS recordedAt, d.closed_at AS closedAt,
    CASE WHEN d.id IS NULL THEN CASE WHEN r.reviewed_at IS NULL THEN 'pending' ELSE 'reviewing' END
      WHEN d.closed_at IS NULL THEN 'verifying' WHEN d.approved=1 THEN 'verified'
      WHEN d.approved=0 THEN 'disputed' ELSE d.result END AS state,
    ${admin ? "d.result, r.user_id AS userId, r.reviewed_by AS reviewedBy, d.recorded_by AS recordedBy, d.checked_by AS checkedBy"
      : "CASE WHEN d.approved=1 THEN d.result END AS result"}`;
}

const current = "mail_data_requests r LEFT JOIN mail_data_decisions d ON d.id=r.id";
const uuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const changed = () => new HttpError(409, "data_request_changed");
const invalid = () => new HttpError(400, "invalid_data_request");

function access(identity: Identity, admin: boolean) {
  const { userId, credentialId } = identity;
  return { guard: identityCredentialFence(identity) + (admin ? ` AND ${ADMIN_EXISTS}` : " AND r.user_id=?"),
    args: [credentialId, userId, userId] };
}

async function submit(env: Env, identity: Identity, previous: unknown) {
  const { userId, credentialId } = identity;
  const live = identityCredentialFence(identity);
  const next = crypto.randomUUID();
  if (previous !== undefined && !uuid(previous)) throw invalid();
  const write = previous === undefined
    ? env.DB.prepare(`INSERT INTO mail_data_requests (id, user_id, scope, requested_at)
        SELECT ?, ?, 'google_mail', unixepoch() WHERE ${live} ON CONFLICT(user_id) DO NOTHING`)
      .bind(next, userId, credentialId, userId)
    : env.DB.prepare(`UPDATE mail_data_requests SET previous_id=id, id=?, requested_at=unixepoch(), reviewed_at=NULL, reviewed_by=NULL
        WHERE id=? AND user_id=? AND ${live}
        AND EXISTS (SELECT 1 FROM mail_data_decisions WHERE id=? AND user_id=? AND closed_at IS NOT NULL)
        AND (SELECT count(*) FROM mail_data_decisions WHERE user_id=? AND closed_at>unixepoch()-86400)<5`)
      .bind(next, previous, userId, credentialId, userId, previous, userId, userId);
  const read = env.DB.prepare(`SELECT ${fields(false)}, r.previous_id AS previousId FROM ${current}
      WHERE r.user_id=? AND ${live}`).bind(userId, credentialId, userId);
  const [, snapshot] = await env.DB.batch<{ id: string; closedAt: number | null; previousId: string | null }>([write, read]);
  const row = snapshot.results[0];
  if (!row) throw changed();
  const { previousId, ...item } = row;
  if (previous !== undefined && previous === item.id && item.closedAt != null)
    throw new HttpError(429, "data_request_limit");
  if (previousId !== (previous ?? null)) throw changed();
  return json({ request: item }, 202);
}

function transition(env: Env, identity: Identity, admin: boolean, body: Record<string, unknown>) {
  const { userId } = identity;
  const { guard, args } = access(identity, admin);
  const { id, action, result } = body;
  const count = Object.keys(body).length;
  if (!uuid(id)) throw invalid();
  if (admin && count === 1) {
    return env.DB.prepare(`UPDATE mail_data_requests AS r SET reviewed_at=unixepoch(), reviewed_by=?
      WHERE r.id=? AND r.user_id!=? AND reviewed_at IS NULL AND ${guard}
      AND NOT EXISTS (SELECT 1 FROM mail_data_decisions WHERE id=r.id)`).bind(userId, id, userId, ...args);
  }
  if (admin && count === 3 && (action === "verify" || action === "dispute") &&
      (result === "processed" || result === "no_copy")) {
    return env.DB.prepare(`UPDATE mail_data_decisions SET checked_by=?, approved=?, closed_at=unixepoch()
      WHERE id=? AND result=? AND closed_at IS NULL AND recorded_by!=? AND user_id!=? AND ${guard}`)
      .bind(userId, action === "verify" ? 1 : 0, id, result, userId, userId, ...args);
  }
  if (count !== 2 || (admin ? action !== "processed" && action !== "no_copy" && action !== "needs_contact"
    : action !== "withdraw")) throw invalid();
  const terminal = !admin || action === "needs_contact";
  return env.DB.prepare(`INSERT INTO mail_data_decisions
    (id,user_id,scope,requested_at,reviewed_at,reviewed_by,result,recorded_by,recorded_at,closed_at)
    SELECT r.id,r.user_id,r.scope,r.requested_at,r.reviewed_at,r.reviewed_by,?,?,unixepoch(),${terminal ? "unixepoch()" : "NULL"}
    FROM mail_data_requests r WHERE r.id=? AND ${guard}
    AND ${admin ? "r.reviewed_at IS NOT NULL AND r.user_id!=?" : "r.reviewed_at IS NULL AND r.user_id=?"}
    ON CONFLICT(id) DO NOTHING`).bind(admin ? action as string : "withdrawn", userId, id, ...args, userId);
}

async function list(env: Env, identity: Identity, admin: boolean, url: URL, history: boolean) {
  const { guard, args } = access(identity, admin);
  const { limit, cursor } = pageOptions(url);
  const time = history ? "closed_at" : "requested_at";
  const direction = history ? "DESC" : "ASC";
  const from = history ? "mail_data_decisions r JOIN mail_data_decisions d ON d.id=r.id" : current;
  // An active cursor may have moved into history while a later page was loading.
  const anchor = history ? `SELECT closed_at,id FROM mail_data_decisions WHERE id=?${admin ? "" : " AND user_id=?"}`
    : "SELECT requested_at,id FROM mail_data_requests WHERE id=? UNION ALL SELECT requested_at,id FROM mail_data_decisions WHERE id=? LIMIT 1";
  const after = cursor ? `AND (r.${time}, r.id) ${history ? "<" : ">"} (${anchor})` : "";
  const cursorArgs = cursor ? (history ? (admin ? [cursor] : [cursor, identity.userId]) : [cursor, cursor]) : [];
  const { results } = await env.DB.prepare(`SELECT ${fields(admin)} FROM ${from}
    WHERE ${guard} AND d.closed_at IS ${history ? "NOT NULL" : "NULL"} ${after}
    ORDER BY r.${time} ${direction}, r.id ${direction} LIMIT ?`)
    .bind(...args, ...cursorArgs, limit + 1).all<{ id: string }>();
  const items = results.slice(0, limit);
  return json({ items, nextCursor: results.length > limit ? items.at(-1)?.id : null });
}

// This records administrative actions only. It never accesses mailbox contents.
export async function mailDataRequest(request: Request, env: Env, identity: Identity, admin: boolean) {
  if (admin) await requireAdministrator(request, env, identity);
  else requireSession(identity, request, env);
  const viewer = request.headers.get("x-expected-user");
  if (viewer !== null && viewer !== identity.userId) throw new HttpError(409, "data_request_viewer_changed");
  const { guard, args } = access(identity, admin);
  const read = `SELECT ${fields(admin)} FROM ${current} WHERE ${guard}`;
  if (request.method === "GET") {
    const url = new URL(request.url);
    const history = url.searchParams.get("history");
    if (history !== null && history !== "1") throw invalid();
    if (admin || history) return list(env, identity, admin, url, !!history);
    return json({ request: await env.DB.prepare(read).bind(...args).first() });
  }
  if (request.method !== "POST") throw new HttpError(405, "method_not_allowed");
  const body = await readJson(request);
  if (!admin && body.scope === "google_mail" && Object.keys(body).every(key => key === "scope" || key === "previousId"))
    return submit(env, identity, body.previousId);
  const write = transition(env, identity, admin, body);
  const [change, snapshot] = await env.DB.batch([write, env.DB.prepare(read + " AND r.id=?").bind(...args, body.id)]);
  if (change.meta.changes !== 1 || !snapshot.results[0]) throw changed();
  return json({ request: snapshot.results[0] });
}
