import { SESSION_SECONDS, unixNow, type Env, type Identity } from "./contracts";
import { identityCredentialFence } from "./identity";
import { HttpError } from "./http";
import type { NaccountRuntimeConfig } from "./naccount-config";
import type { VerifiedNaccountProfile } from "./naccount-oidc";
import { randomToken, tokenHash } from "./security";

const CODE_FENCE_TTL = 600;

export async function assertNaccountSchema(env: Env): Promise<void> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name IN ('user_naccount_identities', 'naccount_auth_codes', 'naccount_owner_bindings')`,
  ).first<{ count: number }>();
  if (row?.count !== 3) throw new HttpError(503, "naccount_schema_required");
}

export async function claimNaccountAuthCode(env: Env, config: NaccountRuntimeConfig, code: string): Promise<void> {
  const now = unixNow();
  const hash = await tokenHash(`naccount-code:${config.clientId}:${code}`);
  await env.DB.prepare(
    `DELETE FROM naccount_auth_codes WHERE code_hash IN (SELECT code_hash FROM naccount_auth_codes WHERE expires_at <= ? LIMIT 128)`,
  ).bind(now).run();
  try {
    await env.DB.prepare("INSERT INTO naccount_auth_codes(code_hash, created_at, expires_at) VALUES (?, ?, ?)")
      .bind(hash, now, now + CODE_FENCE_TTL).run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed")) {
      throw new HttpError(409, "naccount_code_already_used");
    }
    throw error;
  }
}

export async function bindNaccountOwner(env: Env, config: NaccountRuntimeConfig, sub: string, owner: Identity) {
  // Never upgrade a legacy subject-only binding or import its mailbox implicitly.
  const result = await env.DB.prepare(`INSERT INTO naccount_owner_bindings(issuer,subject,user_id,consented_at)
    SELECT ?,?,?,unixepoch() WHERE ${identityCredentialFence(owner)}
      AND EXISTS (SELECT 1 FROM users WHERE id=? AND username<>? AND password_hash LIKE 'scrypt$%')
      AND NOT EXISTS (SELECT 1 FROM user_naccount_identities WHERE user_id=? OR naccount_sub=?)
    ON CONFLICT DO NOTHING`)
    .bind(config.issuer, sub, owner.userId, owner.credentialId, owner.userId,
      owner.userId, config.bootstrapAdminUsername, owner.userId, sub).run();
  if (!result.meta.changes) throw new HttpError(403, "naccount_binding_required");
  return { id: owner.userId, username: owner.username };
}

export async function completeNaccountSession(env: Env, config: NaccountRuntimeConfig, profile: VerifiedNaccountProfile) {
  const now = unixNow();
  const token = randomToken("es_");
  const hash = await tokenHash(token);
  const newUserId = crypto.randomUUID();
  // Provision only a fresh identity, never an account selected by nickname/email or a legacy subject-only row.
  // D1 executes this batch transactionally: concurrent first logins reuse the binding without orphaning users.
  const [, , session, user] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO users(id,username,password_hash,created_at)
      SELECT ?,?,'naccount$managed',? WHERE NOT EXISTS
        (SELECT 1 FROM naccount_owner_bindings WHERE issuer=? AND subject=?)`)
      .bind(newUserId, `na_${newUserId.replaceAll("-", "")}`, now, config.issuer, profile.sub),
    env.DB.prepare(`INSERT INTO naccount_owner_bindings(issuer,subject,user_id,consented_at)
      SELECT ?,?,id,? FROM users WHERE id=?`)
      .bind(config.issuer, profile.sub, now, newUserId),
    env.DB.prepare(`INSERT INTO sessions(token_hash,user_id,created_at,expires_at)
      SELECT ?,u.id,?,? FROM naccount_owner_bindings b JOIN users u ON u.id=b.user_id
      WHERE b.issuer=? AND b.subject=? AND u.status='active' AND u.username<>?`)
      .bind(hash, now, now + SESSION_SECONDS, config.issuer, profile.sub, config.bootstrapAdminUsername),
    env.DB.prepare("SELECT u.id,u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").bind(hash),
    env.DB.prepare(`INSERT OR IGNORE INTO platform_admins(user_id,created_at)
      SELECT user_id,? FROM sessions WHERE token_hash=? AND ?=1`).bind(now, hash, Number(profile.roles.includes("super_admin"))),
    env.DB.prepare(`DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions
      WHERE user_id=(SELECT user_id FROM sessions WHERE token_hash=?) ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 20)`).bind(hash),
  ]);
  if (!session.meta.changes) throw new HttpError(403, "naccount_binding_required");
  return { user: user.results[0], token, expiresAt: now + SESSION_SECONDS };
}
