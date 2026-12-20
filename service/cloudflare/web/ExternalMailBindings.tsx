import { Badge, Button, Notice, Panel } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, type Page } from "./api";
import { useConfirmation } from "./Confirmation";
import { ExternalMailBindDialog } from "./ExternalMailBindDialog";
import { ExternalProviderIcon } from "./ExternalMailIcons";
import {
  enableAccountSmtp,
  isAccountSmtpReady,
  matchSmtpEndpointForAccount,
  type SmtpEndpointInfo,
} from "./external-mail-smtp";
import {
  buildExternalProviders,
  providerIconForAccount,
  providerIdForAccount,
  verifyNormalAccountDeleteReceipt,
  type WorkBuddyAccountSummary,
} from "./external-mail-providers";
import type { ImapEndpoint, NormalAccount } from "./normal-accounts";

interface PendingRowOp {
  kind: "disconnect" | "unbind";
  accountId: string;
  revision: number;
  key: string;
}

function boundStatus(account: NormalAccount): { label: string; tone: "success" | "warning" | "neutral" } {
  if (account.enabled && account.credentialConfigured && account.testError) return { label: "连接异常", tone: "warning" };
  if (account.enabled && account.credentialConfigured) return { label: "已认证", tone: "success" };
  if (account.authentication === "google-oauth2" && !account.credentialConfigured) return { label: "待授权", tone: "warning" };
  return { label: "已停用", tone: "neutral" };
}

