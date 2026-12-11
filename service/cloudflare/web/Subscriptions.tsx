import { Button, Field, Input, Notice, Panel, Select } from '@neuro/ui';
import { useEffect, useState } from "react";
import { dateText, type Compose } from "./api";
import { subscriptionIdentity, type Subscription } from "./subscriptions-api";
import { useNormalOrganization } from "./NormalOrganization";
import { useSubscriptionPage } from "./useSubscriptionPage";
import { useSubscriptionMutation } from "./useSubscriptionMutation";
import { SubscriptionMembers } from "./SubscriptionMembers";
import { useSubscriptionReadFocus } from "./useSubscriptionReadFocus";

export function Subscriptions({ visible, onCompose }: { visible: boolean; onCompose: Compose }) {
  const [queryInput, setQueryInput] = useState(""), [search, setSearch] = useState(""), [visibility, setVisibility] = useState("active");
  const [sources, setSources] = useState("all"), normal = useNormalOrganization();
  const [revision, setRevision] = useState(0), [selected, setSelected] = useState<Subscription | null>(null);
  const refresh = () => setRevision(old => old + 1), action = useSubscriptionMutation(() => { setSelected(null); refresh(); });
  const query = new URLSearchParams({ sources, folder: "all", visibility, q: search }).toString(), pageRevision = revision + normal.revision;
  const list = useSubscriptionPage<Subscription>(`/subscriptions?${query}`, pageRevision, visible);
  const focus = useSubscriptionReadFocus(list.pending, list.error, visible, "[data-subscription-open]");
  useEffect(() => {
    const page = list.page;
    if (!visible || list.pending || list.error || !page) return;
    setSelected(previous => {
      if (!previous) return null;
      return page.items.find(row => subscriptionIdentity(row) === subscriptionIdentity(previous))
        ?? (page.nextCursor ? previous : null);
    });
  }, [list.page, list.pending, list.error, visible]);
  const item = !list.firstPageFailed ? selected : null;
  return <Panel className="card" aria-label="订阅管理"><h2>我的订阅</h2>
    <form className="row subscription-search" onSubmit={event => { event.preventDefault(); if (action.locked) return; setSearch(queryInput); setSelected(null); refresh(); }}>
      <Field label="搜索订阅邮件"><Input value={queryInput} maxLength={160} disabled={action.locked} onChange={event => setQueryInput(event.target.value)} /></Field>
      <Field label="订阅来源"><Select aria-label="订阅来源" value={sources} disabled={action.locked} onChange={event => { setSources(event.target.value); setSelected(null); }}>
        <option value="all">全部邮箱</option><option value="temporary">临时邮箱</option><option value="normal">普通邮箱</option>
      </Select></Field>
      <Field label="订阅可见性"><Select aria-label="订阅可见性" value={visibility} disabled={action.locked} onChange={event => { setVisibility(event.target.value); setSelected(null); }}>
        <option value="active">可见</option><option value="hidden">已隐藏</option><option value="all">全部</option>
      </Select></Field>
      <Button disabled={list.pending || action.locked} variant="primary" type="submit" wrap>搜索订阅</Button>
      <Button type="button" disabled={list.pending || action.locked} onClick={event => focus.read(event.currentTarget, 0, refresh)} variant="quiet" wrap>刷新订阅</Button>
    </form>
    <small>隐藏仅影响平台列表，不会停止收件或代为退订。</small>
    {action.error && <Notice role="alert" tone="danger">{action.error}</Notice>}
    {action.attempt && <p>订阅操作键：<code data-testid="subscription-operation-key">{action.attempt.key}</code></p>}
    {action.locked && !action.pending && <Button onClick={() => action.submit()} wrap>核对原订阅操作</Button>}
    {action.locked && !action.pending && <Button onClick={() => action.submit(undefined, true)} wrap>只读核对原订阅操作</Button>}
    <div className="subscription-list" ref={focus.containerRef} tabIndex={-1} role="group" aria-label="订阅列表">
    {list.error && <Notice role="alert" tone="danger">{list.error}</Notice>}
    {(list.pending || !list.error || !!list.page?.items.length) && <Notice role="status" tone="info">{list.pending ? "读取订阅…" : `已加载 ${list.page?.items.length ?? 0} 个订阅`}</Notice>}
    <ul>{list.page?.items.map(row => <li key={subscriptionIdentity(row)}><div>
      <Button data-subscription-open type="button" disabled={list.pending} aria-pressed={!!selected && subscriptionIdentity(row) === subscriptionIdentity(selected)}
        onClick={() => setSelected(row)} variant="quiet" wrap>查看订阅 {row.name}</Button>
      <small>{row.messageCount} 封 · {row.unreadCount} 封未读 · 版本 {row.version}</small>
      <small>{row.latest.mailboxDisplayName || row.latest.mailboxAddress} · {dateText(row.latest.receivedAt)}{row.limited ? " · 部分订阅头或退订方法不可用" : ""}</small>
      {row.latest.sourceKind === "normal" && row.latest.serverFolderId && <small>{row.latest.serverFolderName || "服务器文件夹"}</small>}
      </div>
      <Button type="button" aria-label={`${row.hidden ? "恢复" : "隐藏"}订阅 ${row.name}`} disabled={list.pending || action.locked} onClick={() => action.submit(row)} variant="quiet" wrap>{row.hidden ? "恢复" : "隐藏"}</Button>
    </li>)}</ul>
    {!list.pending && !list.error && list.page?.items.length === 0 && <p>暂无匹配的订阅</p>}
    {list.page?.nextCursor && <Button disabled={list.pending || action.locked}
      onClick={event => focus.read(event.currentTarget, list.page?.items.length ?? 0, list.loadMore)} wrap>加载更多订阅</Button>}
    </div>
    {item && <SubscriptionMembers key={`${subscriptionIdentity(item)}:${query}`} item={item} query={query} revision={pageRevision} visible={visible} refresh={refresh}
      onCompose={onCompose} onClose={() => setSelected(null)} />}
  </Panel>;
}
