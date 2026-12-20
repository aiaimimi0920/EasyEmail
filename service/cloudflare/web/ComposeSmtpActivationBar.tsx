import { Button, Input, Notice, Select } from "@neuro/ui";
import { useEffect, useState } from "react";
import { errorMessage } from "./api";
import {
  compatibleSmtpEndpoints,
  enableAccountSmtp,
  matchSmtpEndpointForAccount,
  type SmtpConfigState,
  type SmtpEndpointInfo,
} from "./external-mail-smtp";
import type { NormalAccount } from "./normal-accounts";

export function ComposeSmtpActivationBar({
  userId,
  account,
  pendingAccounts,
  smtpEndpoints,
  loadingEndpoints,
  disabled,
  onActivated,
}: {
  userId?: string;
  account: NormalAccount;
  pendingAccounts: readonly NormalAccount[];
  smtpEndpoints: readonly SmtpEndpointInfo[];
  loadingEndpoints: boolean;
  disabled: boolean;
  onActivated: (activated: Array<{ accountId: string; smtp: SmtpConfigState }>) => void;
}) {
  const isOAuth = account.authentication === "google-oauth2";
  const paired = matchSmtpEndpointForAccount(account, smtpEndpoints);
  const compatible = compatibleSmtpEndpoints(isOAuth, smtpEndpoints);
  const [customEndpointId, setCustomEndpointId] = useState("");
  const [customPassword, setCustomPassword] = useState("");
  const [showCustomPassword, setShowCustomPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setCustomEndpointId(paired?.id ?? compatible[0]?.id ?? "");
    setCustomPassword("");
    setShowCustomPassword(false);
    setError("");
  }, [account.id, paired?.id, compatible.length]);

  const batchEligible = pendingAccounts.filter(item => matchSmtpEndpointForAccount(item, smtpEndpoints) !== null);
  const chosenEndpoint = paired && !showCustomPassword
    ? paired
    : (compatible.find(ep => ep.id === customEndpointId) ?? compatible[0] ?? null);
  const needsExplicitPassword = !isOAuth && (!paired || showCustomPassword);

  async function activateCurrent() {
    if (busy || !chosenEndpoint) return;
    if (needsExplicitPassword && !customPassword.trim()) {
      setError("请填写 SMTP 密码");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const smtp = await enableAccountSmtp({
        userId,
        account,
        endpoint: chosenEndpoint,
        password: needsExplicitPassword ? customPassword : undefined,
        reuseAccountCredential: !isOAuth && !needsExplicitPassword,
      });
      setCustomPassword("");
      onActivated([{ accountId: account.id, smtp }]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function activateAll() {
    if (busy || batchEligible.length === 0) return;
    setBusy(true);
    setError("");
    const activated: Array<{ accountId: string; smtp: SmtpConfigState }> = [];
    let firstError = "";
    try {
      for (const item of batchEligible) {
        const ep = matchSmtpEndpointForAccount(item, smtpEndpoints);
        if (!ep) continue;
        try {
          const smtp = await enableAccountSmtp({
            userId,
            account: item,
            endpoint: ep,
            reuseAccountCredential: item.authentication !== "google-oauth2",
          });
          activated.push({ accountId: item.id, smtp });
        } catch (failure) {
          if (!firstError) firstError = `${item.emailAddress}：${errorMessage(failure)}`;
        }
      }
      if (activated.length > 0) onActivated(activated);
      if (firstError) setError(firstError);
    } finally {
      setBusy(false);
    }
  }

  if (loadingEndpoints && smtpEndpoints.length === 0) {
    return <Notice role="status" tone="info">读取发信服务器配置…</Notice>;
  }

  if (compatible.length === 0) {
    return <Notice role="status" tone="warning">当前环境未配置可用的外部 SMTP 服务器</Notice>;
  }

  return (
    <div className="uc-smtp-bar" role="region" aria-label="启用外部邮箱发信">
      <div className="uc-smtp-row">
        <span className="uc-smtp-meta">
          {chosenEndpoint ? `SMTP ${chosenEndpoint.hostname}:${chosenEndpoint.port}` : account.emailAddress}
        </span>
        <div className="uc-smtp-acts">
          {!isOAuth && paired && (
            <Button
              type="button"
              variant="quiet"
              compact
              disabled={disabled || busy}
              onClick={() => { setShowCustomPassword(v => !v); setError(""); }}
            >
              {showCustomPassword ? "复用绑定凭据" : "单独填密码"}
            </Button>
          )}
          {batchEligible.length > 1 && !needsExplicitPassword && (
            <Button
              type="button"
              variant="quiet"
              compact
              disabled={disabled || busy}
              onClick={() => void activateAll()}
            >
              {busy ? "启用中…" : `全部启用发信 (${batchEligible.length})`}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            compact
            disabled={disabled || busy || !chosenEndpoint}
            onClick={() => void activateCurrent()}
          >
            {busy ? "启用中…" : "启用发信"}
          </Button>
        </div>
      </div>

      {needsExplicitPassword && (
        <div className="uc-smtp-custom">
          {compatible.length > 1 && (
            <Select
              compact
              aria-label="SMTP 服务器"
              value={chosenEndpoint?.id ?? ""}
              disabled={disabled || busy}
              onChange={e => setCustomEndpointId(e.target.value)}
            >
              {compatible.map(ep => (
                <option key={ep.id} value={ep.id}>{ep.label} ({ep.hostname}:{ep.port})</option>
              ))}
            </Select>
          )}
          <Input
            compact
            type="password"
            aria-label="SMTP 密码"
            autoComplete="new-password"
            placeholder="填写此邮箱的 SMTP 密码或授权码"
            value={customPassword}
            disabled={disabled || busy}
            onChange={e => { setCustomPassword(e.target.value); setError(""); }}
          />
        </div>
      )}

      {error && <Notice role="alert" tone="danger">{error}</Notice>}
    </div>
  );
}
