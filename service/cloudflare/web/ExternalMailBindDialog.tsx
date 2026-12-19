import { Badge, Button, Dialog, Field, Input, Notice } from "@neuro/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AgentMailBindPane } from "./AgentMailBindPane";
import { api, ApiError, errorMessage } from "./api";
import { ExternalMailCatalogRail } from "./ExternalMailCatalogRail";
import { ExternalProviderIcon } from "./ExternalMailIcons";
import { GmailPermissions } from "./GoogleAuthorization";
import { openGoogleConsent } from "./google-oauth-return";
import type { NormalAccount } from "./normal-accounts";
import {
  getProviderPanelSpec,
  validateExternalEmail,
} from "./external-mail-provider-specs";
import {
  endpointShortLabel,
  resolveProviderEndpoint,
  suggestProviderForEmail,
  verifyNormalAccountWriteReceipt,
  type ExternalMailProvider,
  type WorkBuddyAccountSummary,
} from "./external-mail-providers";

interface PendingWrite {
  id: string;
  key: string;
  expectedRevision: number;
  body: Record<string, unknown>;
}

export interface ExternalMailBindDialogProps {
  providers: readonly ExternalMailProvider[];
  initialProviderId: string;
  initialAccount?: NormalAccount | null;
  accounts: NormalAccount[];
  userId: string;
  leaving: boolean;
  onClose(): void;
  onBound(account: NormalAccount, message: string): void;
  onWorkBuddyBound?(account: WorkBuddyAccountSummary, message: string): void;
}

