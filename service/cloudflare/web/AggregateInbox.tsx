import { Button, Checkbox, Field, Icon, IconButton, Input, Notice, Panel, Select } from '@neuro/ui';
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage, type Compose, type Mailbox } from "./api";
import { CreateMailboxDialog } from "./CreateMailboxDialog";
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

export function AggregateInbox({ onCompose, visible }: { onCompose: Compose; visible: boolean }) {
  const [query, setQuery] = useState(initialQuery), [sources, setSources] = useState("all"), [folder, setFolder] = useState("inbox");
  const [mode, setMode] = useState("messages");
  const [expanded, setExpanded] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [lastCreated, setLastCreated] = useState<Mailbox | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const criteria = new URLSearchParams(query);
  const filterCount = [...criteria].filter(([key, value]) => key !== 'q' && !(key === 'sources' && value === 'all')
    && !(key === 'folder' && value === 'inbox')).length;
  const [providers, setProviders] = useState<{ id: string }[]>([]);
  const [labels, setLabels] = useState<Label[]>([]), [labelRevision, setLabelRevision] = useState(0), [revision, setRevision] = useState(0);
  const [folders, setFolders] = useState<Folder[]>([]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const handleMailboxCreated = useCallback((mailbox: Mailbox) => {
    setLastCreated(mailbox);
    refresh();
  }, [refresh]);
  const creation = useMailboxCreation(handleMailboxCreated);
  const action = useOrganization(refresh);
  const normal = useNormalOrganization(), locked = action.locked || normal.locked;
  const [opened, setOpened] = useState(visible);
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current && opened && !locked) { refresh(); setLabelRevision(value => value + 1); }
    wasVisible.current = visible;
    if (visible) setOpened(true);
  }, [visible, opened, locked]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!opened) return;
    let active = true;
    api<{ items: { id: string }[] }>("/providers").then((value) => { if (active) setProviders(value.items); })
      .catch((failure) => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [opened]);
  useEffect(() => {
    if (!opened) return;
    let active = true;
    loadLabels().then(value => { if (active) setLabels(value.items); }).catch(failure => { if (active) setError(errorMessage(failure)); });
    loadFolders().then(value => {
      if (!active) return;
      setFolders(value.items);
      setQuery(old => {
        const params = new URLSearchParams(old), selected = params.get("folderId");
        if (!selected || value.items.some(folder => folder.id === selected)) return old;
        params.delete("folderId"); return params.toString();
      });
    }).catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [labelRevision, opened]);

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
    setQuery(params.toString());
  }

  function toggle(key: "isRead" | "starred", value: string) {
    const control = form.current?.elements.namedItem(key);
    if (locked || !(control instanceof HTMLSelectElement)) return;
    control.value = criteria.get(key) === value ? "" : value;
    form.current?.requestSubmit();
  }

  if (!opened) return null;
  return <Panel className="card unified-inbox" aria-label="聚合邮件">
    <form ref={form} onSubmit={search} className="inbox-controls">
      <fieldset disabled={locked}>
      <div className="inbox-search">
        <h1 aria-label="聚合收件箱工作区">收件箱</h1>
        <div className="inbox-query">
          <div className="inbox-search-box">
            <Input name="q" aria-label="搜索缓存邮件" maxLength={256} type="search" placeholder="搜索邮件" />
            <IconButton type="submit" label="搜索邮件" variant="quiet" className="inbox-search-submit"><Icon name="search" /></IconButton>
          </div>
        </div>
        <div className="inbox-quick">
          <Button type="button" variant="quiet" compact aria-pressed={criteria.get('isRead') === 'false'} onClick={() => toggle("isRead", "false")}>
            <span className="inbox-unread-dot" aria-hidden="true" />未读
          </Button>
          <Button type="button" variant="quiet" compact className="inbox-icon-btn" aria-label="星标" title="仅看星标"
            aria-pressed={criteria.get('starred') === 'true'} onClick={() => toggle("starred", "true")}>
            <Icon name="star" />
          </Button>
          {(query !== initialQuery || expanded) && <Button type="button" variant="quiet" compact className="inbox-clear-btn" onClick={() => {
            form.current?.reset(); setFolder("inbox"); setSources("all"); setQuery(initialQuery);
          }}>清除筛选</Button>}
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
            aria-label={expanded ? '收起筛选' : '更多筛选'} title={expanded ? '收起筛选' : '筛选'} aria-pressed={expanded || filterCount > 0} variant="quiet" onClick={() => setExpanded(!expanded)}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            {filterCount > 0 && <span className="inbox-filter-badge">{filterCount}</span>}
          </Button>
          <span className="inbox-header-divider" aria-hidden="true" />
          <Button
            type="button"
            variant="secondary"
            compact
            className="inbox-create-btn"
            aria-label="创建邮箱"
            onClick={() => setCreateOpen(true)}
          >
            <Icon name="plus" />创建邮箱
            {creation.unresolved && <span className="inbox-unread-dot" aria-hidden="true" />}
          </Button>
        </div>
      </div>
      <div id="advanced-filters" hidden={!expanded}>
        <div className="inbox-filter-grid">
          <Field label="邮件来源"><Select name="sources" value={sources} onChange={event => setSources(event.target.value)}>
            <option value="all">全部来源</option><option value="temporary">临时邮箱</option><option value="normal">普通邮箱</option></Select></Field>
          <Field label="文件夹"><Select name="folder" value={folder} onChange={event => setFolder(event.target.value)}><option value="inbox">收件箱</option><option value="archive">归档</option><option value="all">全部邮件</option><option value="trash">平台回收站</option></Select></Field>
          <Field label="供应商筛选"><Select name="providerId" disabled={sources === "normal"}><option value="">全部供应商</option>{providers.map((provider) => <option key={provider.id}>{provider.id}</option>)}</Select></Field>
          <Field label="发件人筛选"><Input name="sender" maxLength={320} placeholder="user@domain" /></Field>
          <Field label="收件地址筛选"><Input name="recipient" maxLength={320} placeholder="mailbox@domain" /></Field>
          <Field label="阅读状态"><Select name="isRead"><option value="">全部</option><option value="false">未读</option><option value="true">已读</option></Select></Field>
          <Field label="星标筛选"><Select name="starred"><option value="">全部</option><option value="true">有星标</option><option value="false">无星标</option></Select></Field>
          <Field label="标签筛选"><Select name="labelId"><option value="">全部标签</option>{labels.map(label => <option key={label.id} value={label.id}>{label.name}</option>)}</Select></Field>
          <Field label="自定义文件夹筛选"><Select name="folderId"><option value="">不指定文件夹</option>{folderOptions(folders).map(({ folder, path }) => <option key={folder.id} value={folder.id}>{path}</option>)}</Select></Field>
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
    {mode === "messages" ? <UnifiedInboxResults key={query} query={query} onCompose={onCompose} labels={labels} folders={folders} action={action}
      defaultView={query === initialQuery} revision={revision + normal.revision} refresh={refresh} />
      : <ConversationResults key={query} query={query} onCompose={onCompose} revision={revision + normal.revision} refresh={refresh} />}
    {createOpen && <CreateMailboxDialog
      creation={creation}
      lastCreated={lastCreated}
      onCompose={onCompose}
      onClose={() => { setCreateOpen(false); setLastCreated(null); }}
    />}
  </Panel>;
}