export function ExternalMailBindings({
  userId,
  leaving,
  refreshRevision = 0,
  onChanged,
}: {
  userId: string;
  leaving: boolean;
  refreshRevision?: number;
  onChanged?: () => void;
}) {
  const [page, setPage] = useState<Page<NormalAccount> | null>(null);
  const [endpoints, setEndpoints] = useState<ImapEndpoint[] | null>(null);
  const [smtpEndpoints, setSmtpEndpoints] = useState<SmtpEndpointInfo[]>([]);
  const [workbuddyAccounts, setWorkbuddyAccounts] = useState<WorkBuddyAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [enablingSmtpId, setEnablingSmtpId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState<{ providerId: string; account?: NormalAccount } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const pendingRowOp = useRef<PendingRowOp | null>(null);
  const alive = useRef(true);

  const headers = { "x-expected-user": userId };
  const accounts = page?.items ?? [];
  const providers = buildExternalProviders(endpoints, accounts, workbuddyAccounts);
  const googleProvider = providers[0]!;
  const firstAvailableId = providers.find(item => item.endpoint || item.protocol === "workbuddy")?.id ?? googleProvider.id;
  const busy = loading || leaving || actingId !== null || testingId !== null || enablingSmtpId !== null;
  const confirm = useConfirmation([userId, leaving]);

  async function load() {
    if (leaving) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
      const [accountsResult, endpointsResult, smtpResult, workbuddyResult] = await Promise.allSettled([
        api<Page<NormalAccount>>("/normal-accounts?limit=100&includeSmtp=1", "GET", undefined, headers, signal),
        api<{ items: ImapEndpoint[] }>("/normal-accounts/endpoints", "GET", undefined, headers, signal),
        api<{ items: SmtpEndpointInfo[] }>("/normal-accounts/smtp-endpoints", "GET", undefined, headers, signal),
        api<{ items: WorkBuddyAccountSummary[] }>("/workbuddy/accounts", "GET", undefined, headers, signal),
      ]);
      if (controller.signal.aborted) return;
      const problems: string[] = [];
      if (accountsResult.status === "fulfilled") setPage(accountsResult.value);
      else problems.push(`读取已绑定邮箱失败：${errorMessage(accountsResult.reason)}`);
      if (endpointsResult.status === "fulfilled") setEndpoints(endpointsResult.value.items);
      else problems.push(`读取外部接入方式失败：${errorMessage(endpointsResult.reason)}`);
      if (smtpResult.status === "fulfilled") setSmtpEndpoints(smtpResult.value.items);
      else setSmtpEndpoints([]);
      if (workbuddyResult.status === "fulfilled") setWorkbuddyAccounts(workbuddyResult.value.items);
      else setWorkbuddyAccounts([]);
      if (problems.length) setError(problems.join("；"));
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setLoading(false);
      }
    }
  }

  async function loadMore() {
    if (!page?.nextCursor || busy) return;
    setLoading(true);
    setError("");
    try {
      const next = await api<Page<NormalAccount>>(`/normal-accounts?limit=100&includeSmtp=1&cursor=${encodeURIComponent(page.nextCursor)}`, "GET", undefined, headers);
      setPage(current => current ? { ...next, items: [...current.items, ...next.items] } : next);
    } catch (failure) {
      setError(`读取更多已绑定邮箱失败：${errorMessage(failure)}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!leaving) return;
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, [leaving]);

  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, [userId, refreshRevision]);

  function handleBound(account: NormalAccount, message: string) {
    setNotice(message);
    setError("");
    setPage(current => {
      if (!current) return { items: [account], nextCursor: null };
      const rest = current.items.filter(row => row.id !== account.id);
      return { ...current, items: [account, ...rest] };
    });
    onChanged?.();
  }

  function handleWorkBuddyBound(account: WorkBuddyAccountSummary, message: string) {
    setNotice(message);
    setError("");
    setWorkbuddyAccounts(current => [account, ...current.filter(row => row.id !== account.id)]);
    onChanged?.();
  }

  async function unbindWorkBuddy(account: WorkBuddyAccountSummary) {
    if (busy) return;
    const accepted = await confirm(`解绑智能体邮箱 ${account.emailAddress} 并移除本站加密授权？`);
    if (!accepted || !alive.current || leaving) return;
    setActingId(account.id);
    setError("");
    setNotice("");
    try {
      await api(`/workbuddy/accounts/${account.id}`, "DELETE", undefined, headers);
      if (!alive.current) return;
      setWorkbuddyAccounts(current => current.filter(row => row.id !== account.id));
      setNotice(`已解绑 ${account.emailAddress}`);
      onChanged?.();
    } catch (failure) {
      if (alive.current) setError(`解绑邮箱失败：${errorMessage(failure)}`);
    } finally {
      if (alive.current) setActingId(null);
    }
  }

  async function testAccount(account: NormalAccount) {
    if (busy) return;
    setTestingId(account.id);
    setError("");
    setNotice("");
    try {
      const result = await api<{
        test: { inbox: { messages: number } };
        account: NormalAccount;
      }>(`/normal-accounts/${account.id}/test`, "POST", { expectedRevision: account.revision }, headers);
      if (!alive.current) return;
      handleBound({ ...result.account, smtp: account.smtp }, `连接正常：${account.emailAddress}（INBOX ${result.test.inbox.messages} 封）`);
    } catch (failure) {
      if (!alive.current) return;
      setError(`测试连接失败：${errorMessage(failure)}`);
      try {
        const refreshed = await api<{ account: NormalAccount }>(`/normal-accounts/${account.id}`, "GET", undefined, headers);
        if (alive.current && refreshed?.account) {
          setPage(current => current ? { ...current, items: current.items.map(row => row.id === account.id ? refreshed.account : row) } : current);
        }
      } catch {
        // Ignore follow-up read error; primary failure notice already shown.
      }
    } finally {
      if (alive.current) setTestingId(null);
    }
  }

  async function handleEnableSmtp(account: NormalAccount, endpoint: SmtpEndpointInfo) {
    if (busy) return;
    setEnablingSmtpId(account.id);
    setError("");
    setNotice("");
    try {
      const smtp = await enableAccountSmtp({
        userId,
        account,
        endpoint,
        reuseAccountCredential: account.authentication !== "google-oauth2",
      });
      if (!alive.current) return;
      handleBound({ ...account, smtp }, `已启用发信：${account.emailAddress}`);
    } catch (failure) {
      if (alive.current) setError(`启用发信失败：${errorMessage(failure)}`);
    } finally {
      if (alive.current) setEnablingSmtpId(null);
    }
  }

  async function disconnectGoogle(account: NormalAccount) {
    if (busy) return;
    const accepted = await confirm(
      `在 NeuroMail 断开 ${account.emailAddress} 的 Google 授权并停用同步？已同步副本保留；如需彻底撤销请到 Google 账号管理权限。`,
    );
    if (!accepted || !alive.current || leaving) return;
    const prev = pendingRowOp.current;
    const op: PendingRowOp = prev && prev.kind === "disconnect" && prev.accountId === account.id && prev.revision === account.revision
      ? prev
      : { kind: "disconnect", accountId: account.id, revision: account.revision, key: crypto.randomUUID() };
    pendingRowOp.current = op;
    setActingId(account.id);
    setError("");
    setNotice("");
    try {
      const result = await api<{ account?: NormalAccount }>(
        `/normal-accounts/${account.id}/oauth/google/disconnect`,
        "POST",
        { expectedRevision: account.revision },
        { ...headers, "idempotency-key": op.key },
      );
      if (!result?.account || result.account.id !== account.id) throw new ApiError(502, "google_oauth_response_invalid");
      if (!alive.current) return;
      pendingRowOp.current = null;
      handleBound(result.account, `已断开 ${account.emailAddress} 的 Google 授权`);
    } catch (failure) {
      if (!alive.current) return;
      if (failure instanceof ApiError && failure.status < 500 && ![408, 429].includes(failure.status)) {
        pendingRowOp.current = null;
      }
      setError(`断开授权失败：${errorMessage(failure)}`);
    } finally {
      if (alive.current) setActingId(null);
    }
  }

  async function unbindAccount(account: NormalAccount) {
    if (busy) return;
    const accepted = await confirm(
      `解绑外部邮箱 ${account.emailAddress} 并移除本站凭据？不会删除远端邮箱邮件，请另在服务商处撤销授权或应用密码。`,
    );
    if (!accepted || !alive.current || leaving) return;
    const prev = pendingRowOp.current;
    const op: PendingRowOp = prev && prev.kind === "unbind" && prev.accountId === account.id && prev.revision === account.revision
      ? prev
      : { kind: "unbind", accountId: account.id, revision: account.revision, key: crypto.randomUUID() };
    pendingRowOp.current = op;
    setActingId(account.id);
    setError("");
    setNotice("");
    try {
      const result = await api<{
        account?: NormalAccount;
        operation?: { accountId: string; revision: number; deleted: boolean };
      }>(
        `/normal-accounts/${account.id}`,
        "DELETE",
        { expectedRevision: account.revision },
        { ...headers, "idempotency-key": op.key },
      );
      verifyNormalAccountDeleteReceipt(result, account.id, account.revision);
      if (!alive.current) return;
      pendingRowOp.current = null;
      setNotice(`已解绑 ${account.emailAddress}`);
      setPage(current => current ? { ...current, items: current.items.filter(row => row.id !== account.id) } : current);
      onChanged?.();
    } catch (failure) {
      if (!alive.current) return;
      if (failure instanceof ApiError && failure.status < 500 && ![408, 429].includes(failure.status)) {
        pendingRowOp.current = null;
      }
      setError(`解绑邮箱失败：${errorMessage(failure)}`);
    } finally {
      if (alive.current) setActingId(null);
    }
  }

  return <Panel className="card security-settings external-bindings" aria-label="外部邮箱认证">
    <div className="card-header">
      <h2>外部邮箱认证</h2>
      <div className="row external-bindings-header-actions">
        <Button
          type="button"
          variant="primary"
          compact
          disabled={busy || !providers.some(item => item.endpoint || item.protocol === "workbuddy")}
          onClick={() => { setNotice(""); setModal({ providerId: firstAvailableId }); }}
        >
          绑定外部邮箱
        </Button>
      </div>
    </div>

    {error && <div className="external-bindings-error">
      <Notice role="alert" tone="danger">{error}</Notice>
      <Button type="button" variant="quiet" compact disabled={busy} onClick={() => void load()}>重试</Button>
    </div>}
    {notice && <Notice role="status" tone="info">{notice}</Notice>}

    {(accounts.length > 0 || workbuddyAccounts.length > 0) ? <>
      <ul className="bound-mail-list" aria-label="已绑定外部邮箱列表">
        {accounts.map(account => {
          const state = boundStatus(account);
          const icon = providerIconForAccount(account, endpoints);
          const isGoogleOAuth = account.authentication === "google-oauth2";
          const activeOAuth = isGoogleOAuth && account.credentialConfigured && account.enabled;
          const matchedProviderId = providerIdForAccount(account, providers);
          const canOpenModal = isGoogleOAuth ? !!googleProvider.endpoint : providers.some(p => p.id === matchedProviderId && p.endpoint);
          const smtpReady = isAccountSmtpReady(account);
          const imapHost = endpoints?.find(ep => ep.id === account.endpointId)?.hostname;
          const pairedSmtp = !smtpReady && account.enabled && account.credentialConfigured
            ? matchSmtpEndpointForAccount(account, smtpEndpoints, imapHost)
            : null;
          return <li key={account.id}>
            <div className="bound-mail-identity">
              <span className="bound-mail-icon" aria-hidden="true">
                <ExternalProviderIcon icon={icon} size={18} />
              </span>
              <div className="bound-mail-meta">
                <strong><bdi>{account.emailAddress}</bdi></strong>
                <small>
                  {account.displayName && account.displayName !== account.emailAddress ? `${account.displayName} · ` : ""}
                  {isGoogleOAuth ? "Google OAuth 2.0" : "应用密码 / IMAP"}
                  {account.inboxMessages !== null ? ` · INBOX ${account.inboxMessages} 封` : ""}
                </small>
              </div>
            </div>
            <div className="bound-mail-actions">
              <Badge tone={state.tone}>{state.label}</Badge>
              {smtpReady && <Badge tone="info">可发信</Badge>}
              {pairedSmtp && (
                <Button
                  type="button"
                  variant="secondary"
                  compact
                  disabled={busy}
                  onClick={() => void handleEnableSmtp(account, pairedSmtp)}
                >
                  {enablingSmtpId === account.id ? "启用中…" : "启用发信"}
                </Button>
              )}
              {account.enabled && account.credentialConfigured && (
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  disabled={busy}
                  onClick={() => void testAccount(account)}
                >
                  {testingId === account.id ? "测试中…" : "测试连接"}
                </Button>
              )}
              {canOpenModal && (
                <Button
                  type="button"
                  variant="secondary"
                  compact
                  disabled={busy}
                  onClick={() => { setNotice(""); setModal({ providerId: matchedProviderId, account }); }}
                >
                  {isGoogleOAuth ? (activeOAuth ? "重新授权" : "去授权") : "更新凭据"}
                </Button>
              )}
              {activeOAuth && (
                <Button
                  type="button"
                  variant="quiet"
                  compact
                  disabled={busy}
                  onClick={() => void disconnectGoogle(account)}
                >
                  断开授权
                </Button>
              )}
              <Button
                type="button"
                variant="danger"
                compact
                disabled={busy}
                onClick={() => void unbindAccount(account)}
              >
                解绑
              </Button>
            </div>
          </li>;
        })}
        {workbuddyAccounts.map(account => <li key={`wb:${account.id}`}>
          <div className="bound-mail-identity">
            <span className="bound-mail-icon" aria-hidden="true">
              <ExternalProviderIcon icon="workbuddy" size={18} />
            </span>
            <div className="bound-mail-meta">
              <strong><bdi>{account.emailAddress}</bdi></strong>
              <small>
                腾讯 Agent Mail · WorkBuddy
                {account.dailyQuota.hasQuota ? ` · 余 ${account.dailyQuota.remaining}/${account.dailyQuota.limit}` : ""}
              </small>
            </div>
          </div>
          <div className="bound-mail-actions">
            <Badge tone="success">已认证</Badge>
            <Button
              type="button"
              variant="danger"
              compact
              disabled={busy}
              onClick={() => void unbindWorkBuddy(account)}
            >
              解绑
            </Button>
          </div>
        </li>)}
      </ul>
      {page?.nextCursor && <div className="row">
        <Button type="button" variant="quiet" compact disabled={busy} onClick={() => void loadMore()}>
          加载更多
        </Button>
      </div>}
    </> : !error && (
      <p className="external-bindings-empty">{loading && !page ? "加载中…" : "暂无外部邮箱"}</p>
    )}

    {modal && <ExternalMailBindDialog
      key={`${modal.providerId}:${modal.account?.id ?? "new"}:${modal.account?.revision ?? 0}`}
      providers={providers}
      initialProviderId={modal.providerId}
      initialAccount={modal.account ?? null}
      accounts={accounts}
      smtpEndpoints={smtpEndpoints}
      userId={userId}
      leaving={leaving}
      onClose={() => setModal(null)}
      onBound={handleBound}
      onWorkBuddyBound={handleWorkBuddyBound}
    />}
  </Panel>;
}
