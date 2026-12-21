import { unixNow, type Env, type Identity } from "./contracts";
import { HttpError, json, readJson } from "./http";
import { identityCredentialFence, requireScope, requireSession, requireWriteScope } from "./identity";
import { openVault, sealVault } from "./mailbox-vault";
import {
  analyzeMailWithPrivacyGuard,
  invokeChatModel,
  translateSegmentsWithGateway,
  type AiProviderKind,
  type ResolvedAiRuntimeConfig,
} from "./ai-gateway-client";
import { normalizeAiCacheKey, readCachedAiResult, writeCachedAiResult } from "./ai-result-cache";
import { validateByokOrTranslationEndpoint } from "../../base/src/domain/mail-ai-privacy-guard";

interface UserAiConfigRow {
  user_id: string;
  enabled: number;
  provider: string;
  endpoint_url: string;
  model_name: string;
  credential_cipher: string | null;
  include_subject: number;
  require_consent: number;
  translation_enabled: number;
  translation_provider: string;
  translation_target_lang: string;
  revision: number;
  updated_at: number;
}

const VALID_PROVIDERS: readonly AiProviderKind[] = [
  "openai",
  "deepseek",
  "claude",
  "gemini",
  "ollama",
  "custom",
];

function vaultContext(userId: string) {
  return { id: userId, user_id: userId, provider_id: "ai-byok", purpose: "ee-ai-byok-v1" };
}

async function loadConfigRow(env: Env, userId: string): Promise<UserAiConfigRow | null> {
  try {
    return await env.DB.prepare("SELECT * FROM user_ai_configs WHERE user_id = ?")
      .bind(userId)
      .first<UserAiConfigRow>();
  } catch {
    throw new HttpError(503, "ai_schema_required");
  }
}

// A user's BYOK choice does not establish an approved processor. No implicit default, wildcard or origin match.
function destinations(row: UserAiConfigRow | null, env: Env) {
  const reviewed = env.MAIL_AI_REVIEWED_ENDPOINT;
  const approved = (value: string | undefined) => value && value === reviewed
    && validateByokOrTranslationEndpoint("openai_compatible", value, false).normalizedOriginAndPath === value ? value : null;
  const free = approved(env.FREE_TRANSLATE_ENDPOINT);
  const analysisDestination = row?.enabled === 1 ? approved(row.endpoint_url) : null;
  const translationDestination = row?.translation_enabled === 1
    ? row.translation_provider === "free" ? free : analysisDestination : null;
  return { analysisDestination, translationDestination, freeTranslateAvailable: !!free };
}

function toPublicDto(row: UserAiConfigRow | null, env: Env) {
  return {
    ...destinations(row, env),
    enabled: row ? row.enabled === 1 : false,
    provider: (row?.provider as AiProviderKind) ?? "openai",
    endpointUrl: row?.endpoint_url ?? "https://api.openai.com/v1",
    modelName: row?.model_name ?? "gpt-4o-mini",
    credentialConfigured: Boolean(row?.credential_cipher),
    includeSubject: row ? row.include_subject === 1 : true,
    requireConsent: true,
    translationEnabled: row ? row.translation_enabled === 1 : true,
    translationProvider: (row?.translation_provider === "free" ? "free" : "byok") as "byok" | "free",
    translationTargetLang: row?.translation_target_lang ?? "zh-CN",
    revision: row?.revision ?? 0,
    updatedAt: row?.updated_at ?? null,
  };
}

async function resolveRuntimeConfig(env: Env, userId: string): Promise<ResolvedAiRuntimeConfig> {
  const row = await loadConfigRow(env, userId);
  let apiKey = "";
  if (row?.credential_cipher) {
    const opened = await openVault<{ apiKey?: string }>(env, vaultContext(userId), row.credential_cipher);
    apiKey = opened.apiKey ?? "";
  }
  return {
    ...destinations(row, env),
    revision: row?.revision ?? 0,
    enabled: row ? row.enabled === 1 : false,
    provider: VALID_PROVIDERS.includes(row?.provider as AiProviderKind)
      ? (row!.provider as AiProviderKind)
      : "openai",
    endpointUrl: row?.endpoint_url ?? "https://api.openai.com/v1",
    modelName: row?.model_name ?? "gpt-4o-mini",
    apiKey,
    includeSubject: row ? row.include_subject === 1 : true,
    translationEnabled: row ? row.translation_enabled === 1 : true,
    translationProvider: row?.translation_provider === "free" ? "free" : "byok",
    translationTargetLang: row?.translation_target_lang ?? "zh-CN",
    allowLoopback: false,
  };
}

export const isAiGatewayPath = (path: string) =>
  path === "/api/v1/ai/config" ||
  path === "/api/v1/ai/cache" ||
  path === "/api/v1/ai/test" ||
  path === "/api/v1/ai/translate" ||
  path === "/api/v1/ai/analyze";

