import { useConfirmation } from "./Confirmation";
import { Button, Notice } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { readAgentSenderAccount } from "./agent-sender-options";
import { openGoogleConsent } from "./google-oauth-return";

export function GmailPermissions() {
  return <>
    <p>IMAP/SMTP 需要完整 Gmail 权限，包括读取、撰写、发送、修改和永久删除邮件。不申请云盘或通讯录权限。发信需另行启用。</p>
    <p>本站加密保存授权凭据。同步后，邮件和附件会保存在服务器上，供聚合阅读与搜索。断开不会清除已同步的副本。</p>
    <div className="nm-links"><a href="/privacy" target="_blank" rel="noopener noreferrer">隐私政策</a>
      <a href="/terms" target="_blank" rel="noopener noreferrer">服务条款</a></div>
  </>;
}

interface Attempt { kind: "start" | "disconnect"; accountId: string; revision: number; key: string }
export function GoogleAuthorization<A extends Omit<NormalAccount, "deleted">>({ account, disabled, canAct, onBusy, onAccount, scope = "normal" }: {
  account: A; disabled: boolean; canAct(): boolean; onBusy(value: boolean): void; onAccount(value: A): void; scope?: "normal" | "agent";
}) {
  const [pending, setPending] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [status, setStatus] = useState("unknown");
  const [statusError, setStatusError] = useState(""), [statusRead, setStatusRead] = useState(0);
  const migrating = scope === "normal" && account.authentication === "password";
  const attempt = useRef<Attempt | null>(null), busy = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setError(""); setNotice(""); }, [account.id]);
  useEffect(() => {
    const controller = new AbortController(); setStatus("unknown"); setStatusError("");
    if (migrating) return;
    void api<{ state: string; accountRevision: number }>(`/${scope}-accounts/${account.id}/oauth/google/status`, "GET", undefined, undefined, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return;
        if (result?.accountRevision !== account.revision) {
          setStatusError("邮箱版本已变化，请刷新邮箱后再核对。"); return;
        }
        if (!["active", "reauthorize", "disconnected", "not_authorized"].includes(result.state)) {
          setStatusError("授权状态无效，请重试。"); return;
        }
        setStatus(result.state);
      })
      .catch(failure => { if (!controller.signal.aborted) setStatusError(errorMessage(failure)); });
    return () => controller.abort();
  }, [scope, account.id, account.revision, account.testError, migrating, statusRead]);
  async function run(kind: Attempt["kind"]) {
    if (busy.current || (!attempt.current && (disabled || !canAct()))) return;
    if (!attempt.current && kind === "disconnect" && !(await confirm("在 NeuroMail 断开并停用 IMAP/SMTP？已同步的副本仍可能可读。请另在 Google 账号撤销权限；如需清理副本，请到「账号安全」提交申请。"))) return;
    if (!alive.current || busy.current || !attempt.current && (disabled || !canAct())) return;
    const current = attempt.current ?? { kind, accountId: account.id, revision: account.revision, key: crypto.randomUUID() };
    attempt.current = current; busy.current = true; setPending(true); setError(""); setNotice(""); onBusy(true);
    try {
      const result = await api<{ authorizationUrl?: string; account?: A }>(`/${scope}-accounts/${current.accountId}/oauth/google/${current.kind}`,
        "POST", { expectedRevision: current.revision }, { "idempotency-key": current.key });
      if (!alive.current) return;
      if (current.kind === "start") {
        openGoogleConsent(result.authorizationUrl); return;
      }
      if (!result.account || result.account.id !== current.accountId) throw new ApiError(502, "google_oauth_response_invalid");
      if (scope === "agent") readAgentSenderAccount(result.account, current.accountId);
      attempt.current = null; setUncertain(false); onAccount(result.account); setNotice("已在 NeuroMail 断开；尚未撤销 Google 端权限");
    } catch (failure) {
      if (!alive.current) return;
      setError(errorMessage(failure));
      if (!uncertain && failure instanceof ApiError && ((failure.status < 500 && ![408, 429].includes(failure.status)) || failure.message === "google_oauth_unavailable")) { attempt.current = null; setUncertain(false); }
      else setUncertain(true);
    } finally {
      busy.current = false; if (alive.current) { setPending(false); onBusy(!!attempt.current); }
    }
  }
  const confirm = useConfirmation([scope, account.id, account.revision, disabled, pending]);
  return <section aria-label="Google 邮箱授权"><h3>Google 授权</h3>
    {migrating ? <p>选择同一 Gmail 地址完成授权后才替换旧凭据，已同步的邮件会保留。取消不会影响原连接。确认同步正常后，请在 Google 账号中撤销旧应用密码。</p>
      : <p>{({ active: "已保存 Google 授权", reauthorize: "需要重新授权", disconnected: "已断开", not_authorized: "尚未授权" }[status] ?? "授权状态待确认")}；无需提供 Google 密码</p>}
    {statusError && <div>
      <Notice role="alert" tone="danger">暂时无法读取授权状态：{statusError}</Notice>
      <Button variant="quiet" disabled={pending || uncertain} onClick={() => setStatusRead(value => value + 1)}>重试读取授权状态</Button>
    </div>}
    <GmailPermissions />
    <Button variant={migrating ? "primary" : "quiet"} disabled={disabled || pending || uncertain} onClick={() => void run("start")} wrap>{migrating ? "改用 Google 授权" : account.credentialConfigured ? "重新授权 Google" : "授权 Google 邮箱"}</Button>
    {!migrating && <Button variant="danger" disabled={disabled || pending || uncertain} onClick={() => void run("disconnect")} wrap>断开 Google 授权（仅本地）</Button>}
    <div className="nm-links">{migrating
      ? <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">管理 Google 应用专用密码 ↗</a>
      : <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">去 Google 撤销权限 ↗</a>}
      <a href="/privacy#removal" target="_blank" rel="noopener noreferrer">如何清理邮件副本</a></div>
    {uncertain && <Button disabled={pending} onClick={() => void run(attempt.current!.kind)} wrap>核对原授权操作</Button>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}{notice && <Notice role="status" tone="info">{notice}</Notice>}
  </section>;
}
