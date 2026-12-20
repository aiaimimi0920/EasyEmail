import { Button, Icon, IconButton, NeuroProvider, Notice, ToastViewport, type ToastEntry, type ToastInput } from "@neuro/ui";
import { lazy, StrictMode, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Authentication } from "./Authentication";
import { api, ApiError, errorMessage, type ApiKey, type Compose, type Page, type User } from "./api";
import { useMailSidebar } from "./useMailSidebar";
import { AccountIdentityBar } from "./AccountIdentityBar";
import type { AgentService } from "./agent-services-api";
import { completeGoogleReturn, discardGoogleReturn, hasGoogleReturn } from "./google-oauth-return";
import { completeNaccountReturn, discardNaccountReturn, hasNaccountReturn, isBindingNaccountReturn, type AuthConfig } from "./naccount-auth";
import { WorkbenchShell } from "./WorkbenchShell";
import { ConfirmationProvider } from "./Confirmation";
import { pinSession, retireSession, sessionFailure, sessionRetired, subscribeSession, watchSession } from "./session-transport";
import { DraftExitContext, useDraftExit } from "./draft-exit";
import type { SettingsTab } from "./SettingsWorkspace";
import { InboxTopTools, type InboxScopeFilter } from "./InboxTopTools";
import { ConversationInbox } from "./ConversationInbox";
import { TasksTopTools } from "./TasksTopTools";
import type { UnifiedComposePrefill } from "./UnifiedComposeModal";
import { useBoardTasks } from "./useBoardTasks";
import { useSendSources } from "./useSendSources";
import "@neuro/ui/styles.css";
import "./app.css";

const CreateMailboxDialog = lazy(() => import("./CreateMailboxDialog").then(m => ({ default: m.CreateMailboxDialog })));
const SettingsWorkspace = lazy(() => import("./SettingsWorkspace").then(m => ({ default: m.SettingsWorkspace })));
const TaskSwimlaneBoard = lazy(() => import("./TaskSwimlaneBoard").then(m => ({ default: m.TaskSwimlaneBoard })));
const UnifiedComposeModal = lazy(() => import("./UnifiedComposeModal").then(m => ({ default: m.UnifiedComposeModal })));
const QuickExternalMailBind = lazy(() => import("./QuickExternalMailBind").then(m => ({ default: m.QuickExternalMailBind })));
const ExternalAgentBindDialog = lazy(() => import("./ExternalAgentBindDialog").then(m => ({ default: m.ExternalAgentBindDialog })));
const ExternalMailBindings = lazy(() => import("./ExternalMailBindings").then(m => ({ default: m.ExternalMailBindings })));
const ExternalAgentBindings = lazy(() => import("./ExternalAgentBindings").then(m => ({ default: m.ExternalAgentBindings })));
const SecurityPrivacyFooter = lazy(() => import("./SecurityPrivacyFooter").then(m => ({ default: m.SecurityPrivacyFooter })));

