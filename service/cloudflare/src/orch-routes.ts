import { unixNow, type Env, type Identity } from "./contracts";
import { HttpError, json, readJson } from "./http";
import { requireScope } from "./identity";
import { syncMailboxPage } from "./mailbox-sync";
import { getMessage } from "./message-queries";
import { normalAccountView, type NormalAccount } from "./normal-account-model";
import { normalAccount } from "./normal-account-store";
import { getNormalMessage } from "./normal-message-queries";
import { ensureNormalSearch, normalSearchContexts } from "./normal-search-index";
import { executeNormalSend } from "./normal-send";
import { normalSendInput } from "./normal-send-input";
import { requestNormalSync } from "./normal-sync-requests";
import { authenticateOrchDelegation, requireOrchIdentity } from "./orch-auth";
import { rateLimit } from "./rate-limits";
import { sendInputData } from "./send-input";
import { executeSend } from "./send-message";
import { smtpView, type SmtpConfig } from "./smtp-config-store";
import { unifiedInbox } from "./unified-inbox";

export const isOrchPath = (path: string) => path === "/api/v1/orch" || path.startsWith("/api/v1/orch/");

interface TempMailboxSummary {
  id: string;
  provider_id: string;
  address: string;
  display_name: string | null;
  status: string;
  paused: number;
  disabled_at: number | null;
  released_at: number | null;
  expires_at: number | null;
  expired_at: number | null;
  synced_at: number | null;
}

async function listOrchMailboxes(env: Env, identity: Identity) {
  requireScope(identity, "mailboxes:read");
  requireScope(identity, "mail-accounts:read");
  const [{ results: normals }, { results: smtpRows }, { results: temps }] = await Promise.all([
    env.DB.prepare("SELECT * FROM normal_accounts WHERE user_id=? AND deleted_at IS NULL ORDER BY created_at DESC, id LIMIT 100")
      .bind(identity.userId).all<NormalAccount>(),
    env.DB.prepare("SELECT * FROM normal_smtp_configs WHERE user_id=?")
      .bind(identity.userId).all<SmtpConfig>(),
    env.DB.prepare(`SELECT id, provider_id, address, display_name, status, paused, disabled_at, released_at, expires_at, expired_at, synced_at
      FROM mailboxes WHERE user_id=? AND released_at IS NULL ORDER BY created_at DESC, id LIMIT 100`)
      .bind(identity.userId).all<TempMailboxSummary>(),
  ]);
  const smtpByAccount = new Map(smtpRows.map((row) => [row.account_id, row]));
  const now = unixNow();
  const normalItems = normals.map((row) => {
    const view = normalAccountView(row);
    const smtp = smtpView(smtpByAccount.get(row.id) ?? null, row.revision);
    return {
      id: row.id,
      sourceKind: "normal" as const,
      address: view.emailAddress,
      displayName: view.displayName,
      providerId: view.endpointId,
      authentication: view.authentication,
      enabled: view.enabled,
      canSend: Boolean(view.enabled && smtp.enabled && smtp.current && smtp.credentialConfigured),
      accountRevision: row.revision,
      smtpRevision: smtp.revision,
    };
  });
  const tempItems = temps.map((row) => {
    const expired = row.expired_at !== null || (row.expires_at !== null && row.expires_at <= now);
    const active = row.status === "active" && row.disabled_at === null && !expired;
    return {
      id: row.id,
      sourceKind: "temporary" as const,
      address: row.address,
      displayName: row.display_name,
      providerId: row.provider_id,
      enabled: active && row.paused === 0,
      canSend: active,
      syncedAt: row.synced_at,
    };
  });
  return [...normalItems, ...tempItems];
}

function resolveKey(request: Request, body: Record<string, unknown>): string {
  const fromHeader = request.headers.get("idempotency-key")?.trim();
  const fromBody = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const candidate = fromHeader || fromBody || `orch_${crypto.randomUUID().replaceAll("-", "")}`;
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(candidate)) throw new HttpError(400, "idempotency_key_required");
  return candidate;
}

