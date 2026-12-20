import type { Env, Identity } from "./contracts";
import type { inboxQuery } from "./inbox-query";
import type { NormalSearchContext } from "./normal-search-index";
import { normalPlatformState, type NormalPlatformColumns } from "./normal-message-state";
import { normalMessageSelection } from "./normal-message-selection";
import { messagePreview } from "./message-preview";

export interface NormalAggregateRow extends NormalPlatformColumns {
  id: string; account_id: string; epoch_id: string; uid: number; sender: string; recipient: string; subject: string;
  preview_text?: string; preview_html?: string;
  received_at: number; observed_at: number; flags: string; display_name: string; email_address: string; sortTime: number;
  source_folder_id: string | null; source_folder_name: string | null;
}
export async function normalAggregateRows(env: Env, identity: Identity, contexts: NormalSearchContext[],
  filters: Awaited<ReturnType<typeof inboxQuery>>["filters"], limit: number, cursor: { time: number; id: string } | null) {
  const scope = await normalMessageSelection(env, identity, contexts, filters);
  if (!contexts.length || filters.mailboxId || filters.providerId) return [];
  // Folder-specific projections can differ even when the original RFC 822 bytes are identical.
  const preferred = filters.dedup ? `,FIRST_VALUE(m.source_folder_id) OVER (PARTITION BY m.account_id,m.raw_sha256
    ORDER BY (m.source_folder_id IS NULL) DESC,m.id DESC) AS preferred_folder` : "";
  const page = cursor ? "AND (m.received_at<? OR (m.received_at=? AND m.id<?))" : "";
  return (await env.DB.prepare(`WITH ${scope.visible}, matches AS (
    SELECT ${scope.summary}${preferred} FROM visible m WHERE ${scope.matches})
    SELECT ${scope.summary},m.received_at AS sortTime FROM matches m
    WHERE ${filters.dedup ? "m.source_folder_id IS m.preferred_folder" : "1"} ${page}
    ORDER BY m.received_at DESC,m.id DESC LIMIT ?`)
    .bind(...scope.values, ...scope.matchValues, ...(cursor ? [cursor.time, cursor.time, cursor.id] : []), limit + 1)
    .all<NormalAggregateRow>()).results;
}
export function normalAggregateView(row: NormalAggregateRow) {
  return { sourceKind: "normal" as const, id: row.id, accountId: row.account_id, epochId: row.epoch_id, uid: row.uid,
    ...(row.source_folder_id ? { serverFolderId: row.source_folder_id, serverFolderName: row.source_folder_name } : {}),
    sender: row.sender, recipient: row.recipient, subject: row.subject, receivedAt: row.received_at, observedAt: row.observed_at,
    ...messagePreview({ sender: row.sender, subject: row.subject, textBody: row.preview_text ?? "", htmlBody: row.preview_html ?? "" }),
    remoteFlags: JSON.parse(row.flags) as string[], platformState: normalPlatformState(row), mailboxAddress: row.email_address, mailboxDisplayName: row.display_name };
}
