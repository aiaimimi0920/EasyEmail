import { Button, Icon, Notice } from '@neuro/ui';
import { useCallback, useEffect, useState } from "react";
import { api, dateText, errorMessage, type Compose, type Mailbox, type Page } from "./api";
import { MailReader } from "./MailReader";
import { MailboxSettings } from "./MailboxSettings";
import { mailboxExpired, useMailboxExpiry } from "./mailbox-expiry";
import { MailboxAllocation } from "./MailboxAllocation";
import { MailboxAccessRecovery } from './MailboxAccessRecovery';
import { MailArtwork } from './MailArtwork';
import { SenderMark } from './MessageHeader';
import { ConnectMailbox, type MailConnection } from "./ConnectMailbox";

export function Mailboxes({ onCompose, visible, connection }: { onCompose: Compose; visible: boolean; connection: MailConnection }) {
  const [page, setPage] = useState<Page<Mailbox>>({ items: [], nextCursor: null });
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<Mailbox | null>(null);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  useMailboxExpiry(page.items);
  const [adding, setAdding] = useState(false);
  const [platform, setPlatform] = useState(false);
  useEffect(() => { if (!visible && !platform && connection.endpoints?.length) setAdding(false); }, [visible, platform, connection.endpoints]);
  const [settings, setSettings] = useState(false);
  const showSettings = useCallback(() => setSettings(true), []);
  const created = useCallback((mailbox: Mailbox) => {
    setSelected(mailbox); setAdding(false); setSettings(false); setRefresh((value) => value + 1);
  }, []);
  const refreshed = useCallback(() => setRefresh((value) => value + 1), []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true); setListError("");
    api<Page<Mailbox>>("/mailboxes")
      .then((mail) => { if (active) {
        setPage(mail);
        const only = mail.items.length === 1 && !mail.nextCursor ? mail.items[0] : null;
        const initial = only && only.status === "active" && !only.disabled && only.releasedAt === null && !mailboxExpired(only) ? only : null;
        setSelected(old => old ? mail.items.find(item => item.id === old.id) ?? old : initial);
      } })
      .catch((failure) => { if (active) setListError(errorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, refresh]);

  async function openMailbox(id: string) {
    setPending(true); setError("");
    try {
      setSelected((await api<{ mailbox: Mailbox }>(`/mailboxes/${id}`)).mailbox);
      if (id !== selected?.id) setSettings(false);
      setAdding(false);
    }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  async function loadMore() {
    setPending(true);
    try {
      const next = await api<Page<Mailbox>>(`/mailboxes?cursor=${page.nextCursor}`);
      setPage({ items: [...page.items, ...next.items], nextCursor: next.nextCursor });
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  const hasMailbox = !!selected || page.items.length > 0 || connection.accounts.length > 0;
  const boxes = selected ? [selected, ...page.items.filter(item => item.id !== selected.id)] : page.items;
  const canConnect = !!connection.endpoints?.length;
  const empty = !hasMailbox && !loading && !listError && connection.directoryReady && !connection.hasMore;
  const showTools = adding || empty;
  const showAllocation = showTools && (platform || connection.endpoints?.length === 0);
  const canChoosePlatform = canConnect || (!!connection.readError && !connection.endpoints);
  return <div className="mailbox-workspace" data-selected={!!selected} data-empty={!hasMailbox}>
    <section className="mailbox-directory" aria-label="邮箱导航">
      <div className="directory-heading">
        <h1 aria-label="邮箱管理工作区">我的邮箱</h1>
        <div className="directory-actions">
          {selected && <>
            <Button disabled={loading || pending || mailboxExpired(selected) || selected.disabled || selected.releasedAt !== null || selected.status !== "active"} onClick={() => onCompose(selected.id)} variant="quiet" wrap>用此邮箱写信</Button>
            <Button aria-expanded={settings} aria-controls="mailbox-settings" onClick={() => setSettings(value => !value)} variant="quiet">邮箱设置</Button>
          </>}
          {hasMailbox && <Button aria-expanded={adding} aria-controls="mailbox-tools" onClick={() => {
            setPlatform(false); setAdding(value => !value);
          }} variant="quiet">
            <Icon name={adding ? 'minus' : 'plus'} />添加邮箱</Button>}
        </div>
      </div>
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {listError && <div><Notice role="alert" tone="danger">平台邮箱读取失败：{listError}</Notice>
        <Button variant="quiet" onClick={refreshed}>重新读取平台邮箱</Button></div>}
      {connection.error && (!showTools || !canConnect || platform) && !connection.uncertain &&
        <Notice role="alert" tone="danger">{connection.error}</Notice>}
      {connection.readError && <div>
        <Notice role="alert" tone="danger">{connection.readError}</Notice>
        <Button variant="quiet" disabled={connection.locked} onClick={connection.retry}>重新读取已接入邮箱</Button>
      </div>}
      {connection.locked && !connection.saving && !showTools && <Button onClick={connection.manage}>返回普通邮箱处理</Button>}
      {(loading || (!connection.directoryReady || !connection.endpoints) && !connection.readError) && <Notice role="status" tone="info">读取邮箱…</Notice>}
      {hasMailbox && <ul className="mailbox-list">{connection.accounts.map(row => <li key={`normal:${row.id}`}>
        <SenderMark sender={row.displayName || row.emailAddress} />
        <div>{row.displayName && <strong>{row.displayName}</strong>}
          <Button variant="quiet" wrap disabled={connection.locked} onClick={() => connection.open(row)}><bdi>{row.emailAddress}</bdi></Button>
        </div>
        <span className="box-status">{!row.credentialConfigured ? "待授权" : !row.enabled ? "已停用" : "打开收件箱"}</span>
      </li>)}{boxes.map(mailbox => {
        const status = mailbox.releasedAt !== null ? "已释放平台访问" : mailboxExpired(mailbox) ? "平台访问已到期"
          : mailbox.disabled ? "已停用" : mailbox.paused ? "已暂停平台同步" : mailbox.status === "active" ? "可用" : mailbox.status;
        return <li key={mailbox.id} data-current={mailbox.id === selected?.id}>
          <SenderMark sender={mailbox.displayName || mailbox.address} />
          <div>{mailbox.displayName && <strong>{mailbox.displayName}</strong>}
            <Button aria-current={mailbox.id === selected?.id ? "true" : undefined} aria-label={mailbox.address} title={mailbox.address}
              disabled={pending || loading} onClick={() => openMailbox(mailbox.id)} variant="quiet" wrap>
              <bdi>{mailbox.address.split('@').map((part, i) => i ? <span key={i}><wbr />@{part}</span> : part)}</bdi>
            </Button>
            {mailbox.expiresAt !== null && <small>平台期限：{dateText(mailbox.expiresAt)}</small>}</div>
          <span className="box-status" data-ready={status === '可用'}>{mailbox.favorite && <Icon name="star" aria-label="已收藏" />}{status}</span>
        </li>;
      })}{page.nextCursor && <li><Button disabled={pending || loading} onClick={loadMore} wrap>加载更多邮箱</Button></li>}</ul>}
      {connection.hasMore && <Button disabled={connection.locked} onClick={connection.more} variant="quiet">加载更多个人邮箱</Button>}
      {selected && <fieldset id="mailbox-settings" hidden={!settings} disabled={loading || pending}><MailboxSettings key={`settings-${selected.id}`} mailbox={selected} onAttention={showSettings} onSaved={(box) => {
        setPage((old) => ({ ...old, items: old.items.map((item) => item.id === box.id ? box : item) }));
        setSelected((old) => old?.id === box.id ? box : old);
      }} /></fieldset>}
    </section>
    <div id="mailbox-tools" className="mailbox-tools">
      {visible && (showTools || connection.uncertain) && canConnect && (!platform || connection.uncertain) &&
        <ConnectMailbox connection={connection} home />}
      {showTools && canChoosePlatform && !connection.uncertain && <div className="connect-switch">
        <Button variant="quiet" disabled={connection.saving} onClick={() => setPlatform(!platform)}>
          {platform ? canConnect ? "接入已有邮箱" : "收起平台邮箱" : "创建或恢复平台邮箱"}
        </Button>
        {platform && <p>选择域名创建一个新地址，或恢复以前的平台邮箱。</p>}
      </div>}
      {empty && !error && connection.endpoints?.length === 0 && showAllocation && <div className="welcome-mailbox">
        <MailArtwork /><h2>添加第一个邮箱</h2>
        <p>选择域名，获取一个随机地址。也可以在分配选项中自定义前缀。</p>
      </div>}
      <MailboxAllocation visible={visible} expanded={showAllocation} onCreated={created} onRefresh={() => { setPlatform(true); setAdding(true); refreshed(); }} />
      <MailboxAccessRecovery visible={visible} expanded={showAllocation} onRecovered={async receipt => {
        const result = await api<{ mailbox: Mailbox }>(`/mailboxes/${receipt.mailboxId}`);
        if (result.mailbox.id !== receipt.mailboxId || result.mailbox.address !== receipt.address || result.mailbox.providerId !== receipt.providerId) {
          throw new Error('mailbox_recovery_response_invalid');
        }
        setSelected(result.mailbox); setPlatform(true); setAdding(true); refreshed();
      }} /></div>
    {selected && <fieldset className="mailbox-content" disabled={loading || pending}>
      <MailReader key={`reader-${selected.id}`} mailbox={selected} visible={visible} onCompose={onCompose} />
    </fieldset>}
  </div>;
}
