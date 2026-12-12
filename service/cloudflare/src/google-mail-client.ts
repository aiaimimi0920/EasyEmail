import { ADMIN_EXISTS } from "./admin-access";
import type { Env, Identity } from "./contracts";
import { HttpError, json, readJson } from "./http";
import { identityCredentialFence } from "./identity";
import { openVault, sealVault } from "./mailbox-vault";
import { imapEndpoints } from "./normal-account-input";
import { rateLimit } from "./rate-limits";

interface Client { clientId: string; clientSecret: string }
const context = (env: Env, revision: number) => ({
  id: String(revision), user_id: "platform", provider_id: env.APP_ORIGIN, purpose: "ee-gmail-web-client-v1",
});
const managed = (env: Env) => env.GOOGLE_OAUTH_CLIENT_ID !== undefined || env.GOOGLE_OAUTH_CLIENT_SECRET !== undefined;
const allowed = (env: Env) => imapEndpoints(env).some(item => item.authentication === "google-oauth2");

export async function googleClient(env: Env) {
  if (managed(env)) return { clientId: env.GOOGLE_OAUTH_CLIENT_ID, clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET, revision: 0 };
  if (!allowed(env)) throw new HttpError(503, "google_oauth_unavailable");
  const row = await env.DB.prepare("SELECT revision,secret_cipher FROM google_mail_client WHERE id=1")
    .first<{ revision: number; secret_cipher: string }>();
  if (!row) throw new HttpError(503, "google_oauth_unavailable");
  const client = await openVault<Client>(env, context(env, row.revision), row.secret_cipher);
  return { clientId: client.clientId, clientSecret: client.clientSecret, revision: row.revision };
}

export const clientFence = (revision: number) => revision
  ? { sql: "EXISTS (SELECT 1 FROM google_mail_client WHERE id=1 AND revision=?)", values: [revision] }
  : { sql: "1", values: [] };

// Called only after requireAdministrator. Existing Worker bindings remain authoritative.
export async function googleMailSettings(request: Request, env: Env, identity: Identity) {
  const available = allowed(env), locked = managed(env);
  if (request.method === "GET") {
    const revision = available && !locked
      ? await env.DB.prepare("SELECT revision FROM google_mail_client WHERE id=1").first<number>("revision") ?? 0 : 0;
    return json({ available, locked, revision, configured: locked ? !!(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET) : revision > 0,
      redirectUri: env.APP_ORIGIN + "/oauth/google/callback" });
  }
  if (request.method !== "PUT") throw new HttpError(405, "method_not_allowed");
  if (!available || locked) throw new HttpError(409, "google_mail_client_locked");
  const body = await readJson(request), { clientId, clientSecret, expectedRevision } = body;
  if (Object.keys(body).some(key => !["clientId", "clientSecret", "expectedRevision"].includes(key))
    || typeof clientId !== "string" || !/^[a-zA-Z0-9_-]{1,256}\.apps\.googleusercontent\.com$/.test(clientId)
    || typeof clientSecret !== "string" || !/^[a-zA-Z0-9_-]{16,256}$/.test(clientSecret)
    || typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER)
    throw new HttpError(400, "invalid_google_mail_client");
  await rateLimit(env, "admin-google-mail", identity.userId, 5);
  const revision = expectedRevision + 1, change = crypto.randomUUID();
  const cipher = await sealVault(env, context(env, revision), { clientId, clientSecret });
  const [write] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO google_mail_client(id,revision,secret_cipher,change_token,updated_at)
      SELECT 1,?,?,?,unixepoch() WHERE ${ADMIN_EXISTS} AND ${identityCredentialFence(identity)}
        AND COALESCE((SELECT revision FROM google_mail_client WHERE id=1),0)=?
      ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,secret_cipher=excluded.secret_cipher,
        change_token=excluded.change_token,updated_at=excluded.updated_at`)
      .bind(revision, cipher, change, identity.userId, identity.credentialId, identity.userId, expectedRevision),
    env.DB.prepare(`INSERT INTO admin_audit(id,actor_id,provider_id,action,revision,secret_action,created_at)
      SELECT ?,?,'google-mail','configure',?,'replace',unixepoch() WHERE EXISTS
        (SELECT 1 FROM google_mail_client WHERE id=1 AND change_token=?)`).bind(change, identity.userId, revision, change),
  ]);
  if (!write.meta.changes) throw new HttpError(409, "google_mail_client_changed");
  return json({ configured: true, revision });
}
