import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, type Message } from "./api";
import type { Conversation } from "./conversations-api";
import { normalMessagePath, type NormalMail, type UnifiedMessageSummary } from "./normal-inbox";
import { useConversationPage } from "./useConversationPage";

export type LoadedMail = Message | NormalMail;
export const messageKey = (item: UnifiedMessageSummary) => `${item.sourceKind ?? "temporary"}:${item.id}`;

export function detailEndpoint(item: UnifiedMessageSummary): string {
  return item.sourceKind === "normal"
    ? normalMessagePath(item)
    : `/mailboxes/${item.mailboxId}/messages/${item.id}`;
}

// The pane is keyed by the selected anchor and query. Keep reads scoped to that
// lifetime, but independent of the reader bundle, draft edits and sibling cards.
export function useConversationThread(
  conversation: Conversation,
  memberQuery: string,
  revision: number,
  onResolvedLatestId?: (latestId: string) => void,
) {
  const anchor = useRef(conversation.id);
  const members = useConversationPage<UnifiedMessageSummary>(
    `/conversations/${anchor.current}/messages?${memberQuery}`, revision,
  );
  const items = members.page?.items;
  const latest = items?.at(-1) ?? conversation.latest;
  const totalCount = items?.length || conversation.messageCount;
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [details, setDetails] = useState<Record<string, LoadedMail>>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => {
      active.abort();
      controller.current = null;
      requested.current.clear();
    };
  }, []);

  const latestKey = messageKey(latest);
  useEffect(() => {
    if (!items?.length) return;
    // Pin the first visible body. A background refresh must not collapse it or fetch a new reply.
    setExpanded(previous => previous ?? new Set([latestKey]));
    onResolvedLatestId?.(latest.id);
  }, [items?.length, latest.id, latestKey, onResolvedLatestId]);

  const isExpanded = useCallback((key: string) => totalCount <= 1 || (expanded?.has(key) ?? key === latestKey),
    [totalCount, expanded, latestKey]);
  const toggleCard = useCallback((key: string) => {
    setExpanded(previous => {
      const next = new Set(previous ?? [latestKey]);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, [latestKey]);
  const retry = useCallback((key: string) => {
    requested.current.delete(key);
    setFailures(previous => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }, []);

  useEffect(() => {
    const signal = controller.current?.signal;
    if (!items || !signal) return;
    for (const item of items) {
      const key = messageKey(item);
      if (!isExpanded(key) || failures[key] || requested.current.has(key)) continue;
      requested.current.add(key);
      void api<{ message: LoadedMail }>(detailEndpoint(item), "GET", undefined, undefined, signal)
        .then(({ message }) => {
          if (signal.aborted) return;
          const matches = message?.id === item.id && (item.sourceKind === "normal"
            ? "accountId" in message && message.accountId === item.accountId && message.epochId === item.epochId
            : "mailboxId" in message && message.mailboxId === item.mailboxId);
          if (!matches || typeof message.textBody !== "string" || typeof message.htmlBody !== "string") {
            setFailures(previous => ({ ...previous, [key]: "邮件正文响应无效" }));
            return;
          }
          setDetails(previous => ({ ...previous, [key]: message }));
        })
        .catch(failure => {
          if (!signal.aborted) setFailures(previous => ({ ...previous, [key]: errorMessage(failure) }));
        });
    }
  }, [items, isExpanded, failures]);

  return { members, items: items ?? [], latest, totalCount, details, failures, isExpanded, toggleCard, retry };
}
