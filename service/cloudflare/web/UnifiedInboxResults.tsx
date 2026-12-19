import { useConfirmation } from "./Confirmation";
import { Button, Icon, Notice } from '@neuro/ui';
import { MailArtwork } from './MailArtwork';
import { useEffect, useRef, useState } from "react";
import { api, errorMessage, type Compose, type Page } from "./api";
import type { UnifiedMessageSummary } from "./normal-inbox";
import { NormalMessageDetail } from "./NormalMessageDetail";
import { MessageDetail } from "./MessageDetail";
import { MessageList } from "./MessageList";
import type { Label } from "./labels-api";
import type { Folder } from "./folders-api";
import { BatchOrganization } from "./BatchOrganization";
import type { OrganizationController } from "./useOrganization";
import { useNormalOrganization } from "./NormalOrganization";
import { useMixedOrganization } from "./MixedOrganization";
import { canOrganizeMessage, messageSelectionKey } from "./mixed-organization-plan";
import { MessageWorkspace } from './MessageWorkspace';

type InboxPage = Page<UnifiedMessageSummary>;
const pageSize = 25;

// Only the server can decide whether an item still belongs to the active filter.
// Rebuild the previous window with fresh cursors, up to 100 items per cache GET.
async function refreshWindow(path: string, depth: number, reading: string | null, signal: AbortSignal): Promise<InboxPage> {
  const items: UnifiedMessageSummary[] = [];
  let nextCursor: string | null = null;
  for (let remaining = depth; remaining > 0; remaining -= 100) {
    const limit = Math.min(remaining, 100);
    const cursor: string = nextCursor ? `&cursor=${encodeURIComponent(nextCursor)}` : "";
    const batch: InboxPage = await api(`${path}&limit=${limit}${cursor}`, "GET", undefined, undefined, signal);
    items.push(...batch.items);
    nextCursor = batch.nextCursor;
    if (!nextCursor) break;
  }
  // A new arrival may have pushed the open letter just over the last page boundary.
  // Check at most one more page, and don't expand the list for an archived letter.
  if (reading && nextCursor && !items.some(item => messageSelectionKey(item) === reading)) {
    const extra = await api<InboxPage>(`${path}&cursor=${encodeURIComponent(nextCursor)}`, "GET", undefined, undefined, signal);
    if (extra.items.some(item => messageSelectionKey(item) === reading)) {
      items.push(...extra.items);
      nextCursor = extra.nextCursor;
    }
  }
  return { items, nextCursor };
}

