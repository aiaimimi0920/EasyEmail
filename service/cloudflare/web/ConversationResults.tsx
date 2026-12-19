import { Button, Notice } from '@neuro/ui';
import { useEffect, useState } from "react";
import { dateText, type Compose } from "./api";
import { conversationKey, conversationMemberQuery, type Conversation } from "./conversations-api";
import { useConversationPage } from "./useConversationPage";
import { ConversationMembers } from "./ConversationMembers";

const basis = { headers: "邮件头关联", subject: "主题分组", single: "独立邮件" };
export function ConversationResults({ query, revision, refresh, onCompose }: { query: string; revision: number; refresh: () => void; onCompose: Compose }) {
  const list = useConversationPage<Conversation>(`/conversations?${query}`, revision), [selected, setSelected] = useState<Conversation | null>(null);
  useEffect(() => {
    const page = list.page;
    if (list.pending || list.error || !page) return;
    setSelected(previous => {
      if (!previous) return null;
      return page.items.find(item => conversationKey(item) === conversationKey(previous))
        ?? (page.nextCursor ? previous : null);
    });
  }, [list.page, list.pending, list.error]);
  return <section aria-label="会话列表" className="inbox-conversations">
    <div className="conversation-heading">
      <small role="status">{list.pending ? "读取会话…" : <><span className="n-sr-only">已加载 </span>{list.page?.items.length ?? 0} 个会话</>}</small>
      <Button type="button" disabled={list.pending} onClick={refresh} variant="quiet" compact aria-label="刷新会话列表" wrap>
        <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" /></svg>
        刷新
      </Button>
    </div>
    {list.error && <Notice role="alert" tone="danger">{list.error}</Notice>}
    <ul className="conversation-list">{list.page?.items.map(item => {
      const subject = item.latest.subject || "（无主题）";
      const active = !!selected && conversationKey(item) === conversationKey(selected);
      return <li key={conversationKey(item)} data-unread={item.unreadCount > 0 ? "true" : "false"}>
        <Button type="button" className="conversation-row" disabled={list.pending} aria-pressed={active}
          aria-label={`打开会话 ${subject}`} onClick={() => setSelected(item)} variant="quiet" wrap>
          <span className="message-unread-dot" aria-hidden="true" />
          <span className="conversation-body">
            <span className="conversation-top">
              <bdi className="conversation-subject" title={subject}>{subject}</bdi>
              <small className="conversation-meta">{item.messageCount} 封 · {item.unreadCount} 封未读{item.starred ? " · 星标" : ""} · {basis[item.basis]}{item.limited ? " · 部分邮件头不可用" : ""}</small>
            </span>
            <span className="conversation-sub">
              <small>{item.latest.mailboxDisplayName || item.latest.mailboxAddress}{item.latest.sourceKind === "normal" && item.latest.serverFolderId ? ` · ${item.latest.serverFolderName || "服务器文件夹"}` : ""}</small>
              <time>{dateText(item.latest.receivedAt)}</time>
            </span>
          </span>
        </Button>
      </li>;
    })}</ul>
    {!list.pending && list.page?.items.length === 0 && <p className="inbox-conv-empty">暂无匹配的会话</p>}
    {list.page?.nextCursor && <div className="inbox-load-more"><Button disabled={list.pending} onClick={list.loadMore} variant="quiet" compact wrap>加载更多会话</Button></div>}
    {selected && <div className="conversation-detail-wrap"><ConversationMembers key={`${conversationKey(selected)}-${query}`} id={selected.id} query={conversationMemberQuery(selected, query)} revision={revision} refresh={refresh}
      onCompose={onCompose} onClose={() => setSelected(null)} /></div>}
  </section>;
}
