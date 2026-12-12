import { Button, Field, Input, Notice, Panel } from "@neuro/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";

interface Settings { available: boolean; locked: boolean; configured: boolean; revision: number; redirectUri: string }
const path = "/admin/google-mail";

export function GoogleMailSettings() {
  const [settings, setSettings] = useState<Settings | null>(null), [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [draft, setDraft] = useState(0), busy = useRef(false), alive = useRef(false);
  const confirm = useConfirmation([editing, settings, draft]);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    void api<Settings>(path, "GET", undefined, undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setSettings(result);
    }).catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => { alive.current = false; controller.abort(); };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (busy.current || !editing || !settings || settings.locked) return;
    if (settings.configured && !await confirm("替换客户端后，所有使用该客户端的 Gmail 邮箱都需要重新授权。确认替换？")) return;
    if (!alive.current || !form.isConnected || busy.current) return;
    const fields = new FormData(form);
    busy.current = true; setPending(true); setError(""); setNotice(""); form.reset();
    try {
      const result = await api<{ configured: boolean; revision: number }>(path, "PUT", {
        expectedRevision: settings.revision, clientId: String(fields.get("clientId")).trim(), clientSecret: String(fields.get("clientSecret")).trim(),
      });
      if (!result.configured || result.revision !== settings.revision + 1) throw new Error("invalid_google_mail_client_result");
      if (!alive.current) return;
      setSettings({ ...settings, revision: result.revision, configured: true }); setEditing(false);
      setNotice("客户端已加密保存。请在「我的邮箱」发起 Google 授权以验证连接。");
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure) + "。若保存结果不确定，请刷新页面核对版本。");
    } finally { busy.current = false; if (alive.current) setPending(false); }
  }

  if (!settings?.available) return error ? <Notice role="alert" tone="danger">{error}</Notice> : null;
  return <Panel className="card" aria-label="Gmail 接入">
    <h3>Gmail 接入</h3>
    <p>{settings.locked ? "客户端由部署环境管理" : settings.configured ? `已配置 · 版本 ${settings.revision}` : "待配置 Google OAuth 2.0 网页应用"}</p>
    {!settings.locked && !editing && <Button variant="quiet" onClick={() => { setEditing(true); setNotice(""); }}>
      {settings.configured ? "替换 Gmail 客户端" : "配置 Gmail 授权"}</Button>}
    {editing && <form onSubmit={event => void save(event)} onChange={() => setDraft(value => value + 1)} autoComplete="off">
      <p>在 Google Cloud 启用 Gmail API，只添加 <code>https://mail.google.com/</code> 权限。</p>
      <p>已获授权的重定向 URI：<code>{settings.redirectUri}</code></p>
      <Field label="Google 客户端 ID"><Input name="clientId" required maxLength={290} disabled={pending}
        placeholder="…apps.googleusercontent.com" autoComplete="off" /></Field>
      <Field label="Google 客户端密钥"><Input name="clientSecret" type="password" autoComplete="new-password" required
        maxLength={256} disabled={pending} placeholder="仅限 Google Cloud 客户端密钥，不是邮箱密码" /></Field>
      <div className="row"><Button variant="primary" type="submit" disabled={pending}>{pending ? "保存中…" : "保存 Gmail 客户端"}</Button>
        <Button type="button" disabled={pending} variant="quiet" onClick={() => { setEditing(false); setError(""); }}>取消</Button></div>
    </form>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {notice && <Notice role="status" tone="info">{notice}</Notice>}
  </Panel>;
}
