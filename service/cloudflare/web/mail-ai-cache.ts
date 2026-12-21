import { api } from "./api";

export interface CachedSummaryPayload {
  summaryTitle: string;
  summary: string;
  deadlines: Array<{ label: string; timeText: string; urgent: boolean }>;
}

export interface CachedTranslationPayload {
  sourceLanguage: string;
  segmentsMap: Record<string, string>;
}

export const TRANSLATION_LANGUAGES = [
  { code: "zh-CN", label: "简体中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "zh-TW", label: "繁體中文" },
] as const;

export type TranslationLangCode = (typeof TRANSLATION_LANGUAGES)[number]["code"];

const summaryMemoryCache = new Map<string, CachedSummaryPayload>();
const translationMemoryCache = new Map<string, CachedTranslationPayload>();

function sanitizeKeyToken(value: string): string {
  return value.replace(/[^A-Za-z0-9:_./@-]/g, "_").slice(0, 160) || "msg";
}

export function buildSummaryCacheKey(messageKey: string): string {
  return `summary:${sanitizeKeyToken(messageKey)}`;
}

export function buildTranslationCacheKey(messageKey: string, targetLang: string): string {
  return `translate:${sanitizeKeyToken(targetLang)}:${sanitizeKeyToken(messageKey)}`;
}

export function getSummaryFromMemory(cacheKey: string): CachedSummaryPayload | null {
  return summaryMemoryCache.get(cacheKey) ?? null;
}

export function setSummaryInMemory(cacheKey: string, payload: CachedSummaryPayload): void {
  summaryMemoryCache.set(cacheKey, payload);
}

export function getTranslationFromMemory(cacheKey: string): CachedTranslationPayload | null {
  return translationMemoryCache.get(cacheKey) ?? null;
}

export function setTranslationInMemory(cacheKey: string, payload: CachedTranslationPayload): void {
  translationMemoryCache.set(cacheKey, payload);
}

export async function lookupServerAiCache<T>(
  cacheKey: string,
  signal?: AbortSignal,
): Promise<T | null> {
  try {
    const res = await api<{ hit: T | null }>(
      `/ai/cache?key=${encodeURIComponent(cacheKey)}`,
      "GET",
      undefined,
      undefined,
      signal,
    );
    return res.hit ?? null;
  } catch {
    return null;
  }
}

export function clearInMemoryAiCachesForLogout(): void {
  summaryMemoryCache.clear();
  translationMemoryCache.clear();
}