export function ExternalMailBindDialog({
  providers,
  initialProviderId,
  initialAccount = null,
  accounts,
  userId,
  leaving,
  onClose,
  onBound,
  onWorkBuddyBound,
}: ExternalMailBindDialogProps) {
  const formId = useId();
  const [selectedId, setSelectedId] = useState(initialProviderId);
  const [selectedEndpointId, setSelectedEndpointId] = useState<string | null>(
    initialAccount ? initialAccount.endpointId : null,
  );
  const [email, setEmail] = useState(initialAccount?.emailAddress ?? "");
  const [displayName, setDisplayName] = useState(initialAccount?.displayName ?? "");
  const [loginUsername, setLoginUsername] = useState(
    initialAccount && initialAccount.username !== initialAccount.emailAddress ? initialAccount.username : "",
  );
  const [usePassword, setUsePassword] = useState(
    Boolean(initialAccount && initialProviderId === "google-official" && initialAccount.authentication !== "google-oauth2"),
  );
  const [pending, setPending] = useState(false);
  const [agentPending, setAgentPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savedAccount, setSavedAccount] = useState<NormalAccount | null>(initialAccount);
  const writeOp = useRef<PendingWrite | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const provider = providers.find(item => item.id === selectedId) ?? providers[0]!;
  const headers = { "x-expected-user": userId };
  const activeEndpoint = resolveProviderEndpoint(provider, email, selectedEndpointId, usePassword);
  const isOAuth = activeEndpoint?.authentication === "google-oauth2";
  const usingGmailPassword = provider.id === "google-official" && !isOAuth;
  const spec = getProviderPanelSpec(provider.preset, activeEndpoint);
  const normalizedEmail = email.trim().toLowerCase();
  const existing = savedAccount
    ?? (normalizedEmail ? accounts.find(row => row.emailAddress.toLowerCase() === normalizedEmail) ?? null : null);
  const locked = pending || agentPending || leaving;
  const railLocked = locked || uncertain || !!savedAccount;
  const suggestedProvider = !savedAccount ? suggestProviderForEmail(email, providers, provider.id) : null;

  const canOAuthExisting = Boolean(
    existing && isOAuth
    && (existing.authentication === "google-oauth2" || existing.endpointId === provider.fallbackEndpoint?.id),
  );
  const canUpdateExistingPassword = Boolean(existing && !isOAuth);
  const mismatchedOAuthExisting = Boolean(existing && isOAuth && !canOAuthExisting);
  const editingWithCredential = Boolean(existing && !isOAuth && existing.credentialConfigured && existing.endpointId === activeEndpoint?.id);

  function selectProvider(next: ExternalMailProvider) {
    if (railLocked || next.id === selectedId) return;
    setSelectedId(next.id);
    setSelectedEndpointId(null);
    setUsePassword(false);
    setLoginUsername("");
    setError("");
    setNotice("");
  }

  async function startGoogleOAuth(target: NormalAccount) {
    if (busy.current || leaving) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const start = await api<{ authorizationUrl: string }>(
        `/normal-accounts/${target.id}/oauth/google/start`,
        "POST",
        { expectedRevision: target.revision },
        { ...headers, "idempotency-key": crypto.randomUUID() },
      );
      if (!alive.current) return;
      openGoogleConsent(start.authorizationUrl);
    } catch (failure) {
      if (!alive.current) return;
      setSavedAccount(target);
      setError(`地址已保存，发起 Google 授权失败：${errorMessage(failure)}`);
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }

  async function commitWrite(op: PendingWrite, isRecovery: boolean) {
    if (busy.current || leaving) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await api<{
        account: NormalAccount;
        operation: { accountId: string; revision: number; deleted: boolean };
      }>(`/normal-accounts/${op.id}`, "PUT", op.body, { ...headers, "idempotency-key": op.key });
      const account = verifyNormalAccountWriteReceipt(result, op.id, op.expectedRevision);
      if (!alive.current) return;
      writeOp.current = null;
      setUncertain(false);
      setSavedAccount(account);
      onBound(
        account,
        account.authentication === "google-oauth2"
          ? "已保存 Google 邮箱地址，等待授权完成"
          : op.expectedRevision > 0
            ? `已更新 ${account.emailAddress}`
            : `已绑定 ${account.emailAddress}`,
      );
      if (account.authentication === "google-oauth2") {
        // Never auto-open Google consent after an uncertain write recovery; leave an explicit button.
        if (isRecovery) {
          setRecovered(true);
          setNotice("原账号操作已确认，点击「授权 Google 邮箱」继续。");
          return;
        }
        try {
          const start = await api<{ authorizationUrl: string }>(
            `/normal-accounts/${account.id}/oauth/google/start`,
            "POST",
            { expectedRevision: account.revision },
            { ...headers, "idempotency-key": crypto.randomUUID() },
          );
          if (alive.current) openGoogleConsent(start.authorizationUrl);
        } catch (failure) {
          if (alive.current) setError(`地址已保存，请重新发起授权：${errorMessage(failure)}`);
        }
        return;
      }
      onClose();
    } catch (failure) {
      if (!alive.current) return;
      setError(errorMessage(failure));
      if (!uncertain && failure instanceof ApiError && failure.status < 500 && ![408, 429].includes(failure.status)) {
        writeOp.current = null;
        setUncertain(false);
      } else {
        writeOp.current = op;
        setUncertain(true);
      }
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || uncertain || !activeEndpoint || mismatchedOAuthExisting) return;
    if (existing && isOAuth) {
      void startGoogleOAuth(existing);
      return;
    }
    const cleanEmail = (existing?.emailAddress ?? email).trim().toLowerCase();
    const emailError = validateExternalEmail(cleanEmail);
    if (emailError) {
      setError(emailError);
      return;
    }

    const form = event.currentTarget;
    let password: string | undefined;
    if (!isOAuth) {
      const rawSecret = String(new FormData(form).get("secret") ?? "");
      const normalized = spec.normalizeSecret(rawSecret);
      if (normalized || !editingWithCredential) {
        const secretError = spec.validateSecret(normalized);
        if (secretError) {
          setError(secretError);
          return;
        }
        password = normalized;
      }
      form.reset();
    }

    const resolvedUsername = !isOAuth && spec.showUsernameField
      ? (loginUsername.trim() || cleanEmail)
      : existing?.username ?? cleanEmail;
    if (/[\x00-\x1f\x7f]/.test(resolvedUsername)) {
      setError("登录账号包含不支持的字符");
      return;
    }
    const expectedRevision = existing ? existing.revision : 0;
    const targetId = existing ? existing.id : crypto.randomUUID();
    const body: Record<string, unknown> = {
      expectedRevision,
      emailAddress: cleanEmail,
      username: resolvedUsername,
      displayName: isOAuth ? "" : displayName.trim(),
      endpointId: activeEndpoint.id,
      enabled: !isOAuth,
      ...(password !== undefined && { password }),
      ...(usingGmailPassword && password !== undefined && { gmailAppPassword: true }),
    };
    const nextOp: PendingWrite = { id: targetId, key: crypto.randomUUID(), expectedRevision, body };
    writeOp.current = nextOp;
    void commitWrite(nextOp, false);
  }

  const dialogTitle = initialAccount ? (isOAuth ? "外部邮箱授权" : "更新外部邮箱") : "绑定外部邮箱";
  const submitLabel = pending
    ? "连接中…"
    : isOAuth
      ? savedAccount
        ? savedAccount.credentialConfigured ? "重新授权 Google" : "授权 Google 邮箱"
        : canOAuthExisting ? "授权 Google 邮箱" : "前往 Google 授权"
      : canUpdateExistingPassword ? "保存凭据更新" : "确认绑定邮箱";

  const showVariantNodes = provider.id !== "google-official" && provider.variantEndpoints.length > 1;
  const activeBadge = isOAuth ? "OAuth 2.0" : usingGmailPassword ? "16 位应用密码" : provider.badge;

  return <Dialog
    title={dialogTitle}
    closeLabel="关闭"
    open
    busy={pending || agentPending}
    dismissOnOutside={!pending && !agentPending && !uncertain}
    onOpenChange={open => { if (!open && !pending && !agentPending) onClose(); }}
    className="ext-bind-dialog"
  >
    <div className="ext-bind-split">
      <ExternalMailCatalogRail
        providers={providers}
        selectedId={provider.id}
        disabled={railLocked}
        onSelect={selectProvider}
      />

      {provider.protocol !== "standard" ? (
        <AgentMailBindPane
          provider={provider}
          userId={userId}
          leaving={leaving}
          onPendingChange={setAgentPending}
          onClose={onClose}
          onWorkBuddyBound={(account, msg) => onWorkBuddyBound?.(account, msg)}
        />
      ) : (
      <div className="ext-bind-pane">
        <div className="ext-bind-scroll">
          <div className="ext-bind-provider-head">
            <span className="ext-bind-provider-icon" aria-hidden="true">
              <ExternalProviderIcon icon={provider.icon} size={18} />
            </span>
            <strong className="ext-bind-provider-name">{provider.title}</strong>
            <Badge tone={activeEndpoint ? "info" : "neutral"}>{activeBadge}</Badge>
          </div>

          {!activeEndpoint ? (
            <Notice role="status" tone="info">当前部署尚未配置该服务商接入</Notice>
          ) : uncertain && writeOp.current ? (
            <Notice role="alert" tone="danger">保存结果尚未确认，请核对原请求，勿重复提交。{error}</Notice>
          ) : (
            <form id={formId} key={`${provider.id}:${activeEndpoint.id}`} onSubmit={handleSubmit} className="ext-bind-sheet">
              {provider.id === "google-official" && provider.fallbackEndpoint && !savedAccount && (
                <div className="ext-inline-bar">
                  <span className="ext-inline-bar-prefix">方式</span>
                  <div className="ext-inline-mode-bar" role="group" aria-label="Google 认证方式">
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      disabled={locked}
                      aria-pressed={!usePassword}
                      className="ext-inline-mode-btn"
                      onClick={() => { setUsePassword(false); setError(""); setNotice(""); }}
                    >
                      OAuth 2.0
                    </Button>
                    <Button
                      type="button"
                      variant="quiet"
                      compact
                      disabled={locked}
                      aria-pressed={usePassword}
                      className="ext-inline-mode-btn"
                      onClick={() => { setUsePassword(true); setError(""); setNotice(""); }}
                    >
                      应用专用密码
                    </Button>
                  </div>
                </div>
              )}

              {showVariantNodes && (
                <div className="ext-inline-bar">
                  <span className="ext-inline-bar-prefix">节点</span>
                  <div className="ext-inline-mode-bar" role="group" aria-label="服务器节点">
                    {provider.variantEndpoints.map(ep => (
                      <Button
                        key={ep.id}
                        type="button"
                        variant="quiet"
                        compact
                        disabled={locked}
                        aria-pressed={activeEndpoint.id === ep.id}
                        className="ext-inline-mode-btn"
                        onClick={() => { setSelectedEndpointId(ep.id); setError(""); setNotice(""); }}
                      >
                        {endpointShortLabel(ep)}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              <div className="ext-capsule-row">
                <Field label="外部邮箱地址">
                  <Input
                    compact
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    disabled={locked || !!savedAccount}
                    placeholder={spec.emailPlaceholder}
                    value={email}
                    onChange={event => {
                      setEmail(event.target.value);
                      if (!savedAccount) setSelectedEndpointId(null);
                      setError("");
                      setNotice("");
                    }}
                  />
                </Field>
              </div>

              {suggestedProvider && (
                <div className="ext-domain-hint">
                  <span>检测到 {suggestedProvider.title}</span>
                  <Button
                    type="button"
                    variant="quiet"
                    compact
                    disabled={railLocked}
                    onClick={() => selectProvider(suggestedProvider)}
                  >
                    切换
                  </Button>
                </div>
              )}

              {!isOAuth && (
                <div className="ext-capsule-row">
                  <Field label="显示名称">
                    <Input
                      compact
                      maxLength={100}
                      disabled={locked}
                      placeholder="可选"
                      value={displayName}
                      onChange={event => setDisplayName(event.target.value)}
                    />
                  </Field>
                </div>
              )}

              {!isOAuth && spec.showUsernameField && (
                <div className="ext-capsule-row">
                  <Field label="登录账号">
                    <Input
                      compact
                      maxLength={255}
                      disabled={locked}
                      placeholder="默认与邮箱地址一致"
                      value={loginUsername}
                      onChange={event => setLoginUsername(event.target.value)}
                    />
                  </Field>
                </div>
              )}

              {mismatchedOAuthExisting && (
                <Notice role="status" tone="info">该邮箱已通过其他服务商绑定，请在左侧切换对应服务商更新凭据。</Notice>
              )}

              {canUpdateExistingPassword && !initialAccount && (
                <Notice role="status" tone="info">该邮箱已绑定，提交后将直接更新凭据。</Notice>
              )}

              {canOAuthExisting && existing && !recovered && (
                <Notice role="status" tone="info">
                  {existing.authentication === "google-oauth2"
                    ? existing.credentialConfigured ? "该邮箱已绑定，可重新授权。" : "该邮箱待授权，点击继续。"
                    : "完成 Google 授权后升级为 OAuth 2.0。"}
                </Notice>
              )}

              {isOAuth ? (
                <div className="ext-bind-track">
                  <GmailPermissions />
                </div>
              ) : (
                <>
                  <div className="ext-capsule-row">
                    <Field label={spec.secretLabel}>
                      <Input
                        compact
                        name="secret"
                        type="password"
                        autoComplete="new-password"
                        maxLength={spec.secretMaxLength}
                        required={!editingWithCredential}
                        disabled={locked}
                        placeholder={editingWithCredential ? "留空则保留当前凭据" : spec.secretPlaceholder}
                      />
                    </Field>
                  </div>
                  <div className="ext-server-strip">
                    <span>IMAP</span>
                    <code>{activeEndpoint.hostname}:{activeEndpoint.port}</code>
                    <span className="ext-server-meta">
                      {(activeEndpoint.security ?? "tls").toUpperCase()}
                      {spec.protocolTag ? ` · ${spec.protocolTag}` : ""}
                    </span>
                    {spec.consoleUrl && spec.consoleLabel && (
                      <a href={spec.consoleUrl} target="_blank" rel="noopener noreferrer">
                        {spec.consoleLabel}
                      </a>
                    )}
                  </div>
                </>
              )}
            </form>
          )}
        </div>

        <footer className="ext-bind-footer">
          <div className="ext-bind-footer-status">
            {error && !uncertain && <Notice role="alert" tone="danger">{error}</Notice>}
            {notice && <Notice role="status" tone="info">{notice}</Notice>}
          </div>
          <Button type="button" variant="quiet" compact disabled={locked} onClick={onClose}>
            取消
          </Button>
          {uncertain && writeOp.current ? (
            <Button
              type="button"
              variant="primary"
              compact
              disabled={locked}
              onClick={() => writeOp.current && void commitWrite(writeOp.current, true)}
            >
              核对原账号操作
            </Button>
          ) : (
            <Button
              type="submit"
              form={formId}
              variant="primary"
              compact
              disabled={locked || !activeEndpoint || mismatchedOAuthExisting}
            >
              {submitLabel}
            </Button>
          )}
        </footer>
      </div>
      )}
    </div>
  </Dialog>;
}