export function UnifiedInboxResults({ query, onCompose, labels, folders, action, revision, refresh, onEmpty }: {
  onEmpty?: () => void;
  query: string; onCompose: Compose; labels: Label[]; folders: Folder[]; action: OrganizationController; revision: number; refresh: () => void;
}) {
  const [page, setPage] = useState<InboxPage | null>(null), [selected, setSelected] = useState<UnifiedMessageSummary | null>(null);
  const [error, setError] = useState(""), [pending, setPending] = useState(true), [selection, setSelection] = useState<string[]>([]);
  const depth = useRef(pageSize), generation = useRef(0), path = `/messages?${query}`;
  const [filingKey, setFilingKey] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null), busy = useRef(false);
  const normal = useNormalOrganization(), mixed = useMixedOrganization(), locked = action.locked || normal.locked || mixed.locked;
  function display(value: InboxPage) {
    depth.current = Math.max(1, Math.ceil(value.items.length / pageSize)) * pageSize;
    setPage(value);
  }
  function selectPage() {
    if (!page || busy.current || locked) return;
    const lastPage = page.items.slice(depth.current - pageSize);
    setSelection(lastPage.filter(canOrganizeMessage).map(messageSelectionKey));
  }
  useEffect(() => {
    const current = ++generation.current; setPending(true); setError(""); setSelection([]);
    const controller = new AbortController(); activeRequest.current = controller; busy.current = true;
    const reading = selected && messageSelectionKey(selected);
    refreshWindow(path, depth.current, reading, controller.signal).then(value => {
      if (current !== generation.current) return;
      display(value);
      setSelected(previous => {
        if (!previous) return null;
        const key = messageSelectionKey(previous);
        return value.items.find(item => messageSelectionKey(item) === key) ?? null;
      });
    }).catch(failure => {
      if (current !== generation.current) return;
      setPage(null); setSelected(null); setError(errorMessage(failure));
    })
      .finally(() => { if (current === generation.current) { busy.current = false; setPending(false); } });
    return () => { generation.current++; controller.abort(); activeRequest.current?.abort(); activeRequest.current = null; };
  }, [path, revision]);
  async function more() {
    if (busy.current || !page?.nextCursor) return; const current = ++generation.current; busy.current = true; setPending(true); setError("");
    const controller = new AbortController(); activeRequest.current = controller;
    try {
      const next = await api<InboxPage>(`${path}&cursor=${encodeURIComponent(page.nextCursor)}`, "GET", undefined, undefined, controller.signal);
      if (current === generation.current) display({ ...next, items: [...page.items, ...next.items] });
    } catch (failure) { if (current === generation.current) setError(errorMessage(failure)); }
    finally { if (current === generation.current) { busy.current = false; setPending(false); } }
  }
  const batchAction: OrganizationController = { ...action, locked, submit: async (ids, patch) => {
    if (!ids || !patch) return action.submit();
    if (locked) return;
    const targets = page?.items.filter(item => ids.includes(messageSelectionKey(item))) ?? [];
    if (targets.length !== ids.length) { setError("选择的邮件已变化，请刷新列表"); return; }
    if (targets.some(item => !canOrganizeMessage(item))) { setError("邮件来源已变化，请刷新列表"); return; }
    if (patch.trashed === true && !(await confirm(`将选择的 ${targets.length} 封邮件移到平台回收站？不会删除远端邮件。`))) return;
    if (targets.some(item => item.sourceKind === "normal")) return mixed.submit(targets, patch);
    return action.submit(targets.map(item => item.id), patch);
  } };
  const confirm = useConfirmation([path, revision, page, locked, selection]);
  const address = page?.items[0]?.mailboxAddress;
  const singleSource = address && page?.items.every(item => item.mailboxAddress === address
    && (item.sourceKind !== "normal" || !item.serverFolderId)) ? address : undefined;
  return <MessageWorkspace listFirst selected={!!selected} readingKey={selected && messageSelectionKey(selected)} onBack={() => setSelected(null)} list={<>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    <BatchOrganization compact empty={!page?.items.length} source={singleSource} ids={selection} labels={labels} folders={folders} action={batchAction} disabled={pending || locked || !page?.items.length}
      selectPage={selectPage} clear={() => setSelection([])} meta={<div className="inbox-list-meta">
        <small role="status">{pending ? "读取缓存…" : page && <><span className="n-sr-only">已加载 </span>{page.items.length}<span className="n-sr-only"> 封</span></>}</small>
        <Button aria-label="刷新缓存列表" title="刷新" disabled={pending || locked} onClick={refresh} variant="quiet" compact className="inbox-icon-btn"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" /></svg></Button>
      </div>} />
    {page && !page.items.length && onEmpty ? <div className="inbox-empty">
      <MailArtwork /><h2>暂无邮件</h2>
      <Button onClick={onEmpty} variant="secondary"><Icon name="plus" />添加或同步邮箱</Button>
    </div> : page && <MessageList singleSource={!!singleSource} items={page.items} pending={pending || locked} onOpen={setSelected} selection={selection} selectionKey={messageSelectionKey} selectedKey={selected ? messageSelectionKey(selected) : undefined}
      onSelect={(id, checked) => setSelection(old => checked ? [...new Set([...old, id])].slice(0, 50) : old.filter(value => value !== id))} />}
    {page?.nextCursor && <div className="inbox-load-more"><Button disabled={pending || locked} onClick={() => void more()} variant="quiet" compact wrap>加载更多聚合邮件</Button></div>}
    </>}>
    {selected?.sourceKind === "normal" ? <NormalMessageDetail key={`${messageSelectionKey(selected)}:${revision}`} {...selected}
      filingControl={{ open: filingKey === messageSelectionKey(selected), onOpenChange: open => setFilingKey(open ? messageSelectionKey(selected) : null) }} />
      : selected && <MessageDetail key={`temporary:${selected.id}:${revision}`} mailboxId={selected.mailboxId} id={selected.id}
        onStateChanged={refresh} onLabelsChanged={refresh} onRemoved={() => { setSelected(null); refresh(); }} onCompose={onCompose} />}
  </MessageWorkspace>;
}
