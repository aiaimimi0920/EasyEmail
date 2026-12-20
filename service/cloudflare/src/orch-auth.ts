import type { Env, Identity } from "./contracts";
import { HttpError } from "./http";
import { resolveNaccountConfig } from "./naccount-config";
import { assertNaccountSchema } from "./naccount-identity";
import { verifyDelegationToken } from "./naccount-oidc";

export interface OrchAuthContext {
  sub: string;
  scopes: string[];
  identity: Identity | null;
}

export async function authenticateOrchDelegation(request: Request, env: Env): Promise<OrchAuthContext> {
  const config = resolveNaccountConfig(env);
  if (!config) throw new HttpError(503, "naccount_disabled");
  await assertNaccountSchema(env);
  const auth = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9._-]{32,8192})$/.exec(auth);
  if (!match) throw new HttpError(401, "unauthorized");
  const appOrigin = new URL(env.APP_ORIGIN).origin;
  const { sub, scopes } = await verifyDelegationToken(config, appOrigin, match[1]);
  const row = await env.DB.prepare(
    `SELECT u.id, u.username
     FROM naccount_owner_bindings b
     JOIN users u ON u.id = b.user_id
     WHERE b.issuer = ? AND b.subject = ? AND u.status = 'active' AND u.username <> ?`,
  ).bind(config.issuer, sub, config.bootstrapAdminUsername).first<{ id: string; username: string }>();
  if (!row) return { sub, scopes, identity: null };
  return {
    sub,
    scopes,
    identity: {
      userId: row.id,
      username: row.username,
      kind: "naccount",
      credentialId: `${config.issuer}:${sub}`,
      scopes,
    },
  };
}

export function requireOrchIdentity(ctx: OrchAuthContext): Identity {
  if (!ctx.identity) throw new HttpError(404, "naccount_user_not_provisioned");
  return ctx.identity;
}
