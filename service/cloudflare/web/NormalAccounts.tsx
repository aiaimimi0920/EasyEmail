import { useConfirmation } from "./Confirmation";
import { Button, Notice, Panel } from '@neuro/ui';
import { useLayoutEffect, useRef, useState } from "react";
import { dateText, errorMessage, ApiError, type Compose, type ComposeRequest } from "./api";
import { Composer } from "./Composer";
import { ComposeIdentity, useComposeIdentity } from "./ComposeIdentity";
import { Mailboxes } from "./Mailboxes";
import { ConnectMailbox, type MailConnection } from "./ConnectMailbox";
import { NormalAccountForm } from "./NormalAccountForm";
import { useNormalAccounts } from "./useNormalAccounts";
import { NormalInbox } from "./NormalInbox";
import { useNormalOrganization } from "./NormalOrganization";
import { NormalSmtp } from "./NormalSmtp";
import { useNormalReply, type NormalReplyIntent } from "./NormalReply";
import { GoogleAuthorization } from "./GoogleAuthorization";
import { GmailPasswordChange } from "./GmailPassword";
import { NormalServerFolders } from "./NormalServerFolders";
import { NormalConnectionDiagnostics } from "./NormalConnectionDiagnostics";

export function NormalAccounts({ visible, authorizedId, homeVisible, composeVisible, composeRequest, onCompose, navigate }: {
  composeVisible: boolean; composeRequest: ComposeRequest | null;
  visible: boolean; authorizedId?: string; homeVisible: boolean; onCompose: Compose; navigate(view: string): void;
}) {
  const action = useNormalOrganization();
  const view = visible ? "normal" : homeVisible ? "home" : composeVisible ? "compose" : null, active = useRef(view);
  useLayoutEffect(() => { active.current = view; return () => { active.current = null; }; }, [view]);
  const state = useNormalAccounts(view, authorizedId), [mailLocked, setMailLocked] = useState(false), [smtpLocked, setSmtpLocked] = useState(false);
  const [manual, setManual] = useState(false), [inboxOnly, setInboxOnly] = useState(!!authorizedId);
  const { connecting } = state;
  const [oauthLocked, setOauthLocked] = useState(false), [folderLocked, setFolderLocked] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const baseLocked = state.pending || state.unconfirmed || mailLocked || smtpLocked || action.locked || folderLocked, locked = baseLocked || oauthLocked;
  const account = state.selected;
  const legacy = state.endpoints?.some(row => row.hostname === "imap.gmail.com" && row.authentication !== "google-oauth2" && row.id === account?.endpointId);
  const editable = state.endpoints?.filter(row => row.hostname !== "imap.gmail.com" || row.authentication === "google-oauth2");
  const canUpgrade = legacy && state.endpoints?.some(row => row.authentication === "google-oauth2");
  const fallback = state.endpoints?.find(row => row.hostname === "imap.gmail.com" && row.port === 993 && row.authentication !== "google-oauth2");
  const placeholder = account?.authentication === "google-oauth2" && !account.credentialConfigured && !account.enabled && account.revision === 1;
  const [dirtyForm, setDirtyForm] = useState("");
  const formKey = `${account?.id ?? state.newId}:${account?.revision ?? 0}:${state.newId}`, dirty = dirtyForm === formKey;
  const reply = useNormalReply(), smtpGuard = useRef<(() => boolean) | null>(null), consumed = useRef("");
  const [composerReply, setComposerReply] = useState<NormalReplyIntent | null>(null);
  const identity = useComposeIdentity(state, composeVisible, locked || dirty, composeRequest?.nonce);
  const platformVisible = composeVisible && identity.platform;
  useLayoutEffect(() => {
    const check = () => state.canChoose() && !locked && !dirty && (!account || smtpGuard.current?.() === true);
    reply.guard.current = check;
    return () => { if (reply.guard.current === check) reply.guard.current = null; };
  });
  useLayoutEffect(() => {
    const next = reply.request; if (!next || consumed.current === next.nonce) return;
    consumed.current = next.nonce;
    if (!reply.guard.current?.() || !state.choose(next.account)) { reply.reject(); return; }
    identity.setPlatform(false); setInboxOnly(false); setComposerReply(next);
  }, [reply.request]);
  const confirm = useConfirmation([account, locked, dirty, visible]);
  const connection: MailConnection = {
    directoryReady: !!state.page && !state.directoryError, hasMore: !!state.page?.nextCursor, more: () => void state.more(),
    endpoints: state.endpoints, accounts: state.page?.items ?? [], locked: locked || dirty,
    saving: connecting && state.pending, uncertain: connecting && state.unconfirmed, error: state.operationError,
    readError: state.directoryError || state.endpointError,
    retry: state.retryDirectory, manage: () => { setInboxOnly(false); navigate("normal"); },
    open(row) {
      if (locked || dirty || !state.choose(row)) return;
      setInboxOnly(true); navigate("normal");
    },
    manual() {
      if (locked || dirty || !state.choose(null)) return;
      setInboxOnly(false); setManual(true); navigate("normal");
    },
    async save(body) {
      if (body ? locked || dirty || !state.canChoose() : !connecting || !state.unconfirmed || state.pending) return;
      const saved = await state.write(body ? { path: `/normal-accounts/${state.newId}`, method: "PUT", key: crypto.randomUUID(), body } : undefined, true);
      if (saved && active.current === view) {
        setInboxOnly(true); navigate("normal");
      }
    },
  };
  const guided = !account && !manual && !!state.endpoints?.length;
  const reading = !!account && inboxOnly && !state.unconfirmed;
  return <>
    <div hidden={!homeVisible}><Mailboxes visible={homeVisible} onCompose={onCompose} connection={connection} /></div>
    {composeVisible && <ComposeIdentity state={state} identity={identity} locked={locked || dirty}
      canChange={() => reply.guard.current?.() === true} manage={() => navigate("mailboxes")} />}
    <div hidden={!platformVisible}><Composer visible={platformVisible} request={composeRequest} /></div>
    <Panel className="card normal-accounts" aria-label="普通邮箱" hidden={!visible && !identity.personal}>
    <div hidden={!visible}>
    {reading && <div className="section-actions"><h2><bdi>{account.emailAddress}</bdi></h2>
      <Button variant="quiet" onClick={connection.manage}>管理邮箱</Button></div>}
    {state.error && <Notice role="alert" tone="danger">{state.error}</Notice>}
    {state.notice && <Notice role="status" tone="info">{state.notice}</Notice>}
    {!reading && <h2>邮箱连接与配置</h2>}
    <div hidden={reading}>
    <div className="account-workspace">
    <div className="account-directory">
    <div className="row"><Button disabled={locked || dirty} onClick={() => {
      if (state.choose(null)) setManual(false);
    }} variant="quiet" wrap>添加普通邮箱</Button>
      <Button disabled={locked || dirty} onClick={() => void state.refresh()} variant="quiet" wrap>刷新普通邮箱</Button></div>
    <ul>{state.page?.items.map(row => <li key={row.id}><div>
      <Button aria-pressed={account?.id === row.id} disabled={locked || dirty} onClick={() => {
        if (state.choose(row)) setManual(false);
      }} variant="quiet" wrap>{row.displayName || row.emailAddress}</Button>
      <small>{row.emailAddress} · {row.enabled ? "允许连接" : "已停用"}</small>
    </div></li>)}</ul>
    {state.page?.items.length === 0 && <p>暂无普通邮箱</p>}
    {state.page?.nextCursor && <Button disabled={locked} onClick={() => void state.more()} wrap>加载更多普通邮箱</Button>}
    </div>
    <div className="account-editor">
    {dirty && <Notice role="status" tone="info">配置有未保存修改</Notice>}
    {guided ? visible && <ConnectMailbox key={formKey} connection={connection} /> : legacy
      ? <p><bdi>{account?.emailAddress}</bdi> · 使用 Google 应用专用密码收件</p>
      : !!editable?.length && <NormalAccountForm key={formKey} account={account}
      endpoints={editable} disabled={locked} onDirty={() => setDirtyForm(formKey)} onSave={body => void state.write({ path: `/normal-accounts/${account?.id ?? state.newId}`,
        method: "PUT", key: crypto.randomUUID(), body })} />}
    {state.endpoints?.length === 0 && <Notice role="status" tone="info">尚未配置 IMAP 服务器</Notice>}
    {state.unconfirmed && !guided && <Button disabled={state.pending} onClick={() => void (connecting ? connection.save() : state.write())} wrap>核对原账号操作</Button>}
    </div></div></div>
    {account && (account.authentication === "google-oauth2" || canUpgrade) && <GoogleAuthorization account={account} disabled={!smtpReady || baseLocked || dirty}
      canAct={() => state.canChoose() && !baseLocked && !dirty && smtpGuard.current?.() === true} onBusy={setOauthLocked} onAccount={state.replaceAccount} />}
    {account && fallback && (placeholder || legacy && !reading) &&
      <GmailPasswordChange key={formKey} account={account} endpointId={fallback.id} disabled={!smtpReady || locked || dirty}
        save={body => {
          if (!locked && !dirty && state.canChoose() && smtpGuard.current?.() === true) void state.write({
            path: `/normal-accounts/${account.id}`, method: "PUT", key: crypto.randomUUID(), body });
        }} />}
    {account && <NormalInbox key={`${account.id}:${account.revision}`} account={account} visible={visible}
      onAggregate={reading ? () => navigate("inbox") : undefined}
      onCompose={reading ? () => { identity.setPlatform(false); navigate("outgoing"); } : undefined}
      disabled={state.pending || state.unconfirmed || dirty || smtpLocked || oauthLocked || folderLocked} onBusy={setMailLocked} />}
    <div hidden={reading}>
    {account && <section aria-label="普通邮箱连接状态"><h3>连接状态</h3>
      <p>凭据：{account.credentialConfigured ? "已加密保存" : "未保存"} · 版本 {account.revision}</p>
      <p>最近检查：{dateText(account.testedAt)}</p>
      {account.testError && <p>{errorMessage(new ApiError(502, account.testError))}</p>}
      {account.inboxUidValidity && <p>只读 INBOX：{account.inboxMessages} 封 · UIDVALIDITY {account.inboxUidValidity}</p>}
      <Button disabled={locked || dirty || !account.enabled || !account.credentialConfigured} onClick={() => void state.testConnection()} wrap>测试 IMAP 连接</Button>
      <NormalConnectionDiagnostics account={account} disabled={locked || dirty || !account.enabled || !account.credentialConfigured} onAccount={state.replaceAccount} />
      <Button variant="danger" disabled={locked || dirty} onClick={async () => {
        if ((await confirm("移除本站的邮箱连接和凭据？不会删除远端邮件，也不是清除全部缓存。请另在服务商撤销授权或应用密码；需要清理副本可在「账号安全」提交申请。")) && state.canChoose() && !locked && !dirty) void state.write({ path: `/normal-accounts/${account.id}`,
          method: "DELETE", key: crypto.randomUUID(), body: { expectedRevision: account.revision } });
      }} wrap>移除普通邮箱</Button>
    </section>}
    {account && <NormalServerFolders key={`server-folders:${account.id}:${account.revision}`} account={account} visible={visible && !reading}
      disabled={state.pending || state.unconfirmed || dirty || mailLocked || smtpLocked || action.locked || oauthLocked} onBusy={setFolderLocked} />}
    </div></div>
    <div hidden={!identity.personal && reading}>
    {account && <NormalSmtp account={account} onReady={setSmtpReady} focused={identity.personal} manage={connection.manage}
      disabled={state.pending || state.unconfirmed || dirty || mailLocked || action.locked || oauthLocked || folderLocked} onBusy={setSmtpLocked}
      reply={composerReply} replyGuard={smtpGuard} onReplyConsumed={() => setComposerReply(null)} />}
    </div>
  </Panel></>;
}
