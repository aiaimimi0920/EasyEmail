import { ADMIN_EXISTS, requireAdministrator } from "./admin-access";
import type { Env, Identity } from "./contracts";
import { HttpError, json, pageOptions, readJson } from "./http";
import { identityCredentialFence, requireSession } from "./identity";

const fields = `id, scope, requested_at AS requestedAt, reviewed_at AS reviewedAt,
  CASE WHEN reviewed_at IS NULL THEN 'pending' ELSE 'reviewing' END AS state`;

// This inbox records an intent, not authorization for a destructive action. No copied mail or credentials.
export async function mailDataRequest(request: Request, env: Env, identity: Identity, admin: boolean) {
  const { userId, credentialId } = identity;
  const live = identityCredentialFence(identity);
  if (admin) await requireAdministrator(request, env, identity);
  else requireSession(identity, request, env);
  if (request.method !== "GET" && request.method !== "POST") throw new HttpError(405, "method_not_allowed");
  if (!admin) {
    if (request.method === "POST") {
      const body = await readJson(request);
      if (body.scope !== "google_mail" || Object.keys(body).length !== 1) throw new HttpError(400, "invalid_data_request");
      await env.DB.prepare(`INSERT INTO mail_data_requests (id, user_id, scope, requested_at)
        SELECT ?, ?, 'google_mail', unixepoch() WHERE ${live} ON CONFLICT(user_id) DO NOTHING`)
        .bind(crypto.randomUUID(), userId, credentialId, userId).run();
    }
    const item = await env.DB.prepare(`SELECT ${fields} FROM mail_data_requests WHERE user_id=? AND ${live}`)
      .bind(userId, credentialId, userId).first();
    if (!item && request.method === "POST") throw new HttpError(409, "data_request_unconfirmed");
    return json({ request: item }, request.method === "POST" ? 202 : 200);
  }
  if (request.method === "POST") {
    const body = await readJson(request);
    if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id) || Object.keys(body).length !== 1)
      throw new HttpError(400, "invalid_data_request");
    const item = await env.DB.prepare(`UPDATE mail_data_requests SET reviewed_at=COALESCE(reviewed_at, unixepoch())
      WHERE id=? AND ${live} AND ${ADMIN_EXISTS} RETURNING ${fields}, user_id AS userId`)
      .bind(body.id, credentialId, userId, userId).first();
    if (!item) throw new HttpError(404, "not_found");
    return json({ request: item });
  }
  const { limit, cursor } = pageOptions(new URL(request.url));
  const { results } = await env.DB.prepare(`SELECT ${fields}, user_id AS userId FROM mail_data_requests
    WHERE id>? AND ${live} AND ${ADMIN_EXISTS} ORDER BY id LIMIT ?`)
    .bind(cursor, credentialId, userId, userId, limit + 1).all<{ id: string }>();
  const items = results.slice(0, limit);
  return json({ items, nextCursor: results.length > limit ? items.at(-1)?.id : null });
}
