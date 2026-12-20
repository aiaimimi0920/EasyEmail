import type { Env, Identity } from "./contracts";
import { HttpError, json, pageOptions, readJson } from "./http";
import { requireOrigin, requireScope } from "./identity";
import { normalAccountInput } from "./normal-account-input";
import { connectableEndpoints } from "./google-oauth-config";
import { normalAccountView, type NormalAccount } from "./normal-account-model";
import { mutateNormalAccount, normalAccount } from "./normal-account-store";
import { smtpView, type SmtpConfig } from "./smtp-config-store";
import { testNormalAccount } from "./normal-account-test";
import { diagnoseNormalAccount } from "./normal-connection-diagnostics";
import { detectCloudflareProviderPresetResponse, getCloudflareProviderPresetsResponse } from "./normal-provider-presets";
import { isNormalInboxPath, normalInboxRoute } from "./normal-inbox-routes";
import { isServerFolderPath, serverFolderRoute } from "./normal-server-folder-routes";

export const isNormalAccountPath = (path: string) => isServerFolderPath(path) || isNormalInboxPath(path)
  || /^\/api\/v1\/normal-accounts(?:\/endpoints|\/presets|\/detect-preset|\/[0-9a-f-]{36}(?:\/test|\/diagnose)?)?$/.test(path);
export async function normalAccountRoute(request: Request, env: Env, identity: Identity) {
  const path = new URL(request.url).pathname;
  if (isServerFolderPath(path)) return serverFolderRoute(request, env, identity);
  if (isNormalInboxPath(path)) return normalInboxRoute(request, env, identity);
  if (request.method === "GET") {
    requireScope(identity, "mail-accounts:read");
    if (path.endsWith("/endpoints")) return json({ items: await connectableEndpoints(env) });
    if (path.endsWith("/presets")) return getCloudflareProviderPresetsResponse(env);
    if (path.endsWith("/detect-preset")) return detectCloudflareProviderPresetResponse(request, env);
    const id = /^\/api\/v1\/normal-accounts\/([0-9a-f-]{36})$/.exec(path)?.[1];
    if (id) {
      const account = await normalAccount(env, identity.userId, id);
      if (!account || account.deleted_at !== null) throw new HttpError(404, "not_found");
      return json({ account: normalAccountView(account) });
    }
    if (path !== "/api/v1/normal-accounts") throw new HttpError(405, "method_not_allowed");
    const url = new URL(request.url);
    const { limit, cursor } = pageOptions(url);
    const includeSmtp = url.searchParams.get("includeSmtp") === "1";
    const { results } = await env.DB.prepare("SELECT * FROM normal_accounts WHERE user_id=? AND id>? AND deleted_at IS NULL ORDER BY id LIMIT ?")
      .bind(identity.userId, cursor, limit + 1).all<NormalAccount>();
    const items = results.slice(0, limit);
    const nextCursor = results.length > limit ? items.at(-1)!.id : null;
    if (!includeSmtp) return json({ items: items.map(normalAccountView), nextCursor });
    const smtpRows = items.length
      ? (await env.DB.prepare("SELECT * FROM normal_smtp_configs WHERE user_id=? AND account_id IN (SELECT value FROM json_each(?))")
          .bind(identity.userId, JSON.stringify(items.map(row => row.id))).all<SmtpConfig>()).results
      : [];
    const smtpByAccount = new Map(smtpRows.map(row => [row.account_id, row]));
    return json({ items: items.map(row => ({ ...normalAccountView(row), smtp: smtpView(smtpByAccount.get(row.id) ?? null, row.revision) })), nextCursor });
  }
  if (identity.kind === "session") requireOrigin(request, env);
  const match = /^\/api\/v1\/normal-accounts\/([0-9a-f-]{36})(\/test|\/diagnose)?$/.exec(path);
  if (!match) throw new HttpError(405, "method_not_allowed");
  if (match[2] === "/test" && request.method === "POST") {
    requireScope(identity, "mail-accounts:sync"); return testNormalAccount(request, env, identity, match[1]);
  }
  if (match[2] === "/diagnose" && request.method === "POST") {
    requireScope(identity, "mail-accounts:sync"); return diagnoseNormalAccount(request, env, identity, match[1]);
  }
  if (!match[2] && ["PUT", "DELETE"].includes(request.method)) {
    requireScope(identity, "mail-accounts:write");
    const key = request.headers.get("idempotency-key") ?? "";
    if (!/^[a-zA-Z0-9_-]{16,128}$/.test(key)) throw new HttpError(400, "idempotency_key_required");
    const command = normalAccountInput(await readJson(request), request.method === "DELETE");
    const result = await mutateNormalAccount(env, identity, match[1], key, command);
    return json(result, !result.replayed && command.expectedRevision === 0 ? 201 : 200);
  }
  throw new HttpError(405, "method_not_allowed");
}