export async function aiGatewayRoute(request: Request, env: Env, identity: Identity): Promise<Response> {
  const path = new URL(request.url).pathname;

  if (path === "/api/v1/ai/config" && request.method === "GET") {
    requireScope(identity, "ai:read");
    const row = await loadConfigRow(env, identity.userId);
    return json({ config: toPublicDto(row, env) });
  }

  if (path === "/api/v1/ai/cache" && request.method === "GET") {
    requireSession(identity, request, env);
    const cacheKey = normalizeAiCacheKey(new URL(request.url).searchParams.get("key"));
    if (!cacheKey) throw new HttpError(400, "invalid_ai_request");
    const hit = await readCachedAiResult<unknown>(env, identity.userId, cacheKey);
    return json({ hit });
  }

  if (path === "/api/v1/ai/config" && request.method === "PUT") {
    requireWriteScope(request, env, identity, "ai:write");
    const body = await readJson(request);
    const provider = (body.provider ?? "openai") as AiProviderKind;
    if (!VALID_PROVIDERS.includes(provider)) throw new HttpError(400, "invalid_ai_request");
    const endpointUrl = typeof body.endpointUrl === "string" ? body.endpointUrl.trim() : "";
    const checked = validateByokOrTranslationEndpoint("openai_compatible", endpointUrl, false);
    if (!checked.ok || !checked.normalizedOriginAndPath) throw new HttpError(400, "invalid_ai_endpoint");
    const url = new URL(endpointUrl);
    if (url.username || url.password || url.search || url.hash) throw new HttpError(400, "invalid_ai_endpoint");
    const modelName = typeof body.modelName === "string" ? body.modelName.trim() : "";
    if (!modelName || modelName.length > 120) throw new HttpError(400, "invalid_ai_request");
    const translationProvider = body.translationProvider === "free" ? "free" : "byok";
    const translationTargetLang = String(body.translationTargetLang ?? "zh-CN").trim() || "zh-CN";
    if ((body.apiKey !== undefined && typeof body.apiKey !== "string")
      || (body.clearApiKey !== undefined && typeof body.clearApiKey !== "boolean")) {
      throw new HttpError(400, "invalid_ai_request");
    }
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (apiKey && (body.clearApiKey || /[\r\n]/.test(apiKey))) throw new HttpError(400, "invalid_ai_request");
    const current = await loadConfigRow(env, identity.userId);
    const revision = current?.revision ?? 0;
    if (body.expectedRevision !== undefined && body.expectedRevision !== revision) {
      throw new HttpError(409, "ai_config_changed");
    }

    let cipher = current?.credential_cipher ?? null;
    if (apiKey) {
      cipher = await sealVault(env, vaultContext(identity.userId), { apiKey });
    } else if (body.clearApiKey === true) {
      cipher = null;
    } else if (cipher && (current?.provider !== provider || current.endpoint_url !== checked.normalizedOriginAndPath)) {
      throw new HttpError(409, "ai_key_change_required");
    }

    const now = unixNow();
    // Both first saves and edits must match the row used to decide whether to reuse the saved key.
    const updated = await env.DB.prepare(
      `INSERT INTO user_ai_configs (
        user_id, enabled, provider, endpoint_url, model_name, credential_cipher,
        include_subject, require_consent, translation_enabled, translation_provider,
        translation_target_lang, revision, updated_at
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?
        WHERE ${identityCredentialFence(identity)}
          AND COALESCE((SELECT revision FROM user_ai_configs WHERE user_id = ?), 0) = ?
      ON CONFLICT(user_id) DO UPDATE SET
        enabled = excluded.enabled,
        provider = excluded.provider,
        endpoint_url = excluded.endpoint_url,
        model_name = excluded.model_name,
        credential_cipher = excluded.credential_cipher,
        include_subject = excluded.include_subject,
        require_consent = excluded.require_consent,
        translation_enabled = excluded.translation_enabled,
        translation_provider = excluded.translation_provider,
        translation_target_lang = excluded.translation_target_lang,
        revision = user_ai_configs.revision + 1,
        updated_at = excluded.updated_at
      RETURNING *`,
    )
      .bind(
        identity.userId,
        body.enabled ? 1 : 0,
        provider,
        checked.normalizedOriginAndPath,
        modelName,
        cipher,
        body.includeSubject === false ? 0 : 1,
        1,
        body.translationEnabled === false ? 0 : 1,
        translationProvider,
        translationTargetLang,
        now,
        identity.credentialId, identity.userId, identity.userId, revision,
      )
      .first<UserAiConfigRow>();
    if (!updated) throw new HttpError(409, "ai_config_changed");
    return json({ config: toPublicDto(updated, env) });
  }

  if (path === "/api/v1/ai/test" && request.method === "POST") {
    requireSession(identity, request, env);
    const body = await readJson(request);
    if (body.consentConfirmed !== true) throw new HttpError(409, "ai_consent_required");
    const cfg = await resolveRuntimeConfig(env, identity.userId);
    if (body.expectedRevision !== cfg.revision || body.destination !== cfg.endpointUrl) {
      throw new HttpError(409, "ai_config_changed");
    }
    const start = Date.now();
    await invokeChatModel(cfg, "You are a connectivity check.", "Reply with OK only.", 12000);
    return json({ ok: true, latencyMs: Date.now() - start });
  }

  if (path === "/api/v1/ai/translate" && request.method === "POST") {
    requireSession(identity, request, env);
    const body = await readJson(request);
    if (body.consentConfirmed !== true) throw new HttpError(409, "ai_consent_required");
    if (!Array.isArray(body.segments) || !body.segments.every((s) => typeof s === "string")) {
      throw new HttpError(400, "invalid_translation_segments");
    }
    const targetLang = typeof body.targetLang === "string" ? body.targetLang : undefined;
    const cacheKey = normalizeAiCacheKey(body.cacheKey);
    if (cacheKey?.startsWith("translate:")) {
      const cached = await readCachedAiResult<{ sourceLanguage: string; segmentsMap: Record<string, string> }>(
        env,
        identity.userId,
        cacheKey,
      );
      if (cached?.segmentsMap && (body.segments as string[]).every((s) => typeof cached.segmentsMap[s] === "string")) {
        return json({
          sourceLanguage: cached.sourceLanguage,
          translations: (body.segments as string[]).map((s) => cached.segmentsMap[s]!),
          cached: true,
        });
      }
    }
    const cfg = await resolveRuntimeConfig(env, identity.userId);
    const result = await translateSegmentsWithGateway({
      config: cfg,
      consentConfirmed: body.consentConfirmed,
      expectedRevision: body.expectedRevision,
      destination: body.destination,
      freeEndpoint: env.FREE_TRANSLATE_ENDPOINT,
      sourceLang: typeof body.sourceLang === "string" ? body.sourceLang : "auto",
      targetLang: targetLang ?? cfg.translationTargetLang,
      segments: body.segments as string[],
      folder: typeof body.folder === "string" ? body.folder : undefined,
      securityLevel:
        body.securityLevel === "danger" || body.securityLevel === "warning" ? body.securityLevel : "safe",
    });
    if (cacheKey?.startsWith("translate:")) {
      const existing = await readCachedAiResult<{ sourceLanguage: string; segmentsMap: Record<string, string> }>(
        env,
        identity.userId,
        cacheKey,
      );
      const mergedMap: Record<string, string> = { ...(existing?.segmentsMap ?? {}) };
      (body.segments as string[]).forEach((seg, idx) => {
        const val = result.translations[idx]?.trim();
        if (val) mergedMap[seg] = val;
      });
      await writeCachedAiResult(env, identity.userId, cacheKey, {
        sourceLanguage: result.sourceLanguage,
        segmentsMap: mergedMap,
      });
    }
    return json(result);
  }

  if (path === "/api/v1/ai/analyze" && request.method === "POST") {
    requireWriteScope(request, env, identity, "ai:execute");
    const body = await readJson(request);
    const task = body.task;
    if (task !== "preview") {
      requireSession(identity, request, env);
      if (body.consentConfirmed !== true) throw new HttpError(409, "ai_consent_required");
    }
    if (task !== "preview" && task !== "summary" && task !== "draft" && task !== "polish") {
      throw new HttpError(400, "invalid_ai_request");
    }
    const cacheKey = task === "summary" ? normalizeAiCacheKey(body.cacheKey) : null;
    if (cacheKey?.startsWith("summary:")) {
      const cached = await readCachedAiResult<Record<string, unknown>>(env, identity.userId, cacheKey);
      if (cached && cached.kind === "summary") {
        return json({ result: cached, cached: true });
      }
    }
    const cfg = await resolveRuntimeConfig(env, identity.userId);
    const result = await analyzeMailWithPrivacyGuard({
      config: cfg,
      expectedRevision: body.expectedRevision,
      destination: body.destination,
      task,
      subject: typeof body.subject === "string" ? body.subject : undefined,
      text: typeof body.text === "string" ? body.text : undefined,
      html: typeof body.html === "string" ? body.html : undefined,
      folder: typeof body.folder === "string" ? body.folder : undefined,
      securityLevel:
        body.securityLevel === "danger" || body.securityLevel === "warning" ? body.securityLevel : "safe",
      tone: body.tone === "friendly" ? "friendly" : "formal",
      targetLang: typeof body.targetLang === "string" ? body.targetLang : undefined,
      consentConfirmed: body.consentConfirmed === true,
    });
    if (cacheKey?.startsWith("summary:") && result.kind === "summary") {
      await writeCachedAiResult(env, identity.userId, cacheKey, result);
    }
    return json({ result });
  }

  throw new HttpError(405, "method_not_allowed");
}
