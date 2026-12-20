import { useConfirmation } from "./Confirmation";
import { Button, Notice, Panel } from "@neuro/ui";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { dateText, errorMessage, ApiError, type ComposeRequest } from "./api";
import { Composer } from "./Composer";
import { ComposeIdentityStatus, useComposeIdentity } from "./ComposeIdentity";
import { ComposeDockHeader, type ComposeDockMeta, type ComposeDockMode } from "./ComposeDock";
import type { DraftOpenIntent } from "./InboxOutgoingDetail";
import { ConnectMailbox, type MailConnection } from "./ConnectMailbox";
import { NormalAccountForm } from "./NormalAccountForm";
import { NormalAccountDirectory } from "./NormalAccountDirectory";
import { useNormalAccounts } from "./useNormalAccounts";
import { NormalInbox } from "./NormalInbox";
import { useNormalOrganization } from "./NormalOrganization";
import { NormalSmtp } from "./NormalSmtp";
import { useNormalReply, type NormalReplyIntent } from "./NormalReply";
import { GoogleAuthorization } from "./GoogleAuthorization";
import { GmailPasswordChange } from "./GmailPassword";
import { NormalServerFolders } from "./NormalServerFolders";
import { NormalConnectionDiagnostics } from "./NormalConnectionDiagnostics";