function SessionBoundary() {
  const failure = useSyncExternalStore(subscribeSession, sessionFailure);
  useEffect(watchSession, []);
  useEffect(() => {
    const onPointer = () => { document.documentElement.dataset.modality = "pointer"; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") document.documentElement.dataset.modality = "keyboard";
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
  if (!failure) return <ConfirmationProvider><App /></ConfirmationProvider>;
  return (
    <main className="auth-page">
      <Notice role="alert" tone="danger">
        {failure === "changed" ? "登录账号已变化" : "登录已失效"}，已关闭此页的邮箱。重新加载后请确认当前账号，核对已提交的操作再决定是否重试。
      </Notice>
      <Button onClick={() => window.location.reload()}>重新加载页面</Button>
    </main>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const exit = useDraftExit(user?.id);
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextToastId = useRef(0);
  const pushToast = useCallback((message: string, tone: ToastInput["tone"] = "success", duration?: number) => {
    if (!message) return;
    const id = ++nextToastId.current;
    setToasts(current => [...current.slice(-2), { id, message, tone, duration }]);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts(current => current.filter(entry => entry.id !== id));
  }, []);
  const [keys, setKeys] = useState<Page<ApiKey> | null>(null);
  const [view, setView] = useState<"inbox" | "tasks" | "settings" | "security">("inbox");
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("ai");

  const [inboxFilter, setInboxFilter] = useState<InboxScopeFilter>({ kind: "all" });
  const [inboxQuery, setInboxQuery] = useState("");
  const [inboxCount, setInboxCount] = useState(0);
  const [inboxRevision, setInboxRevision] = useState(0);

  const [taskAgentFilter, setTaskAgentFilter] = useState("all");
  const [taskQuery, setTaskQuery] = useState("");
  const [outgoingRevision, setOutgoingRevision] = useState(0);

  const [agents, setAgents] = useState<AgentService[]>([]);
  const [agentRev, setAgentRev] = useState(0);
  const [agentBindModal, setAgentBindModal] = useState<{ open: boolean; editing: AgentService | null }>({ open: false, editing: null });
  const [quickMailBindOpen, setQuickMailBindOpen] = useState(false);
  const [mailBindingsRevision, setMailBindingsRevision] = useState(0);
  const [composeModal, setComposeModal] = useState<{ open: boolean; prefill: UnifiedComposePrefill | null }>({ open: false, prefill: null });

  const refreshInbox = useCallback(() => setInboxRevision(v => v + 1), []);
  const sidebar = useMailSidebar(user?.id, outgoingRevision, refreshInbox);

  useEffect(() => {
    if (!user?.id) { setAgents([]); return; }
    let active = true;
    api<Page<AgentService>>("/agent-services?limit=100")
      .then(page => { if (active) setAgents(page.items); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [user?.id, agentRev]);

  const sendSources = useSendSources({
    userId: user?.id,
    providers: sidebar.providers,
    mailboxes: sidebar.mailboxes,
    accounts: sidebar.accounts,
    enabled: Boolean(user?.id),
  });

  const boardTasks = useBoardTasks({
    userId: user?.id,
    active: view === "tasks",
    onOutgoingChanged: () => { setOutgoingRevision(v => v + 1); refreshInbox(); },
  });

  const activeTaskCount = useMemo(
    () => boardTasks.tasks.filter(t => t.status !== "done").length,
    [boardTasks.tasks],
  );

  const openComposeModal = useCallback((prefill?: Partial<UnifiedComposePrefill>) => {
    const defaultTab = prefill?.tab ?? (view === "tasks" ? "task" : "mail");
    setComposeModal({ open: true, prefill: { tab: defaultTab, ...prefill } });
  }, [view]);

  const composeFromMailbox: Compose = useCallback((mailboxId, message) => {
    setComposeModal({
      open: true,
      prefill: {
        tab: "mail",
        sourceId: `platform:${mailboxId}`,
        to: message?.replyAddress ?? "",
        subject: message?.subject ? (/^re\s*:/i.test(message.subject) ? message.subject : `Re: ${message.subject}`) : "",
      },
    });
  }, []);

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
        const bindingAttempt = isBindingNaccountReturn(resolvedAuth);
        try {
          const nextUser = await completeNaccountReturn(resolvedAuth);
          if (active) { setError(""); setUser(nextUser); }
        } catch (failure) {
          if (!active || sessionRetired()) return;
          try {
            const current = await api<{ user: User }>("/me");
            if (active) {
              pinSession(current.user?.id);
              setError(bindingAttempt ? errorMessage(failure) : "");
              setUser(current.user);
            }
          } catch (recovery) {
            if (!active) return;
            if (recovery instanceof ApiError && recovery.status === 401) {
              setError(errorMessage(failure));
            } else {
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
          try {
            const result = await completeGoogleReturn(response.user.id);
            if (active) {
              if (result.account.scope !== "agent") setView("security");
              sidebar.bumpCatalog();
              setMailBindingsRevision(v => v + 1);
              pushToast("Google 邮箱授权已保存；SMTP 发信仍须单独启用", "info", 6000);
            }
          } catch (failure) { if (active) setError(errorMessage(failure)); }
        }
      } else {
        const failure = meOutcome.reason;
        if (hasGoogleReturn()) {
          if (failure instanceof ApiError && failure.status === 401) {
            discardGoogleReturn();
            setError("授权会话已失效，请登录后重新发起 Google 授权");
          } else {
            setAuthConfig(null);
            setError("暂时无法核对登录状态，尚未提交 Google 授权。请保留此页面并重试。");
          }
        } else if (!(failure instanceof ApiError && failure.status === 401)) {
          setError(errorMessage(failure));
        }
      }
    }).catch(failure => { if (active) setError(errorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  useEffect(() => {
    if (!user?.id || view !== "settings" || settingsTab !== "keys" || keys !== null) return;
    let active = true;
    api<Page<ApiKey>>("/api-keys")
      .then(nextKeys => { if (active) setKeys(nextKeys); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [user?.id, view, settingsTab, keys]);

  function signedOut(message = "") {
    retireSession();
    setUser(null);
    setKeys(null);
    setAgents([]);
    setError("");
    setAuthNotice(message);
    setToasts([]);
    setView("inbox");
    setSettingsTab("ai");
    setInboxFilter({ kind: "all" });
    setInboxQuery("");
    setTaskAgentFilter("all");
    setTaskQuery("");
    setAgentBindModal({ open: false, editing: null });
    setQuickMailBindOpen(false);
    setComposeModal({ open: false, prefill: null });
    sidebar.reset();
  }

  async function logout() {
    try {
      await api("/auth/logout", "POST", undefined, undefined, AbortSignal.timeout(15000));
      signedOut();
    } catch (failure) {
      setError(`未确认退出登录：${errorMessage(failure)}。请先保留未保存的内容，再重试退出。`);
    }
  }

  if (loading) return <main><Notice role="status" tone="info">加载中…</Notice></main>;
  if (!authConfig) {
    return (
      <main className="auth-page">
        <Notice role="alert" tone="danger">{error}</Notice>
        <Button onClick={() => { setError(""); setLoading(true); setLoadAttempt(n => n + 1); }}>
          {hasGoogleReturn() ? "重新核对登录状态" : "重试加载登录配置"}
        </Button>
        <nav className="row"><a href="/about">NMail 产品介绍</a><a href="/privacy">隐私政策</a><a href="/terms">服务条款</a></nav>
      </main>
    );
  }
  if (!user) {
    return (
      <main className="auth-page">
        {(error || authNotice) && (
          <div className="workbench-notices">
            {error && <Notice role="alert" tone="danger">{error}</Notice>}
            {authNotice && <Notice role="status" tone="info">{authNotice}</Notice>}
          </div>
        )}
        <Authentication authConfig={authConfig} onAuthenticated={next => { setError(""); setAuthNotice(""); setToasts([]); setUser(next); }} />
      </main>
    );
  }

  const topTools = view === "inbox" ? (
    <InboxTopTools
      filter={inboxFilter}
      onFilterChange={setInboxFilter}
      query={inboxQuery}
      onQueryChange={setInboxQuery}
      mailboxes={sidebar.mailboxes}
      accounts={sidebar.accounts}
      agents={agents}
      totalCount={inboxCount}
      onOpenCreate={() => sidebar.setCreateOpen(true)}
      onOpenBindMail={() => setQuickMailBindOpen(true)}
      onOpenBindAgent={() => setAgentBindModal({ open: true, editing: null })}
      onRefresh={refreshInbox}
      onCopied={address => pushToast(`已复制 ${address}`, "success")}
    />
  ) : view === "tasks" ? (
    <TasksTopTools
      agentFilter={taskAgentFilter}
      onAgentFilterChange={setTaskAgentFilter}
      query={taskQuery}
      onQueryChange={setTaskQuery}
      agents={agents}
      tasks={boardTasks.tasks}
      onOpenBindMail={() => setQuickMailBindOpen(true)}
      onOpenBindAgent={() => setAgentBindModal({ open: true, editing: null })}
      onRefresh={() => boardTasks.refresh(true)}
    />
  ) : null;

  const workbenchBanner = (error || exit.leaving) ? (
    <div className="workbench-notices">
      {exit.leaving && <Notice role="status" tone="info">正在退出登录…</Notice>}
      {error && (
        <div className="workbench-alert-row">
          <Notice role="alert" tone="danger">{error}</Notice>
          <IconButton
            type="button"
            variant="quiet"
            compact
            className="workbench-alert-dismiss"
            label="关闭错误提示"
            title="关闭错误提示"
            onClick={() => setError("")}
          >
            <Icon name="close" />
          </IconButton>
        </div>
      )}
    </div>
  ) : null;

  return (
    <>
      <WorkbenchShell
        user={user}
        naccount={authConfig.mode === "naccount"}
        view={view}
        inboxCount={inboxCount}
        taskCount={activeTaskCount}
        topTools={topTools}
        banner={workbenchBanner}
        onOpenCompose={() => openComposeModal()}
        onSelectInboxHome={() => setView("inbox")}
        onSelectTasksHome={() => setView("tasks")}
        onNavigate={next => setView(next as "inbox" | "tasks" | "settings" | "security")}
        leaving={exit.leaving}
      >
        <DraftExitContext.Provider value={exit.edits}>
          <div className="workbench-inbox-stage" hidden={view !== "inbox"}>
            <ConversationInbox
              key={user.id}
              visible={view === "inbox"}
              userId={user.id}
              filter={inboxFilter}
              searchQuery={inboxQuery}
              revision={inboxRevision}
              mailboxes={sidebar.mailboxes}
              accounts={sidebar.accounts}
              agents={agents}
              sendSources={sendSources}
              onCountChange={setInboxCount}
              onRefresh={refreshInbox}
              onAccountsChanged={() => { sidebar.refreshAccounts(); setMailBindingsRevision(v => v + 1); }}
              onForwardToTask={prefill => openComposeModal({ tab: "task", ...prefill })}
              onOpenTaskCode={code => { setView("tasks"); void boardTasks.openTask(code); }}
              onSentReply={() => setOutgoingRevision(v => v + 1)}
              onNotice={msg => pushToast(msg, msg.endsWith("已是最新") ? "info" : "success")}
              onError={setError}
            />
          </div>

          {view === "tasks" && (
            <Suspense fallback={<Notice role="status" tone="info">加载中…</Notice>}>
              <TaskSwimlaneBoard
                controller={boardTasks}
                agentFilter={taskAgentFilter}
                query={taskQuery}
                onOpenNewTask={() => openComposeModal({ tab: "task" })}
              />
            </Suspense>
          )}

          {view === "settings" && (
            <Suspense fallback={<Notice role="status" tone="info">加载中…</Notice>}>
              <SettingsWorkspace
                key={`settings:${user.id}`}
                tab={settingsTab}
                onTabChange={setSettingsTab}
                keys={keys}
                onKeysChange={setKeys}
              />
            </Suspense>
          )}

          {view === "security" && (
            <section className="security-workspace" aria-label="账户">
              <AccountIdentityBar
                user={user}
                naccount={authConfig.mode === "naccount"}
                onLogout={() => void exit.leave(logout)}
              />
              <Suspense fallback={<Notice role="status" tone="info">加载中…</Notice>}>
                <ExternalMailBindings
                  key={`external-mail:${user.id}`}
                  userId={user.id}
                  leaving={exit.leaving}
                  refreshRevision={mailBindingsRevision}
                  onChanged={sidebar.refreshAccounts}
                />
                <ExternalAgentBindings
                  agents={agents}
                  leaving={exit.leaving}
                  onOpenBind={() => setAgentBindModal({ open: true, editing: null })}
                  onOpenEdit={agent => setAgentBindModal({ open: true, editing: agent })}
                  onDispatch={agent => openComposeModal({ tab: "task", agentId: agent.id })}
                  onChanged={() => setAgentRev(v => v + 1)}
                />
                <SecurityPrivacyFooter key={`privacy:${user.id}`} userId={user.id} leaving={exit.leaving} />
              </Suspense>
            </section>
          )}
        </DraftExitContext.Provider>

        {composeModal.open && (
          <Suspense fallback={null}>
            <UnifiedComposeModal
              open={composeModal.open}
              prefill={composeModal.prefill}
              userId={user.id}
              agents={agents}
              sendSources={sendSources}
              mailboxes={sidebar.mailboxes}
              accounts={sidebar.accounts}
              onClose={() => setComposeModal({ open: false, prefill: null })}
              onOpenCreateMailbox={() => sidebar.setCreateOpen(true)}
              onOpenBindMail={() => setQuickMailBindOpen(true)}
              onOpenBindAgent={() => setAgentBindModal({ open: true, editing: null })}
              onAccountsChanged={() => { sidebar.refreshAccounts(); setMailBindingsRevision(v => v + 1); }}
              onCreateTask={boardTasks.createTask}
              onMailSent={() => { pushToast("邮件已发送", "success"); setOutgoingRevision(v => v + 1); refreshInbox(); }}
              onTaskCreated={() => { pushToast("任务已创建", "success"); setView("tasks"); }}
            />
          </Suspense>
        )}

        {sidebar.createOpen && (
          <Suspense fallback={null}>
            <CreateMailboxDialog
              creation={sidebar.creation}
              lastCreated={sidebar.lastCreated}
              onCompose={composeFromMailbox}
              onClose={() => { sidebar.setCreateOpen(false); sidebar.setLastCreated(null); }}
            />
          </Suspense>
        )}

        {quickMailBindOpen && (
          <Suspense fallback={null}>
            <QuickExternalMailBind
              open={quickMailBindOpen}
              userId={user.id}
              leaving={exit.leaving}
              onClose={() => setQuickMailBindOpen(false)}
              onChanged={msg => {
                pushToast(msg, "success", 4200);
                sidebar.refreshAccounts();
                setMailBindingsRevision(v => v + 1);
              }}
            />
          </Suspense>
        )}

        {agentBindModal.open && (
          <Suspense fallback={null}>
            <ExternalAgentBindDialog
              open={agentBindModal.open}
              editing={agentBindModal.editing}
              onClose={() => setAgentBindModal({ open: false, editing: null })}
              onSaved={msg => { pushToast(msg, "success", 4200); setAgentRev(v => v + 1); }}
            />
          </Suspense>
        )}
      </WorkbenchShell>
      <ToastViewport entries={toasts} onRemove={dismissToast} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><NeuroProvider mode="dark" className="ee-ui"><SessionBoundary /></NeuroProvider></StrictMode>,
);
