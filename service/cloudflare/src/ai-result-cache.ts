import { unixNow, type Env } from "./contracts";
import { openVault, sealVault } from "./mailbox-vault";

interface MailAiCacheRow {
  result_cipher: string;
}

const VALID_CACHE_KEY_RE = /^(?:summary|translate):[A-Za-z0-9:_./@-]{1,220}$/;

function cacheVaultContext(userId: string, cacheKey: string) {
  return {
    id: cacheKey,
    user_id: userId,
    provider_id: "ai-result-cache",
    purpose: "ee-ai-result-cache-v1",
  };
}

export function normalizeAiCacheKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return VALID_CACHE_KEY_RE.test(trimmed) ? trimmed : null;
}

export async function readCachedAiResult<T>(
  env: Env,
  userId: string,
  cacheKey: string,
): Promise<T | null> {
  if (!env.MAILBOX_KEYRING) return null;
  try {
    const row = await env.DB.prepare(
      "SELECT result_cipher FROM mail_ai_result_cache WHERE user_id = ? AND cache_key = ?",
    )
      .bind(userId, cacheKey)
      .first<MailAiCacheRow>();
    if (!row?.result_cipher) return null;
    const opened = await openVault<{ payload?: T }>(
      env,
      cacheVaultContext(userId, cacheKey),
      row.result_cipher,
    );
    return opened.payload ?? null;
  } catch {
    return null;
  }
}

export async function writeCachedAiResult<T>(
  env: Env,
  userId: string,
  cacheKey: string,
  payload: T,
): Promise<void> {
  if (!env.MAILBOX_KEYRING) return;
  try {
    const cipher = await sealVault(
      env,
      cacheVaultContext(userId, cacheKey),
      { payload },
    );
    const now = unixNow();
    await env.DB.prepare(
      `INSERT INTO mail_ai_result_cache (user_id, cache_key, result_cipher, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, cache_key) DO UPDATE SET
         result_cipher = excluded.result_cipher,
         updated_at = excluded.updated_at`,
    )
      .bind(userId, cacheKey, cipher, now)
      .run();
  } catch {
    // Cache persistence is best-effort optimization and must not fail a completed model response.
  }
}