export function NormalAccounts({
  visible,
  authorizedId,
  composeVisible,
  composeMode,
  onComposeModeChange,
  onComposeClose,
  onOpenCompose,
  composeRequest,
  openDraft,
  onOutgoingChanged,
  navigate,
}: {
  composeVisible: boolean;
  composeMode: ComposeDockMode;
  onComposeModeChange(mode: ComposeDockMode): void;
  onComposeClose(): void;
  onOpenCompose(): void;
  composeRequest: ComposeRequest | null;
  openDraft: DraftOpenIntent | null;
  onOutgoingChanged(): void;
  visible: boolean;
  authorizedId?: string;
  navigate(view: string): void;
}) {
  const action = useNormalOrganization();
  const view = visible ? "normal" : composeVisible ? "compose" : null, active = useRef(view);
  useLayoutEffect(() => { active.current = view; return () => { active.current = null; }; }, [view]);
  const state = useNormalAccounts(view, authorizedId), [mailLocked, setMailLocked] = useState(false), [smtpLocked, setSmtpLocked] = useState(false);
  const [manual, setManual] = useState(false), [inboxOnly, setInboxOnly] = useState(!!authorizedId);
  const { connecting } = state;
  const [oauthLocked, setOauthLocked] = useState(false), [folderLocked, setFolderLocked] = useState(false);
  const [smtpReady, setSmtpReady] = useState(false);
  const [dockMeta, setDockMeta] = useState<ComposeDockMeta>({ title: "新邮件" });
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
  const consumedOpenDraft = useRef("");
  const [composerReply, setComposerReply] = useState<NormalReplyIntent | null>(null);
  const platformReqNonce = composeRequest?.nonce ?? (openDraft?.kind === "platform" ? openDraft.nonce : undefined);
  const personalReqNonce = openDraft?.kind === "normal" ? openDraft.nonce : undefined;
  const identity = useComposeIdentity(state, composeVisible, locked || dirty, platformReqNonce, personalReqNonce);
  const dockActive = composeVisible && !visible;
  const platformVisible = dockActive && identity.platform;
  const personalVisible = dockActive && identity.personal;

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

  useLayoutEffect(() => {
    if (!openDraft || openDraft.kind !== "normal" || !openDraft.accountId || consumedOpenDraft.current === openDraft.nonce) return;
    const target = state.page?.items.find(item => item.id === openDraft.accountId);
    if (!target) return;
    consumedOpenDraft.current = openDraft.nonce;
    if (account?.id !== target.id && reply.guard.current?.()) state.choose(target);
    identity.setPlatform(false);
  }, [openDraft, state.page, account?.id]);

  const switchIdentity = useCallback((targetId: string) => {
    if (targetId === "platform") { identity.setPlatform(true); return; }
    if (account?.id === targetId) { identity.setPlatform(false); return; }
    const row = state.page?.items.find(item => item.id === targetId);
    if (row && !locked && !dirty && reply.guard.current?.() === true && state.choose(row)) {
      identity.setPlatform(false);
    }
  }, [account?.id, state.page, locked, dirty, identity, state, reply.guard]);

  const confirm = useConfirmation([account, locked, dirty, visible]);
  const connection: MailConnection = {
    directoryReady: !!state.page && !state.directoryError, hasMore: !!state.page?.nextCursor, more: () => void state.more(),
    endpoints: state.endpoints, accounts: state.page?.items ?? [], locked: locked || dirty,
    saving: connecting && state.pending, uncertain: connecting && state.unconfirmed, error: state.operationError,
    readError: state.directoryError || state.endpointError,
    retry: state.retryDirectory, manage: () => { setInboxOnly(false); onComposeClose(); navigate("normal"); },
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
  const allAccounts = state.page?.items ?? [];

  return <>
    {dockActive && composeMode === "expanded" && (
      <div className="compose-dock-backdrop" aria-hidden="true" onClick={() => onComposeModeChange("docked")} />
    )}
    <section
      className={dockActive ? "compose-dock" : "compose-host-inline"}
      data-mode={dockActive ? composeMode : undefined}
      hidden={!dockActive && !visible}
      aria-label={dockActive ? "写信窗口" : undefined}
    >
      {dockActive && (
        <ComposeDockHeader
          open={dockActive}
          mode={composeMode}
          meta={dockMeta}
          onModeChange={onComposeModeChange}
          onClose={onComposeClose}
        />
      )}
      <div className={dockActive ? "compose-dock-body" : undefined} hidden={dockActive && composeMode === "minimized"}>
        {dockActive && <ComposeIdentityStatus state={state} />}
        <div className="compose-dock-pane-wrap" hidden={!platformVisible}>
          <Composer
            visible={platformVisible}
            request={composeRequest}
            externalAccounts={allAccounts}
            canSwitchExternal={!locked && !dirty}
            onSwitchExternal={switchIdentity}
            openDraft={openDraft}
            onMetaChange={setDockMeta}
            onOutgoingChanged={onOutgoingChanged}
          />
        </div>
        <Panel className="card normal-accounts" aria-label="普通邮箱" hidden={!visible && !personalVisible}>
          <div hidden={!visible}>
            {reading && <div className="section-actions"><h2><bdi>{account.emailAddress}</bdi></h2>
              <Button variant="quiet" onClick={connection.manage}>管理邮箱</Button></div>}
            {state.error && <Notice role="alert" tone="danger">{state.error}</Notice>}
            {state.notice && <Notice role="status" tone="info">{state.notice}</Notice>}
            {!reading && <h2>邮箱连接与配置</h2>}
            <div hidden={reading}>
              <div className="account-workspace">
                <NormalAccountDirectory page={state.page} selectedId={account?.id} disabled={locked || dirty}
                  readError={Boolean(state.directoryError)} onRefresh={() => void state.refresh()} onMore={() => void state.more()}
                  onAdd={() => { if (state.choose(null)) setManual(false); }}
                  onChoose={row => { if (state.choose(row)) setManual(false); }} />
                <div className="account-editor">
                  {dirty && <Notice role="status" tone="info">配置有未保存修改</Notice>}
                  {guided ? visible && <ConnectMailbox key={formKey} connection={connection} /> : legacy
                    ? <p><bdi>{account?.emailAddress}</bdi> · 使用 Google 应用专用密码收件</p>
                    : !!editable?.length && <NormalAccountForm key={formKey} account={account}
                      endpoints={editable} disabled={locked} onDirty={() => setDirtyForm(formKey)} onSave={body => void state.write({ path: `/normal-accounts/${account?.id ?? state.newId}`,
                        method: "PUT", key: crypto.randomUUID(), body })} />}
                  {state.endpoints?.length === 0 && <Notice role="status" tone="info">尚未配置 IMAP 服务器</Notice>}
                  {state.unconfirmed && !guided && <Button disabled={state.pending} onClick={() => void (connecting ? connection.save() : state.write())} wrap>核对原账号操作</Button>}
                </div>
              </div>
            </div>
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
              onCompose={reading ? () => { identity.setPlatform(false); navigate("inbox"); onOpenCompose(); } : undefined}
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
                  if ((await confirm("移除本站的邮箱连接和凭据？不会删除远端邮件，也不是清除全部缓存。请另在服务商撤销授权或应用密码；需要清理副本可在「账户」提交申请。")) && state.canChoose() && !locked && !dirty) void state.write({ path: `/normal-accounts/${account.id}`,
                    method: "DELETE", key: crypto.randomUUID(), body: { expectedRevision: account.revision } });
                }} wrap>移除普通邮箱</Button>
              </section>}
              {account && <NormalServerFolders key={`server-folders:${account.id}:${account.revision}`} account={account} visible={visible && !reading}
                disabled={state.pending || state.unconfirmed || dirty || mailLocked || smtpLocked || action.locked || oauthLocked} onBusy={setFolderLocked} />}
            </div>
          </div>
          <div className={personalVisible ? "compose-dock-pane-wrap" : undefined} hidden={!personalVisible && reading}>
            {account && <NormalSmtp key={`${account.id}:${account.revision}`} account={account} onReady={setSmtpReady} focused={personalVisible} manage={connection.manage}
              disabled={state.pending || state.unconfirmed || dirty || mailLocked || action.locked || oauthLocked || folderLocked} onBusy={setSmtpLocked}
              reply={composerReply} replyGuard={smtpGuard} onReplyConsumed={() => setComposerReply(null)}
              allAccounts={allAccounts} canSwitchIdentity={!locked && !dirty} onSwitchIdentity={switchIdentity}
              openDraft={openDraft} onMetaChange={setDockMeta} onOutgoingChanged={onOutgoingChanged} />}
          </div>
        </Panel>
      </div>
    </section>
  </>;
}
