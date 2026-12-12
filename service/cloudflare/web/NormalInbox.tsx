import { Button, Disclosure, Field, Notice, Select } from '@neuro/ui';
import { useEffect, useState } from "react";
import { dateText, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { normalInboxPath } from "./normal-inbox";
import { useNormalInbox } from "./useNormalInbox";
import { NormalMessageContent } from "./NormalMessageContent";
import { ExtractionPanel } from "./ExtractionPanel";
import { useNormalOrganization } from "./NormalOrganization";
import { folderOptions, loadFolders, type Folder } from "./folders-api";
import { loadLabels, type Label } from "./labels-api";
import { NormalInboxMessages } from "./NormalInboxMessages";
import { useNormalRemoteFlags } from "./NormalRemoteFlags";
import { ConnectProgress } from "./ConnectMailbox";

const seriesStatus = {
  running: "同步中，最多 5 批", stopping: "本批结束后停止", stopped: "已停止，可手动继续同步",
  limit: "本轮已达上限，可继续同步", complete: "已检查完本次收件箱", reset: "邮箱已重置，仅统计重置后的邮件，请检查后再同步",
  interrupted: "已中断，请查看提示", check: "本批结果未确认，请核对本次同步",
};

export function NormalInbox({ account, visible, disabled, onBusy, onAggregate, onCompose }: {
  onCompose?: () => void;
  account: NormalAccount; visible: boolean; disabled: boolean; onBusy: (busy: boolean) => void;
  onAggregate?: () => void;
}) {
  const action = useNormalOrganization(), remoteFlags = useNormalRemoteFlags(), [location, setLocation] = useState("inbox"), [folders, setFolders] = useState<Folder[]>([]);
  const [folderError, setFolderError] = useState(""), [labels, setLabels] = useState<Label[]>([]);
  const folderId = location.startsWith("custom:") ? location.slice(7) : "", folder = folderId ? "inbox" : location;
  const [extracting, setExtracting] = useState(false);
  const ready = !disabled && !action.locked && !extracting && account.enabled && account.credentialConfigured;
  const state = useNormalInbox(account, visible, folder, action.revision, folderId, remoteFlags.revision, "", ready && location === "inbox");
  const { progress } = state, result = state.result?.result;
  const skipped = progress ? progress.batches.flatMap(batch => batch.skipped) : result?.skipped;
  const running = progress?.phase === "running" || progress?.phase === "stopping";
  const processing = !state.uncertain && !state.pending && state.history.some(row => row.accountId === account.id
    && row.accountRevision === account.revision && !row.serverFolderId && row.state === "pending");
  useEffect(() => {
    let active = true;
    if (visible) { setFolderError(""); Promise.all([loadFolders(), loadLabels()]).then(([nextFolders, nextLabels]) => {
      if (active) { setFolders(nextFolders.items); setLabels(nextLabels.items); } })
      .catch(failure => { if (active) setFolderError(errorMessage(failure)); }); }
    return () => { active = false; };
  }, [visible, action.revision]);
  useEffect(() => { onBusy(state.pending || state.uncertain || extracting); return () => onBusy(false); }, [state.pending, state.uncertain, extracting, onBusy]);
  const first = onAggregate && location === "inbox" && !processing && !state.reading && !state.readError && state.page?.items.length === 0
    && !state.page.epochId && !state.history.some(row => row.state === "committed") && !result;
  return <section aria-label="普通邮箱收件" className="connected-inbox">
    {first && <div className="connect-start">
      <ConnectProgress step={account.credentialConfigured ? 2 : 1} />
      <h3>{!account.credentialConfigured ? "请先完成邮箱授权" : !account.enabled ? "请先在管理邮箱中允许连接" : "同步第一批邮件"}</h3>
      <p>优先同步最近的 3 封来信。已同步的邮件会出现在首页收件箱，想看更早的邮件可继续同步。</p>
    </div>}
    {!first && <h3>收件</h3>}
    {folderError && <Notice role="alert" tone="danger">{folderError}</Notice>}
    <div className="row"><Button variant="primary" aria-label={state.uncertain ? "重试原同步" : "同步普通邮箱"}
      disabled={!ready || state.pending || processing}
      onClick={() => void state.synchronize()} wrap>{state.pending ? "同步中…" : state.uncertain ? "重试原同步" : result && !result.complete ? "继续同步" : "同步收件箱"}</Button>
      {running ? <Button variant="quiet" disabled={progress.phase === "stopping"} onClick={state.stop} wrap>本批后停止</Button>
        : !state.uncertain && location === "inbox" && <Button variant="quiet" wrap
          disabled={!ready || state.pending || processing || state.reading || !state.page || !!state.readError}
          onClick={() => void state.synchronize(false, true)}>连续同步（最多 15 封）</Button>}
      {onAggregate && <Button variant="quiet" aria-label="打开聚合收件箱" onClick={onAggregate}>打开收件箱</Button>}
      {onCompose && account.enabled && account.credentialConfigured &&
        <Button variant="quiet" disabled={state.pending || state.uncertain || extracting} onClick={onCompose}>用此邮箱写信</Button>}
      {!first && <Button disabled={state.pending || extracting} onClick={() => void state.refresh()} variant="quiet" wrap>刷新缓存邮件</Button>}
      {state.uncertain && <Button disabled={state.pending} onClick={() => void state.synchronize(true)} wrap>核对本次同步</Button>}</div>
    {!first && <Field label="普通平台文件夹"><Select value={location} disabled={action.locked || state.pending || extracting} onChange={event => setLocation(event.target.value)}>
      <option value="inbox">收件箱</option><option value="archive">归档</option><option value="all">全部邮件</option><option value="trash">平台回收站</option>
      {folderOptions(folders).map(({ folder, path }) => <option key={folder.id} value={`custom:${folder.id}`}>{path}</option>)}</Select></Field>}
    {state.error && <Notice role="alert" tone="danger">{state.error}</Notice>}
    {state.readError && <Notice role="alert" tone="danger">{state.readError}</Notice>}
    {onAggregate && state.result?.errorCode === "imap_auth_failed" &&
      <p>请在「管理邮箱」中检查连接或重新授权后再同步。</p>}
    {processing && <Notice role="status" tone="info">有同步仍在处理，请稍后刷新缓存邮件核对。</Notice>}
    {progress ? <Notice role="status" tone="info">已同步 {progress.batches.length} 批 · 保存 {progress.batches.reduce((n, batch) => n + batch.stored, 0)} 封 · 跳过 {skipped?.length} 封 · {seriesStatus[progress.phase]}</Notice>
      : state.result?.state === "pending" ? <Notice role="status" tone="info">同步处理中，请核对原请求</Notice>
      : result && <Notice role="status" tone="info">本批保存 {result.stored} 封 · 跳过 {result.skipped.length} 封 · {result.complete ? "已检查完本次收件箱" : "继续同步可加载更早的邮件，新来信优先"}</Notice>}
    {skipped?.length ? <ul>{skipped.map(row => <li key={row.uid}>UID {row.uid}：{row.reason === "message_too_large" ? "超过单封大小限制" : "读取时邮件已不存在"}</li>)}</ul> : null}
    {!first && (state.reading || state.page) && <Notice role="status" tone="info">{state.reading ? "读取缓存…" : `已加载 ${state.page?.items.length} 封`}</Notice>}
    <div hidden={!!first}>
    {state.page && <NormalInboxMessages key={`${location}:${state.listRevision}`} account={account} items={state.page.items} pageIds={state.pageIds}
      labels={labels} folders={folders} disabled={disabled || state.pending || state.uncertain || extracting || state.reading} onOpen={id => void state.open(id)} />}
    {state.page?.nextCursor && <Button disabled={state.reading || state.pending || state.uncertain || extracting || action.locked} onClick={() => void state.more()} variant="quiet" wrap>加载更多普通邮件</Button>}
    {state.message && <NormalMessageContent key={state.message.id} message={state.message} disabled={disabled || state.pending || state.uncertain || extracting} />}
    <ExtractionPanel mailboxId={account.id} address={account.emailAddress} visible={visible && !first} usable={true} busy={disabled || state.pending}
      onBusy={setExtracting} onMatch={() => void state.refresh()} cacheOnly sourcePath={`${normalInboxPath(account.id)}/extractions`} /></div>
    {state.history.length > 0 && <section aria-label="普通同步记录"><Disclosure title="最近同步"><ul>{state.history.map(row => <li key={row.id}>
      {dateText(row.createdAt)} · 版本 {row.accountRevision} · {row.state === "committed" ? `已提交 ${row.result!.stored} 封，跳过 ${row.result!.skipped.length} 封`
        : row.state === "pending" ? "处理中" : "未提交"}</li>)}</ul></Disclosure></section>}
  </section>;
}
