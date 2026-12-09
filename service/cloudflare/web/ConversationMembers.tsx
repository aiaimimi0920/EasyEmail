import { Button, Notice } from '@neuro/ui';
import { useEffect, useState } from "react";
import type { Compose } from "./api";
import type { UnifiedMessageSummary } from "./normal-inbox";
import { NormalMessageDetail } from "./NormalMessageDetail";
import { MessageDetail } from "./MessageDetail";
import { MessageList } from "./MessageList";
import { useConversationPage } from "./useConversationPage";
import { messageSelectionKey } from "./mixed-organization-plan";
import { MessageWorkspace } from "./MessageWorkspace";

export function ConversationMembers({ id, query, revision, refresh, onCompose, onClose }: {
  id: string; query: string; revision: number; refresh: () => void; onCompose: Compose; onClose: () => void;
}) {
  const list = useConversationPage<UnifiedMessageSummary>(`/conversations/${id}/messages?${query}`, revision);
  const [selected, setSelected] = useState<UnifiedMessageSummary | null>(null);
  useEffect(() => {
    const page = list.page;
    if (list.pending || list.error || !page) return;
    setSelected(previous => {
      if (!previous) return null;
      return page.items.find(item => messageSelectionKey(item) === messageSelectionKey(previous))
        ?? (page.nextCursor ? previous : null);
    });
  }, [list.page, list.pending, list.error]);
  return <section aria-label="会话邮件">
    <div className="conversation-heading"><h3>会话邮件</h3>
      <Button type="button" onClick={onClose} variant="quiet" wrap>关闭会话</Button></div>
    <MessageWorkspace selected={!!selected} onBack={() => setSelected(null)} list={<>
    {list.error && <Notice role="alert" tone="danger">{list.error}</Notice>}
    <small role="status">{list.pending ? "读取会话邮件…" : `已加载 ${list.page?.items.length ?? 0} 封会话邮件`}</small>
    {list.page && <MessageList items={list.page.items} pending={list.pending} onOpen={setSelected}
      selectedKey={selected ? messageSelectionKey(selected) : undefined} />}
    {list.page?.nextCursor && <Button disabled={list.pending} onClick={list.loadMore} wrap>加载更多会话邮件</Button>}
    </>}>
    {selected?.sourceKind === "normal" ? <NormalMessageDetail key={`normal:${selected.accountId}:${selected.serverFolderId || "inbox"}:${selected.id}:${revision}`} {...selected} />
      : selected && <MessageDetail key={`temporary:${selected.id}-${revision}`} mailboxId={selected.mailboxId} id={selected.id} onCompose={onCompose}
      onStateChanged={refresh} onLabelsChanged={refresh} onRemoved={() => { setSelected(null); refresh(); }} />}
    </MessageWorkspace>
  </section>;
}
