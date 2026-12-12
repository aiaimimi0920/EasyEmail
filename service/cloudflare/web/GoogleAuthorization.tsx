import { useConfirmation } from "./Confirmation";
import { Button, Notice } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { readAgentSenderAccount } from "./agent-sender-options";
import { openGoogleConsent } from "./google-oauth-return";

export function GmailPermissions() {
  return <p>仅授权 Gmail，可读取、发送、修改和永久删除邮件。不申请云盘或通讯录权限。发信需另行启用。</p>;
}

interface Attempt { kind: "start" | "disconnect"; accountId: string; revision: number; key: string }
export function GoogleAuthorization<A extends Omit<NormalAccount, "deleted">>({ account, disabled, canAct, onBusy, onAccount, scope = "normal" }: {
  account: A; disabled: boolean; canAct(): boolean; onBusy(value: boolean): void; onAccount(value: A): void; scope?: "normal" | "agent";
}) {
  const [pending, setPending] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [status, setStatus] = useState("unknown");
  const migrating = scope === "normal" && account.authentication === "password";
  const attempt = useRef<Attempt | null>(null), busy = useRef(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setError(""); setNotice(""); }, [account.id]);
  useEffect(() => {
    const controller = new AbortController(); setStatus("unknown");
    if (migrating) return;
    void api<{ state: string }>(`/${scope}-accounts/${account.id}/oauth/google/status`, "GET", undefined, undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setStatus(result.state); }).catch(() => {});
    return () => controller.abort();
  }, [scope, account.id, account.revision, account.testError, migrating]);
  async function run(kind: Attempt["kind"]) {
    if (busy.current || (!attempt.current && (disabled || !canAct()))) return;
    if (!attempt.current && kind === "disconnect" && !(await confirm("仅在 EasyEmail 断开授权并停用 IMAP/SMTP？如需撤销 Google 权限，请另到 Google 账号的第三方连接页面操作。"))) return;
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
      attempt.current = null; setUncertain(false); onAccount(result.account); setNotice("已在 EasyEmail 断开；尚未撤销 Google 端权限");
    } catch (failure) {
      if (!alive.current) return;
      setError(errorMessage(failure));
      if (!uncertain && failure instanceof ApiError && (failure.status < 500 || failure.message === "google_oauth_unavailable")) { attempt.current = null; setUncertain(false); }
      else setUncertain(true);
    } finally {
      busy.current = false; if (alive.current) { setPending(false); onBusy(!!attempt.current); }
    }
  }
  const confirm = useConfirmation([scope, account.id, account.revision, disabled, pending]);
  return <section aria-label="Google 邮箱授权"><h3>Google 授权</h3>
    {migrating ? <p>选择同一 Gmail 地址完成授权后才替换旧凭据，已同步的邮件会保留。取消不会影响原连接。确认同步正常后，请在 Google 账号中撤销旧应用密码。</p>
      : <p>{({ active: "已保存 Google 授权", reauthorize: "需要重新授权", disconnected: "已断开", not_authorized: "尚未授权" }[status] ?? "授权状态待确认")}；无需提供 Google 密码</p>}
    <GmailPermissions />
    <Button variant={migrating ? "primary" : "quiet"} disabled={disabled || pending || uncertain} onClick={() => void run("start")} wrap>{migrating ? "改用 Google 授权" : account.credentialConfigured ? "重新授权 Google" : "授权 Google 邮箱"}</Button>
    {!migrating && <Button variant="danger" disabled={disabled || pending || uncertain} onClick={() => void run("disconnect")} wrap>断开 Google 授权（仅本地）</Button>}
    {uncertain && <Button disabled={pending} onClick={() => void run(attempt.current!.kind)} wrap>核对原授权操作</Button>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}{notice && <Notice role="status" tone="info">{notice}</Notice>}
  </section>;
}
