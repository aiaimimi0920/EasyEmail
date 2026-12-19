import { Button, Field, Select } from '@neuro/ui';
import { useState, type ReactNode } from "react";
import type { Label } from "./labels-api";
import type { OrganizationController } from "./useOrganization";
import { OrganizationStatus } from "./OrganizationStatus";
import { folderOptions, type Folder } from "./folders-api";

function BatchIcon({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

const batchActions = [
  { key: "read", label: "批量标为已读", title: "标为已读", patch: { isRead: true }, d: "M3 8l9 6 9-6M5 19h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2z" },
  { key: "unread", label: "批量标为未读", title: "标为未读", patch: { isRead: false }, d: "M3 8l9 6 9-6M21 12v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9M19 5a2 2 0 1 0 .01 0" },
  { key: "star", label: "批量加星标", title: "加星标", patch: { starred: true }, d: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" },
  { key: "unstar", label: "批量取消星标", title: "取消星标", patch: { starred: false }, d: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9zM4 4l16 16" },
  { key: "archive", label: "批量归档", title: "归档", patch: { archived: true }, d: "M3 6h18v4H3zM5 10v10h14V10M10 14h4" },
  { key: "inbox", label: "批量移回收件箱", title: "移回收件箱", patch: { archived: false }, d: "M3 13l4-8h10l4 8v6H3zM3 13h5l2 3h4l2-3h5" },
  { key: "trash", label: "批量移到平台回收站", title: "移到回收站", patch: { trashed: true }, danger: true, d: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" },
  { key: "restore", label: "批量恢复平台邮件", title: "恢复邮件", patch: { trashed: false }, d: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" },
] as const;

export function BatchOrganization({ ids, labels, folders, action, disabled, selectPage, clear, compact, empty, source, meta }: {
  compact?: boolean; empty?: boolean; source?: string; meta?: ReactNode;
  ids: string[]; labels: Label[]; folders: Folder[]; action: OrganizationController; disabled: boolean; selectPage: () => void; clear: () => void;
}) {
  const [labelId, setLabelId] = useState("");
  const [folderId, setFolderId] = useState("");
  const blocked = disabled || action.locked;
  const active = ids.length > 0;
  return <section aria-label="批量整理" className={compact ? "inbox-batch" : undefined} data-active={active ? "true" : "false"} data-empty={compact && empty && !active ? "true" : "false"}>
    <div className="row">
      <Button disabled={blocked} onClick={selectPage} variant="quiet" compact={compact} className={compact ? "inbox-icon-btn inbox-select-page" : undefined}
        title="选择当前页邮件" aria-label="选择当前页邮件" wrap>
        {compact ? <BatchIcon d="M4 5h12v12H4zM8 11l2 2 4-4M19 8v11H8" /> : "选择当前页邮件"}
      </Button>
      <span role="status" className={compact && !active ? "n-sr-only" : "inbox-batch-count"}>
        {compact ? <>已选<span className="n-sr-only">择</span> {ids.length} 封<span className="n-sr-only">（最多 50 封）</span></> : `已选择 ${ids.length} 封（最多 50 封）`}
      </span>
      {source && !active && <small className="inbox-source" title={source}><bdi>{source}</bdi></small>}
      {active && <Button disabled={blocked} onClick={clear} variant="quiet" compact={compact}
        className={compact ? "inbox-icon-btn" : undefined} aria-label="清空选择" title="清空选择" wrap>
        {compact ? <BatchIcon d="M6 6l12 12M18 6 6 18" /> : "清空选择"}
      </Button>}
      {compact && active && <fieldset className="inbox-batch-inline" disabled={blocked}>
        <div className="inbox-batch-icons">
          {batchActions.map(item => (
            <Button key={item.key} type="button" variant="quiet" compact
              className={`inbox-icon-btn${"danger" in item && item.danger ? " inbox-icon-danger" : ""}`}
              aria-label={item.label} title={item.title}
              onClick={() => action.submit(ids, item.patch)}>
              <BatchIcon d={item.d} />
            </Button>
          ))}
        </div>
        <div className="inbox-batch-pickers">
          <Select aria-label="批量标签" value={labelId} onChange={event => setLabelId(event.target.value)}>
            <option value="">标签…</option>{labels.map(label => <option key={label.id} value={label.id}>{label.name}</option>)}
          </Select>
          <Button type="button" variant="quiet" compact className="inbox-icon-btn" aria-label="批量添加标签" title="添加标签"
            disabled={!labels.some(label => label.id === labelId)} onClick={() => action.submit(ids, { addLabelIds: [labelId] })}>
            <BatchIcon d="M12 5v14M5 12h14" />
          </Button>
          <Button type="button" variant="quiet" compact className="inbox-icon-btn" aria-label="批量移除标签" title="移除标签"
            disabled={!labels.some(label => label.id === labelId)} onClick={() => action.submit(ids, { removeLabelIds: [labelId] })}>
            <BatchIcon d="M5 12h14" />
          </Button>
          <Select aria-label="批量目标文件夹" value={folderId} onChange={event => setFolderId(event.target.value)}>
            <option value="">默认收件箱</option>{folderOptions(folders).map(({ folder, path }) => <option key={folder.id} value={folder.id}>{path}</option>)}
          </Select>
          <Button type="button" variant="quiet" compact className="inbox-icon-btn" aria-label="批量移动位置" title="移动到所选文件夹"
            disabled={folderId !== "" && !folders.some(folder => folder.id === folderId)} onClick={() => action.submit(ids, { folderId: folderId || null })}>
            <BatchIcon d="M5 12h14M13 6l6 6-6 6" />
          </Button>
        </div>
      </fieldset>}
      {meta}
    </div>
    {!compact && <fieldset hidden={!active} disabled={blocked || !active}>
      <div className="row">
        {batchActions.map(item => (
          <Button key={item.key} onClick={() => action.submit(ids, item.patch)} wrap>{item.label}</Button>
        ))}
      </div>
      <div className="row"><Field label="批量标签"><Select value={labelId} onChange={event => setLabelId(event.target.value)}>
        <option value="">请选择标签</option>{labels.map(label => <option key={label.id} value={label.id}>{label.name}</option>)}</Select></Field>
        <Button disabled={!labels.some(label => label.id === labelId)} onClick={() => action.submit(ids, { addLabelIds: [labelId] })} wrap>批量添加标签</Button>
        <Button disabled={!labels.some(label => label.id === labelId)} onClick={() => action.submit(ids, { removeLabelIds: [labelId] })} wrap>批量移除标签</Button></div>
      <div className="row"><Field label="批量目标文件夹"><Select value={folderId} onChange={event => setFolderId(event.target.value)}>
        <option value="">默认收件箱</option>{folderOptions(folders).map(({ folder, path }) => <option key={folder.id} value={folder.id}>{path}</option>)}</Select></Field>
        <Button disabled={folderId !== "" && !folders.some(folder => folder.id === folderId)} onClick={() => action.submit(ids, { folderId: folderId || null })} wrap>批量移动位置</Button></div>
    </fieldset>}
    <OrganizationStatus action={action} />
  </section>;
}
