import { Button, NeuroProvider, Notice } from '@neuro/ui';
import { StrictMode, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { ApiKeys } from "./ApiKeys";
import { Authentication } from "./Authentication";
import { api, ApiError, errorMessage, type ApiKey, type Compose, type ComposeRequest, type Page, type User } from "./api";
import { AggregateInbox } from "./AggregateInbox";
import { CreateMailboxDialog } from "./CreateMailboxDialog";
import { InboxMailboxRail } from "./InboxMailboxRail";
import { useMailSidebar } from "./useMailSidebar";
import type { ComposeDockMode } from "./ComposeDock";
import type { DraftOpenIntent } from "./InboxOutgoingDetail";
import { Administration } from "./Administration";
import { RetentionPanel } from "./RetentionPanel";
import { AccountIdentityBar } from "./AccountIdentityBar";
import { MailDataControls } from "./MailDataControls";
import { ExternalMailBindings } from "./ExternalMailBindings";
import { SecurityPrivacyFooter } from "./SecurityPrivacyFooter";
import { AccountAdministration } from "./AccountAdministration";
import { Contacts } from "./Contacts";
import { Subscriptions } from "./Subscriptions";
import { NormalAccounts } from "./NormalAccounts";
import { NormalOrganizationProvider } from "./NormalOrganization";
import { OrganizationGateProvider } from "./OrganizationGate";
import { MixedOrganizationProvider } from "./MixedOrganization";
import { NormalReplyProvider } from "./NormalReply";
import { completeGoogleReturn, discardGoogleReturn, hasGoogleReturn } from "./google-oauth-return";
import { completeNaccountReturn, discardNaccountReturn, hasNaccountReturn, type AuthConfig } from "./naccount-auth";
import { AgentServices } from "./AgentServices";
import { AgentAccounts } from "./AgentAccounts";
import { AgentTasks } from "./AgentTasks";
import { AgentThreads } from "./AgentThreads";
import { NormalRemoteFlagsProvider } from "./NormalRemoteFlags";
import { NormalRemoteMutationsProvider } from "./NormalRemoteMutations";
import { WorkbenchShell } from "./WorkbenchShell";
import { ConfirmationProvider } from "./Confirmation";
import { pinSession, retireSession, sessionFailure, sessionRetired, subscribeSession, watchSession } from "./session-transport";
import { DraftExitContext, useDraftExit } from "./draft-exit";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { WorkBuddyPanel } from "./WorkBuddyPanel";
import { InboxRulesPanel } from "./InboxRulesPanel";
import '@neuro/ui/styles.css';
import "./app.css";

function SessionBoundary() {
  const failure = useSyncExternalStore(subscribeSession, sessionFailure);
  useEffect(watchSession, []);
  if (!failure) return <ConfirmationProvider><App /></ConfirmationProvider>;
  return <main className="auth-page">
    <Notice role="alert" tone="danger">{failure === "changed" ? "登录账号已变化" : "登录已失效"}，已关闭此页的邮箱。重新加载后请确认当前账号，核对已提交的操作再决定是否重试。</Notice>
    <Button onClick={() => window.location.reload()}>重新加载页面</Button>
  </main>;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const exit = useDraftExit(user?.id);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [keys, setKeys] = useState<Page<ApiKey> | null>(null);
  const [view, setView] = useState("inbox");
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<ComposeDockMode>("docked");
  const [composeRequest, setComposeRequest] = useState<ComposeRequest | null>(null);
  const [openDraft, setOpenDraft] = useState<DraftOpenIntent | null>(null);
  const [inboxRevision, setInboxRevision] = useState(0);
  const [outgoingRevision, setOutgoingRevision] = useState(0);
  const [authorizedId, setAuthorizedId] = useState<string>();
  const [authorizedAgentId, setAuthorizedAgentId] = useState<string>();
  const sidebar = useMailSidebar(user?.id, outgoingRevision, () => setInboxRevision(value => value + 1));
  const openComposeDock = () => {
    if (view === "normal") setView("inbox");
    setComposeOpen(true);
    setComposeMode(prev => (prev === "minimized" ? "docked" : prev));
  };
  const compose: Compose = (mailboxId, message) => {
    setComposeRequest({ nonce: crypto.randomUUID(), mailboxId, message });
    if (view !== "inbox") setView("inbox");
    setComposeOpen(true);
    setComposeMode("docked");
  };
  const editDraft = (intent: DraftOpenIntent) => {
    setOpenDraft(intent);
    if (view !== "inbox") setView("inbox");
    setComposeOpen(true);
    setComposeMode("docked");
  };

  useEffect(() => {
    let active = true;
    const returningFromNaccount = hasNaccountReturn();
    Promise.allSettled([
      api<{ auth: AuthConfig }>("/auth/config"),
      returningFromNaccount ? Promise.reject(new ApiError(401, "pending_callback")) : api<{ user: User }>("/me"),
    ]).then(async ([configOutcome, meOutcome]) => {
      if (!active) return;
      if (configOutcome.status === "rejected") {
        setError(`无法加载登录配置：${errorMessage(configOutcome.reason)}`);
        return;
      }
      const resolvedAuth = configOutcome.value.auth;
      setAuthConfig(resolvedAuth);
      if (returningFromNaccount) {
        if (resolvedAuth.mode !== "naccount") {
          discardNaccountReturn();
          setError("当前环境未启用 NAccount 登录");
          return;
        }
        try {
          const nextUser = await completeNaccountReturn(resolvedAuth);
          if (active) setUser(nextUser);
        } catch (failure) {
          if (!active || sessionRetired()) return;
          setError(errorMessage(failure));
          // A denied binding does not end the existing EasyEmail session.
          try {
            const current = await api<{ user: User }>("/me");
            if (active) { pinSession(current.user?.id); setUser(current.user); }
          } catch (recovery) {
            if (active && !(recovery instanceof ApiError && recovery.status === 401)) {
              setError(`${errorMessage(failure)}；${errorMessage(recovery)}`);
            }
          }
        }
        return;
      }
      if (meOutcome.status === "fulfilled") {
        const response = meOutcome.value;
        pinSession(response.user?.id);
        setUser(response.user);
        if (hasGoogleReturn()) {
          try { const result = await completeGoogleReturn(response.user.id); if (active) {
            if (result.account.scope === "agent") { setAuthorizedAgentId(result.account.id); setView("agent-accounts"); }
            else { setAuthorizedId(result.account.id); setView("normal"); }
            setNotice("Google 邮箱授权已保存；SMTP 发信仍须单独启用");
          } } catch (failure) { if (active) setError(errorMessage(failure)); }
        }
      } else {
        const failure = meOutcome.reason;
        if (hasGoogleReturn()) {
          if (failure instanceof ApiError && failure.status === 401) {
            discardGoogleReturn(); setError("授权会话已失效，请登录后重新发起 Google 授权");
          } else {
            setAuthConfig(null);
            setError("暂时无法核对登录状态，尚未提交 Google 授权。请保留此页面并重试。");
          }
        }
        else if (!(failure instanceof ApiError && failure.status === 401)) setError(errorMessage(failure));
      }
    }).catch(failure => { if (active) setError(errorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    api<Page<ApiKey>>("/api-keys")
      .then((nextKeys) => { if (active) setKeys(nextKeys); })
      .catch((failure) => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [user]);

  function signedOut(message = "") {
    retireSession();
    setUser(null);
    setKeys(null);
    setError("");
    setNotice(message);
    setView("inbox");
    setComposeOpen(false);
    setComposeMode("docked");
    setComposeRequest(null);
    setOpenDraft(null);
    sidebar.reset();
    setAuthorizedId(undefined);
    setAuthorizedAgentId(undefined);
  }

  async function logout() {
    try {
      await api("/auth/logout", "POST", undefined, undefined, AbortSignal.timeout(15000));
      signedOut();
    } catch (failure) { setError(`未确认退出登录：${errorMessage(failure)}。请先保留未保存的内容，再重试退出。`); }
  }

  if (loading) return <main><Notice role="status" tone="info">加载中…</Notice></main>;
  if (!authConfig) return <main className="auth-page">
    <Notice role="alert" tone="danger">{error}</Notice>
    <Button onClick={() => { setError(""); setLoading(true); setLoadAttempt(n => n + 1); }}>
      {hasGoogleReturn() ? "重新核对登录状态" : "重试加载登录配置"}
    </Button>
    <nav className="row"><a href="/about">NeuroMail 产品介绍</a><a href="/privacy">隐私政策</a><a href="/terms">服务条款</a></nav>
  </main>;
  const notices = <>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {notice && <Notice role="status" tone="info">{notice}</Notice>}
  </>;
  if (!user) return <main className="auth-page">{notices}<Authentication authConfig={authConfig} onAuthenticated={(next) => { setError(""); setNotice(""); setUser(next); }} /></main>;
  return <>{exit.leaving && <Notice role="status" tone="info">正在退出登录…</Notice>}
  <WorkbenchShell
    user={user}
    naccount={authConfig.mode === "naccount"}
    view={view}
    composeOpen={composeOpen}
    onComposeOpen={openComposeDock}
    onOpenCreate={() => sidebar.setCreateOpen(true)}
    onSelectInboxHome={() => { setView("inbox"); sidebar.selectView("inbox"); }}
    hasUnresolvedCreation={Boolean(sidebar.creation.unresolved)}
    drawerOpen={sidebar.drawerOpen}
    onDrawerOpenChange={sidebar.setDrawerOpen}
    sidebarNav={
      <InboxMailboxRail
        inInboxView={view === "inbox"}
        activeView={sidebar.selection.view}
        activeMailboxId={sidebar.selection.mailboxId}
        activeAccountId={sidebar.selection.accountId}
        mailboxes={sidebar.mailboxes}
        accounts={sidebar.accounts}
        providers={sidebar.providers}
        counts={sidebar.railCounts}
        syncingId={sidebar.syncingId}
        onSelectView={nextView => { setView("inbox"); sidebar.selectView(nextView); }}
        onSelectMailbox={box => { setView("inbox"); sidebar.selectMailbox(box); }}
        onSelectAccount={acc => { setView("inbox"); sidebar.selectAccount(acc); }}
        onSyncMailbox={box => void sidebar.syncMailbox(box)}
        onCloseDrawer={() => sidebar.setDrawerOpen(false)}
      />
    }
    onNavigate={next => { if (next === "normal") setComposeOpen(false); setView(next); }}
    leaving={exit.leaving}
    onLogout={() => void exit.leave(logout)}
  >
    {notices}<OrganizationGateProvider key={user.id}>
      <MixedOrganizationProvider><NormalOrganizationProvider><NormalRemoteFlagsProvider><NormalRemoteMutationsProvider><NormalReplyProvider view={view} onOpen={() => { if (view !== "inbox") setView("inbox"); setComposeOpen(true); setComposeMode("docked"); }}>
      <DraftExitContext.Provider value={exit.edits}>
      <NormalAccounts key={`normal:${user.id}`} visible={view === "normal"} authorizedId={authorizedId}
        composeVisible={composeOpen} composeMode={composeMode} onComposeModeChange={setComposeMode}
        onComposeClose={() => setComposeOpen(false)} onOpenCompose={openComposeDock}
        composeRequest={composeRequest} openDraft={openDraft}
        onOutgoingChanged={() => setOutgoingRevision(value => value + 1)}
        navigate={setView} />
      </DraftExitContext.Provider>
      <div hidden={view !== "inbox"}><AggregateInbox
        key={user.id}
        onCompose={compose}
        onOpenCompose={openComposeDock}
        composeOpen={composeOpen}
        visible={view === "inbox"}
        selection={sidebar.selection}
        providers={sidebar.providers}
        mailboxes={sidebar.mailboxes}
        accounts={sidebar.accounts}
        syncingId={sidebar.syncingId}
        syncStatus={sidebar.syncStatus}
        syncError={sidebar.syncError}
        loadError={sidebar.loadError}
        onSyncMailbox={box => void sidebar.syncMailbox(box)}
        onClearSidebarSelection={sidebar.clearSelection}
        inboxRevision={inboxRevision}
        outgoingRevision={outgoingRevision}
        onEditDraft={editDraft}
        onOutgoingChanged={() => { sidebar.bumpCatalog(); setOutgoingRevision(value => value + 1); }}
      /></div>
      <div hidden={view !== "contacts"}><Contacts key={user.id} visible={view === "contacts"} /></div>
      <div hidden={view !== "subscriptions"}><Subscriptions key={user.id} visible={view === "subscriptions"} onCompose={compose} /></div>
      <div hidden={view !== "agents"}><AgentServices key={user.id} visible={view === "agents"} /></div>
      <AgentAccounts key={`agent-accounts:${user.id}`} visible={view === "agent-accounts"} authorizedId={authorizedAgentId} />
      <AgentTasks key={`agent-tasks:${user.id}`} visible={view === "agent-tasks"} />
      <AgentThreads key={`agent-threads:${user.id}`} visible={view === "agent-threads"} />
      {view === "rules" && <InboxRulesPanel key={`rules:${user.id}`} />}
      {view === "workbuddy" && <WorkBuddyPanel key={`wb:${user.id}`} />}
      {view === "ai-settings" && <AiSettingsPanel key={`ai:${user.id}`} />}
      {view === "admin" && user.isAdmin && <Administration key={`providers:${user.id}`} />}
      {view === "admin" && user.isAdmin && <AccountAdministration key={`accounts:${user.id}`} userId={user.id} onSignedOut={signedOut} />}
      {user.isAdmin && <div hidden={view !== "admin"}><RetentionPanel key={user.id} visible={view === "admin"} /></div>}
      {view === "security" && (
        <section className="security-workspace" aria-label="账户">
          <AccountIdentityBar
            user={user}
            naccount={authConfig.mode === "naccount"}
            onLogout={() => void exit.leave(logout)}
          />
          <ExternalMailBindings key={`external-mail:${user.id}`} userId={user.id} leaving={exit.leaving} />
          <SecurityPrivacyFooter key={`privacy:${user.id}`} userId={user.id} leaving={exit.leaving} />
        </section>
      )}
      {view === "admin" && user.isAdmin && <MailDataControls key={`requests:${user.id}`} userId={user.id} leaving={exit.leaving} admin />}
      <div hidden={view !== "keys"}>{keys && <ApiKeys initial={keys} />}</div>
      {sidebar.createOpen && (
        <CreateMailboxDialog
          creation={sidebar.creation}
          lastCreated={sidebar.lastCreated}
          onCompose={compose}
          onClose={() => { sidebar.setCreateOpen(false); sidebar.setLastCreated(null); }}
        />
      )}
      </NormalReplyProvider></NormalRemoteMutationsProvider></NormalRemoteFlagsProvider></NormalOrganizationProvider></MixedOrganizationProvider>
    </OrganizationGateProvider>
  </WorkbenchShell></>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><NeuroProvider mode="dark" className="ee-ui"><SessionBoundary /></NeuroProvider></StrictMode>);
