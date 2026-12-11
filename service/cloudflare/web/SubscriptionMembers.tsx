import { Button, Notice } from '@neuro/ui';
import { useEffect, useState } from "react";
import type { Compose } from "./api";
import type { UnifiedMessageSummary } from "./normal-inbox";
import { NormalMessageDetail } from "./NormalMessageDetail";
import { MessageDetail } from "./MessageDetail";
import { MessageList } from "./MessageList";
import { SubscriptionMethods } from "./SubscriptionMethods";
import { subscriptionMembersPath, type Subscription } from "./subscriptions-api";
import { useSubscriptionPage } from "./useSubscriptionPage";
import { messageSelectionKey } from "./mixed-organization-plan";
import { MessageWorkspace } from "./MessageWorkspace";
import { useSubscriptionReadFocus } from "./useSubscriptionReadFocus";

export function SubscriptionMembers({ item, query, revision, visible, refresh, onCompose, onClose }: {
  item: Subscription; query: string; revision: number; visible: boolean; refresh: () => void; onCompose: Compose; onClose: () => void;
}) {
  const list = useSubscriptionPage<UnifiedMessageSummary>(subscriptionMembersPath(item, query), revision, visible, true);
  const focus = useSubscriptionReadFocus(list.pending, list.error, visible, ".message-open");
  const [selected, setSelected] = useState<UnifiedMessageSummary | null>(null);
  useEffect(() => {
    const page = list.page;
    if (!visible || list.pending || list.error || !page) return;
    setSelected(previous => {
      if (!previous) return null;
      return page.items.find(row => messageSelectionKey(row) === messageSelectionKey(previous))
        ?? (page.nextCursor ? previous : null);
    });
  }, [list.page, list.pending, list.error, visible]);
  return <section aria-label="订阅成员"><h3>{item.name}</h3>
    <Button type="button" onClick={onClose} variant="quiet" wrap>关闭订阅</Button>
    <SubscriptionMethods key={item.methods.join("\n")} methods={item.methods} />
    <MessageWorkspace selected={!!selected} active={visible} onBack={() => setSelected(null)} list={<div ref={focus.containerRef} tabIndex={-1} role="group" aria-label="订阅邮件列表">
    {list.error && <Notice role="alert" tone="danger">{list.error}</Notice>}
    {(list.pending || !list.error || !!list.page?.items.length) && <Notice role="status" tone="info">{list.pending ? "读取订阅邮件…" : `已加载 ${list.page?.items.length ?? 0} 封订阅邮件`}</Notice>}
    {list.page && (!!list.page.items.length || (!list.error && !list.pending)) && <MessageList items={list.page.items} pending={list.pending} onOpen={setSelected}
      selectedKey={selected ? messageSelectionKey(selected) : undefined} />}
    {list.error ? <Button data-subscription-retry type="button" disabled={list.pending} onClick={event => focus.read(event.currentTarget,
      list.firstPageFailed ? 0 : list.page?.items.length ?? 0, list.retry)} wrap>重试读取订阅邮件</Button>
      : list.page?.nextCursor && <Button type="button" disabled={list.pending}
        onClick={event => focus.read(event.currentTarget, list.page?.items.length ?? 0, list.loadMore)} wrap>加载更多订阅邮件</Button>}
    </div>}>
    {selected?.sourceKind === "normal" ? <NormalMessageDetail key={`normal:${selected.accountId}:${selected.serverFolderId || "inbox"}:${selected.id}:${revision}`} {...selected} />
      : selected && <MessageDetail key={`temporary:${selected.id}-${revision}`} mailboxId={selected.mailboxId} id={selected.id} onCompose={onCompose}
      onStateChanged={refresh} onLabelsChanged={refresh} onRemoved={() => { setSelected(null); refresh(); }} />}
    </MessageWorkspace>
  </section>;
}
