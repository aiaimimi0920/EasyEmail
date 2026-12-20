import { Button, Checkbox, Field, Icon, IconButton, Input, Notice, Panel, Select } from "@neuro/ui";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage, type Compose, type Mailbox, type Page } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { CreateMailboxDialog } from "./CreateMailboxDialog";
import { InboxMailboxRail, type InboxNavView, type InboxProviderInfo, type InboxRailCounts } from "./InboxMailboxRail";
import { InboxMailboxStrip } from "./InboxMailboxStrip";
import { InboxOutgoingViews, type OutgoingViewKind } from "./InboxOutgoingViews";
import type { DraftOpenIntent } from "./InboxOutgoingDetail";
import { loadLabels, type Label } from "./labels-api";
import { LabelManager } from "./LabelManager";
import { useOrganization } from "./useOrganization";
import { folderOptions, loadFolders, type Folder } from "./folders-api";
import { FolderManager } from "./FolderManager";
import { ConversationResults } from "./ConversationResults";
import { UnifiedInboxResults } from "./UnifiedInboxResults";
import { useNormalOrganization } from "./NormalOrganization";
import { useMailboxCreation } from "./useMailboxCreation";

const initialQuery = "sources=all&folder=inbox";

export function AggregateInbox({ onCompose, visible, outgoingRevision = 0, onEditDraft, onOutgoingChanged }: {
  onCompose: Compose;
  visible: boolean;
  outgoingRevision?: number;
  onEditDraft?: (intent: DraftOpenIntent) => void;
  onOutgoingChanged?: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [sources, setSources] = useState("all");
  const [folder, setFolder] = useState("inbox");
  const [outgoingView, setOutgoingView] = useState<OutgoingViewKind | null>(null);
  const [railCounts, setRailCounts] = useState<InboxRailCounts>({});
  const [mailboxId, setMailboxId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [mode, setMode] = useState("messages");
  const [expanded, setExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [lastCreated, setLastCreated] = useState<Mailbox | null>(null);
  const [providers, setProviders] = useState<InboxProviderInfo[]>([]);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [accounts, setAccounts] = useState<NormalAccount[]>([]);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState("");
  const [syncError, setSyncError] = useState("");
  const [labels, setLabels] = useState<Label[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [labelRevision, setLabelRevision] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);

  const criteria = new URLSearchParams(query);
  const hasRailScope = Boolean(criteria.get("mailboxId") || criteria.get("accountId"));
  const isNavFolder = folder === "inbox" || folder === "archive" || folder === "trash";
  const isStarredNav = !hasRailScope && criteria.get("starred") === "true" && folder === "all";
  const filterCount = [...criteria].filter(([key, value]) =>
    key !== "q" && key !== "mailboxId" && key !== "accountId"
    && !(key === "sources" && (value === "all" || hasRailScope))
    && !(key === "folder" && (value === "inbox" || (!hasRailScope && (isNavFolder || isStarredNav))))
    && !(key === "starred" && isStarredNav)
  ).length;
  const showClear = filterCount > 0 || criteria.has("q") || expanded;

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const handleMailboxCreated = useCallback((mailbox: Mailbox) => {
    setLastCreated(mailbox);
    setCatalogRevision(value => value + 1);
    refresh();
  }, [refresh]);
  const creation = useMailboxCreation(handleMailboxCreated);
  const action = useOrganization(refresh);
  const normal = useNormalOrganization(), locked = action.locked || normal.locked;

  const [opened, setOpened] = useState(visible);
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && opened && !locked) {
      refresh();
      setLabelRevision(value => value + 1);
      setCatalogRevision(value => value + 1);
    }
    wasVisible.current = visible;
    if (visible) setOpened(true);
  }, [visible, opened, locked, refresh]);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    Promise.allSettled([
      api<{ items: InboxProviderInfo[] }>("/providers"),
      api<Page<Mailbox>>("/mailboxes?limit=50"),
      api<Page<NormalAccount>>("/normal-accounts"),
    ]).then(([providerRes, mailboxRes, accountRes]) => {
      if (!active) return;
      if (providerRes.status === "fulfilled") setProviders(providerRes.value.items);
      else setError(errorMessage(providerRes.reason));
      if (mailboxRes.status === "fulfilled") setMailboxes(mailboxRes.value.items);
      if (accountRes.status === "fulfilled") setAccounts(accountRes.value.items);
    });
    return () => { active = false; };
  }, [opened, catalogRevision]);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    Promise.allSettled([
      api<Page<unknown>>("/drafts?limit=25"),
      api<Page<unknown>>("/outgoing?limit=25"),
      api<Page<unknown>>("/send-jobs?limit=25"),
    ]).then(([draftsRes, sentRes, queueRes]) => {
      if (!active) return;
      setRailCounts({
        drafts: draftsRes.status === "fulfilled" ? draftsRes.value.items.length : undefined,
        sent: sentRes.status === "fulfilled" ? sentRes.value.items.length : undefined,
        queue: queueRes.status === "fulfilled" ? queueRes.value.items.length : undefined,
      });
    });
    return () => { active = false; };
  }, [opened, catalogRevision, outgoingRevision]);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    loadLabels().then(value => { if (active) setLabels(value.items); }).catch(failure => { if (active) setError(errorMessage(failure)); });
    loadFolders().then(value => {
      if (!active) return;
      setFolders(value.items);
      setQuery(old => {
        const params = new URLSearchParams(old), selected = params.get("folderId");
        if (!selected || value.items.some(item => item.id === selected)) return old;
        params.delete("folderId"); return params.toString();
      });
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [labelRevision, opened]);

  function applyQuery(next: { sources: string; folder: string; mailboxId?: string; accountId?: string; starred?: string }) {
    setSyncError("");
    setSyncStatus("");
    const params = new URLSearchParams();
    params.set("sources", next.sources);
    params.set("folder", next.folder);
    if (next.mailboxId) params.set("mailboxId", next.mailboxId);
    if (next.accountId) params.set("accountId", next.accountId);
    if (next.starred) params.set("starred", next.starred);
    const qInput = form.current?.elements.namedItem("q");
    if (qInput instanceof HTMLInputElement && qInput.value.trim()) params.set("q", qInput.value.trim());
    const isReadEl = form.current?.elements.namedItem("isRead");
    if (isReadEl instanceof HTMLSelectElement) isReadEl.value = "";
    const starredEl = form.current?.elements.namedItem("starred");
    if (starredEl instanceof HTMLSelectElement) starredEl.value = next.starred ?? "";
    setSources(next.sources);
    setFolder(next.folder);
    setMailboxId(next.mailboxId ?? "");
    setAccountId(next.accountId ?? "");
    setQuery(params.toString());
  }

  function handleSelectView(view: InboxNavView) {
    if (view === "drafts" || view === "sent" || view === "queue") {
      setOutgoingView(view);
      setMailboxId("");
      setAccountId("");
      return;
    }
    setOutgoingView(null);
    if (view === "starred") applyQuery({ sources: "all", folder: "all", starred: "true" });
    else applyQuery({ sources: "all", folder: view });
  }

  function handleSelectMailbox(box: Mailbox) {
    setOutgoingView(null);
    applyQuery({ sources: "temporary", folder: "inbox", mailboxId: box.id });
  }

  function handleSelectAccount(acc: NormalAccount) {
    setOutgoingView(null);
    applyQuery({ sources: "normal", folder: "inbox", accountId: acc.id });
  }

  async function handleSyncMailbox(box: Mailbox) {
    if (syncingId) return;
    setSyncingId(box.id);
    setSyncError("");
    setSyncStatus("");
    try {
      const result = await api<{ sync?: { inserted?: number; complete?: boolean } }>(`/mailboxes/${box.id}/sync`, "POST", {});
      const inserted = result.sync?.inserted ?? 0;
      setSyncStatus(inserted > 0 ? `${box.address}：新增 ${inserted} 封邮件` : `${box.address}：已是最新`);
      refresh();
    } catch (failure) {
      setSyncError(`${box.address}：${errorMessage(failure)}`);
    } finally {
      setSyncingId(null);
    }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const values = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    for (const [key, raw] of values.entries()) {
      const value = String(raw).trim();
      if (key === "dedup") {
        if (value === "on") params.set("dedup", "true");
        continue;
      }
      if (value) params.set(key, key === "since" || key === "until" ? String(Math.floor(new Date(value).getTime() / 1000)) : value);
    }
    if (mailboxId && params.get("sources") !== "normal") params.set("mailboxId", mailboxId);
    if (accountId && params.get("sources") !== "temporary" && !params.has("mailboxId") && !params.has("providerId")) {
      params.set("accountId", accountId);
    }
    setQuery(params.toString());
  }

  function toggle(key: "isRead" | "starred", value: string) {
    const control = form.current?.elements.namedItem(key);
    if (locked || !(control instanceof HTMLSelectElement)) return;
    control.value = criteria.get(key) === value ? "" : value;
    form.current?.requestSubmit();
  }

  function clearFilters() {
    form.current?.reset();
    setFolder("inbox");
    setSources("all");
    setMailboxId("");
    setAccountId("");
    setSyncError("");
    setSyncStatus("");
    setQuery(initialQuery);
  }

  const activeNavView: InboxNavView | null = outgoingView
    ? outgoingView
    : mailboxId || accountId
    ? null
    : criteria.get("starred") === "true" && folder === "all"
      ? "starred"
      : folder === "archive" || folder === "trash" || folder === "inbox"
        ? folder
        : null;
  const activeMailbox = mailboxId ? mailboxes.find(item => item.id === mailboxId) ?? null : null;
  const activeAccount = accountId ? accounts.find(item => item.id === accountId) ?? null : null;

  const mailboxStrip = <InboxMailboxStrip
    mailbox={activeMailbox}
    account={activeAccount}
    providers={providers}
    syncing={Boolean(activeMailbox && syncingId === activeMailbox.id)}
    syncStatus={syncStatus}
    syncError={syncError}
    onSync={box => void handleSyncMailbox(box)}
    onCompose={onCompose}
  />;

  if (!opened) return null;
  return <Panel className="card unified-inbox" aria-label="聚合邮件">
    <div className="inbox-workbench">
      <InboxMailboxRail
        open={drawerOpen}
        activeView={activeNavView}
        activeMailboxId={mailboxId}
        activeAccountId={accountId}
        mailboxes={mailboxes}
        accounts={accounts}
        providers={providers}
        counts={railCounts}
        syncingId={syncingId}
        locked={locked}
        hasUnresolvedCreation={Boolean(creation.unresolved)}
        onSelectView={handleSelectView}
        onSelectMailbox={handleSelectMailbox}
        onSelectAccount={handleSelectAccount}
        onSyncMailbox={box => void handleSyncMailbox(box)}
        onOpenCreate={() => setCreateOpen(true)}
        onCloseDrawer={() => setDrawerOpen(false)}
      />

      <div className="inbox-main">
        <form ref={form} onSubmit={search} className="inbox-controls">
          <fieldset disabled={locked}>
            <div className="inbox-search">
              <IconButton
                type="button"
                variant="quiet"
                compact
                label="展开邮箱列表"
                className="inbox-drawer-toggle"
                onClick={() => setDrawerOpen(true)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
              </IconButton>
              <h1 aria-label="聚合收件箱工作区" className="inbox-main-heading">收件箱</h1>
              <div className="inbox-query">
                <div className="inbox-search-box">
                  <Input name="q" aria-label="搜索缓存邮件" maxLength={256} type="search" placeholder="搜索主题、发件人或验证码…" />
                  <IconButton type="submit" label="搜索邮件" variant="quiet" className="inbox-search-submit"><Icon name="search" /></IconButton>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                compact
                className="inbox-create-btn inbox-create-mobile"
                aria-label="创建邮箱"
                onClick={() => setCreateOpen(true)}
              >
                <Icon name="plus" />创建邮箱
                {creation.unresolved && <span className="inbox-unread-dot" aria-hidden="true" />}
              </Button>
              <div className="inbox-quick">
                <Button type="button" variant="quiet" compact aria-pressed={criteria.get("isRead") === "false"} onClick={() => toggle("isRead", "false")}>
                  <span className="inbox-unread-dot" aria-hidden="true" />未读
                </Button>
                <Button type="button" variant="quiet" compact className="inbox-icon-btn" aria-label="星标" title="仅看星标"
                  aria-pressed={criteria.get("starred") === "true"} onClick={() => toggle("starred", "true")}>
                  <Icon name="star" />
                </Button>
                {showClear && (
                  <Button type="button" variant="quiet" compact className="inbox-clear-btn" onClick={clearFilters}>清除筛选</Button>
                )}
                <span className="inbox-header-divider" aria-hidden="true" />
                <div className="inbox-modes">
                  <Button type="button" className="inbox-icon-btn" aria-pressed={mode === "messages"} onClick={() => setMode("messages")} variant="quiet" aria-label="逐封视图" title="逐封视图">
                    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
                  </Button>
                  <Button type="button" className="inbox-icon-btn" aria-pressed={mode === "conversations"} onClick={() => setMode("conversations")} variant="quiet" aria-label="会话视图" title="会话视图">
                    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h13v9H9l-5 4V5zM20 9v9l-3-2h-5" /></svg>
                  </Button>
                </div>
                <Button type="button" className="inbox-icon-btn inbox-filter-trigger" aria-expanded={expanded} aria-controls="advanced-filters inbox-managers"
                  aria-label={expanded ? "收起筛选" : "更多筛选"} title={expanded ? "收起筛选" : "筛选"} aria-pressed={expanded || filterCount > 0} variant="quiet" onClick={() => setExpanded(!expanded)}>
                  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
                  {filterCount > 0 && <span className="inbox-filter-badge">{filterCount}</span>}
                </Button>
              </div>
            </div>

            <div id="advanced-filters" hidden={!expanded}>
              <div className="inbox-filter-grid">
                <Field label="邮件来源"><Select name="sources" value={sources} onChange={event => { setSources(event.target.value); setMailboxId(""); setAccountId(""); }}>
                  <option value="all">全部来源</option><option value="temporary">临时邮箱</option><option value="normal">普通邮箱</option></Select></Field>
                <Field label="文件夹"><Select name="folder" value={folder} onChange={event => setFolder(event.target.value)}><option value="inbox">收件箱</option><option value="archive">归档</option><option value="all">全部邮件</option><option value="trash">平台回收站</option></Select></Field>
                <Field label="供应商筛选"><Select name="providerId" disabled={sources === "normal"}><option value="">全部供应商</option>{providers.map(provider => <option key={provider.id}>{provider.id}</option>)}</Select></Field>
                <Field label="发件人筛选"><Input name="sender" maxLength={320} placeholder="user@domain" /></Field>
                <Field label="收件地址筛选"><Input name="recipient" maxLength={320} placeholder="mailbox@domain" /></Field>
                <Field label="阅读状态"><Select name="isRead"><option value="">全部</option><option value="false">未读</option><option value="true">已读</option></Select></Field>
                <Field label="星标筛选"><Select name="starred"><option value="">全部</option><option value="true">有星标</option><option value="false">无星标</option></Select></Field>
                <Field label="标签筛选"><Select name="labelId"><option value="">全部标签</option>{labels.map(label => <option key={label.id} value={label.id}>{label.name}</option>)}</Select></Field>
                <Field label="自定义文件夹筛选"><Select name="folderId"><option value="">不指定文件夹</option>{folderOptions(folders).map(({ folder: item, path }) => <option key={item.id} value={item.id}>{path}</option>)}</Select></Field>
                <Field label="收件时间从"><Input name="since" type="datetime-local" /></Field>
                <Field label="收件时间至"><Input name="until" type="datetime-local" /></Field>
              </div>
              <div className="inbox-filter-footer">
                <Checkbox name="dedup" label="跨目录去重（折叠 All Mail 副本）" />
                <Button type="submit" variant="secondary" compact>应用筛选</Button>
              </div>
            </div>
          </fieldset>
        </form>

        <div className="inbox-tools" id="inbox-managers" hidden={!expanded}>
          <LabelManager labels={labels} disabled={locked} onChanged={() => { setLabelRevision(value => value + 1); refresh(); }} />
          <FolderManager folders={folders} disabled={locked} onChanged={() => { setLabelRevision(value => value + 1); refresh(); }} />
        </div>

        {error && <Notice role="alert" tone="danger">{error}</Notice>}

        {outgoingView ? (
          <InboxOutgoingViews
            kind={outgoingView}
            accounts={accounts}
            revision={outgoingRevision + revision}
            onEditDraft={intent => onEditDraft?.(intent)}
            onChanged={() => {
              setCatalogRevision(value => value + 1);
              onOutgoingChanged?.();
            }}
          />
        ) : mode === "messages" ? (
          <UnifiedInboxResults
            key={query}
            query={query}
            headerExtra={mailboxStrip}
            hasMailboxContext={Boolean(activeMailbox || activeAccount)}
            onCompose={onCompose}
            labels={labels}
            folders={folders}
            action={action}
            defaultView={query === initialQuery}
            revision={revision + normal.revision}
            refresh={refresh}
          />
        ) : (
          <ConversationResults
            key={query}
            query={query}
            onCompose={onCompose}
            revision={revision + normal.revision}
            refresh={refresh}
          />
        )}
      </div>
    </div>

    {createOpen && <CreateMailboxDialog
      creation={creation}
      lastCreated={lastCreated}
      onCompose={onCompose}
      onClose={() => { setCreateOpen(false); setLastCreated(null); }}
    />}
  </Panel>;
}