async function handleOrchSync(request: Request, env: Env, identity: Identity) {
  const body = (await readJson(request)) as Record<string, unknown>;
  const key = resolveKey(request, body);
  const targetId = typeof body.id === "string" ? body.id.trim() : "";
  const sourceKind = body.sourceKind === "normal" || body.sourceKind === "temporary" ? body.sourceKind : null;
  if (targetId && sourceKind === "normal") {
    const acc = await normalAccount(env, identity.userId, targetId);
    if (!acc || acc.deleted_at !== null) throw new HttpError(404, "not_found");
    return json({ synced: [{ id: targetId, sourceKind: "normal", result: await requestNormalSync(env, identity, targetId, acc.revision, key) }] });
  }
  if (targetId && sourceKind === "temporary") {
    requireScope(identity, "mailboxes:read");
    return json({ synced: [{ id: targetId, sourceKind: "temporary", result: await syncMailboxPage(env, identity, targetId, 1) }] });
  }
  const all = (await listOrchMailboxes(env, identity)).filter((item) => item.enabled).slice(0, 5);
  const synced = [];
  for (const [idx, item] of all.entries()) {
    const itemKey = `${key.slice(0, 110)}_${idx}`;
    if (item.sourceKind === "normal") {
      synced.push({ id: item.id, sourceKind: "normal", address: item.address,
        result: await requestNormalSync(env, identity, item.id, item.accountRevision, itemKey) });
    } else {
      synced.push({ id: item.id, sourceKind: "temporary", address: item.address,
        result: await syncMailboxPage(env, identity, item.id, 1) });
    }
  }
  return json({ synced });
}

async function handleOrchSend(request: Request, env: Env, identity: Identity) {
  const body = (await readJson(request)) as Record<string, unknown>;
  const key = resolveKey(request, body);
  const boxes = await listOrchMailboxes(env, identity);
  const reqId = typeof body.sourceId === "string" ? body.sourceId.trim() : "";
  const reqKind = body.sourceKind === "normal" || body.sourceKind === "temporary" ? body.sourceKind : null;
  const fromAddr = typeof body.fromAddress === "string" ? body.fromAddress.trim().toLowerCase() : "";
  const selected = boxes.find((b) => (reqId ? b.id === reqId && (!reqKind || b.sourceKind === reqKind)
    : fromAddr ? b.address.toLowerCase() === fromAddr : b.canSend));
  if (!selected) throw new HttpError(404, "sender_mailbox_not_found");
  const content: Record<string, unknown> = {
    to: body.to,
    ...(body.cc !== undefined ? { cc: body.cc } : {}),
    ...(body.bcc !== undefined ? { bcc: body.bcc } : {}),
    subject: body.subject,
    text: body.text,
    ...(body.replyToMessageId !== undefined ? { replyToMessageId: body.replyToMessageId } : {}),
  };
  if (selected.sourceKind === "normal") {
    requireScope(identity, "mail-accounts:send");
    if (!selected.canSend || !selected.smtpRevision) throw new HttpError(409, "smtp_not_enabled");
    const input = normalSendInput({
      ...content,
      expectedRevision: selected.accountRevision,
      smtpRevision: selected.smtpRevision,
    }, key);
    if (input.reply) { requireScope(identity, "mail-accounts:read"); requireScope(identity, "messages:read"); }
    return executeNormalSend(env, identity, selected.id, input);
  }
  requireScope(identity, "messages:send");
  return executeSend(env, identity, selected.id, sendInputData(content, key));
}

export async function orchRoute(request: Request, env: Env): Promise<Response> {
  const path = new URL(request.url).pathname;
  const authCtx = await authenticateOrchDelegation(request, env);
  if (authCtx.identity) await rateLimit(env, "api-user", authCtx.identity.userId, 120);
  if ((path === "/api/v1/orch/status" || path === "/api/v1/orch/mailboxes") && request.method === "GET") {
    if (!authCtx.identity) return json({ connected: false, sub: authCtx.sub, mailboxes: [] });
    const mailboxes = await listOrchMailboxes(env, authCtx.identity);
    return json({ connected: true, sub: authCtx.sub, mailboxes });
  }
  const identity = requireOrchIdentity(authCtx);
  if (path === "/api/v1/orch/sync" && request.method === "POST") return handleOrchSync(request, env, identity);
  if (path === "/api/v1/orch/messages" && request.method === "GET") {
    const url = new URL(request.url);
    if (!url.searchParams.has("sources")) url.searchParams.set("sources", "all");
    if (url.searchParams.get("sources") !== "temporary") {
      const accountId = url.searchParams.get("accountId") ?? undefined;
      const contexts = await normalSearchContexts(env, identity, accountId);
      if (contexts.length) {
        for (let i = 0; i < 4; i += 1) {
          try { await ensureNormalSearch(env, identity, contexts, accountId); break; }
          catch (err) { if (!(err instanceof HttpError && err.code === "normal_index_pending")) throw err; }
        }
      }
    }
    return unifiedInbox(new Request(url, request), env, identity);
  }
  const detail = /^\/api\/v1\/orch\/messages\/(normal|temporary)\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/.exec(path);
  if (detail && request.method === "GET") {
    requireScope(identity, "messages:read");
    if (detail[1] === "normal") {
      requireScope(identity, "mail-accounts:read");
      return json(await getNormalMessage(env, identity, detail[2], detail[3]));
    }
    return getMessage(env, identity, detail[2], detail[3]);
  }
  if (path === "/api/v1/orch/send" && request.method === "POST") return handleOrchSend(request, env, identity);
  throw new HttpError(404, "not_found");
}
