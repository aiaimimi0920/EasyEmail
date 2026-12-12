import { ApiError } from "./api";
import type { NormalSyncRequest } from "./normal-inbox";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown) => typeof value === "string" && uuid.test(value);
const integer = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;

// History is a display and pending-work hint, never proof of a particular attempt.
// Its older IDs need not follow the current request/batch UUID format.
export function checkedSyncHistory(value: unknown, accountId: string, serverFolderId: string) {
  const items = (value as { items?: NormalSyncRequest[] } | null)?.items;
  if (!Array.isArray(items) || items.length > 20 || items.some(row => !row || typeof row.id !== "string" || !row.id
    || row.accountId !== accountId || (row.serverFolderId ?? "") !== serverFolderId || !integer(row.accountRevision, 1)
    || !integer(row.createdAt, 1) || !["pending", "committed", "failed"].includes(row.state)
    || (row.state === "committed" ? !row.result || !integer(row.result.stored, 0, 3) || !Array.isArray(row.result.skipped)
      || row.result.stored + row.result.skipped.length > 3 : row.result !== null))) return null;
  return items;
}

export function checkedNormalSync(value: unknown, accountId: string, revision: number, key: string, serverFolderId: string) {
  const row = value as NormalSyncRequest | null, result = row?.result;
  if (!row || typeof row !== "object" || !isId(row.id) || row.accountId !== accountId || row.requestKey !== key
    || row.accountRevision !== revision || (row.serverFolderId ?? "") !== serverFolderId
    || !["pending", "committed", "failed"].includes(row.state) || !integer(row.createdAt, 1)
    || (row.finishedAt !== null && !integer(row.finishedAt, 1)) || (row.errorCode !== null && typeof row.errorCode !== "string")
    || (row.state === "pending" && (row.finishedAt !== null || row.errorCode !== null || result !== null))
    || (row.state === "failed" && (row.errorCode === null || result !== null))
    || (row.state === "committed" && (row.errorCode !== null || row.finishedAt === null || !result
      || result.accountRevision !== revision || !isId(result.batchId) || !isId(result.epochId)
      || !integer(result.stored, 0, 3) || typeof result.complete !== "boolean" || typeof result.reset !== "boolean"
      || typeof result.cursor?.uidValidity !== "string" || !/^[1-9]\d{0,9}$/.test(result.cursor.uidValidity) || Number(result.cursor.uidValidity) > 4294967295
      || !integer(result.cursor.afterUid, 0, 4294967295) || !Array.isArray(result.skipped) || result.stored + result.skipped.length > 3
      || result.skipped.some(item => !item || !integer(item.uid, 1, result.cursor.afterUid) || !["message_missing", "message_too_large"].includes(item.reason))
      || new Set(result.skipped.map(item => item.uid)).size !== result.skipped.length))) {
    throw new ApiError(502, "normal_sync_response_invalid");
  }
  return row;
}
export function normalSyncRejectedBeforeReservation(error: unknown) {
  if (!(error instanceof ApiError)) return false;
  const safe: Record<string, number> = { invalid_normal_account_request: 400, idempotency_key_required: 400,
    insufficient_scope: 403, origin_denied: 403, normal_server_folder_not_current: 404, normal_server_folder_not_selectable: 409,
    normal_account_changed: 409, normal_account_disabled: 409, normal_inbox_changed_or_limit: 409, rate_limited: 429 };
  return safe[error.message] === error.status;
}
