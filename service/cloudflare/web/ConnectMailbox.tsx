import { Button, ButtonLink, Field, Input, Notice } from "@neuro/ui";
import { useState, type FormEvent } from "react";
import { detectMailProviderPreset, normalizeProviderAppSecret, type MailProviderPreset } from "../../base/src/domain/mail-provider-presets";
import type { ImapEndpoint, NormalAccount } from "./normal-accounts";
import { MailArtwork } from "./MailArtwork";

export interface MailConnection {
  accounts: NormalAccount[];
  endpoints: ImapEndpoint[] | null;
  locked: boolean;
  saving: boolean;
  uncertain: boolean;
  error: string;
  open(account: NormalAccount): void;
  manage(): void;
  manual(): void;
  save(body?: Record<string, unknown>): void;
  retry(): void;
}

function matchServer(endpoints: ImapEndpoint[], preset?: MailProviderPreset) {
  if (!preset?.defaultImapHost) return;
  const matches = endpoints.filter(row => row.hostname === preset.defaultImapHost && row.port === preset.defaultImapPort
    && (row.security ?? "tls") === preset.defaultImapSecurity);
  return matches.find(row => row.authentication === "google-oauth2") ?? matches.find(row => !row.authentication || row.authentication === "password");
}

export function ConnectProgress({ step }: { step: number }) {
  return <ol className="connect-progress" aria-label="添加邮箱进度">
    {["邮箱地址", "验证方式", "同步收件"].map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined}
      data-done={index < step}><span>{index < step ? "✓" : index + 1}</span>{label}</li>)}
  </ol>;
}

export function ConnectMailbox({ connection, home = false }: { connection: MailConnection; home?: boolean }) {
  const { accounts, endpoints, locked, saving, uncertain, error, open, manage, manual, save } = connection;
  const [address, setAddress] = useState(""), [checked, setChecked] = useState(false);
  const [workspace, setWorkspace] = useState(false), [invalid, setInvalid] = useState(false);
  const known = detectMailProviderPreset(address), gmail = detectMailProviderPreset("gmail.com");
  const preset = workspace ? gmail : known;
  const existing = accounts.find(row => row.emailAddress === address);
  const server = matchServer(endpoints ?? [], preset);
  const oauth = server?.authentication === "google-oauth2", google = preset?.id === "gmail";
  const ready = checked && !existing && server && preset;
  const supportsGoogle = !!matchServer(endpoints ?? [], gmail);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !server || !preset || !ready) return;
    const form = event.currentTarget;
    const password = normalizeProviderAppSecret(preset.id, String(new FormData(form).get("secret") ?? ""));
    if (!oauth && google && !/^[a-zA-Z0-9]{16}$/.test(password)) { setInvalid(true); return; }
    form.reset();
    save({ expectedRevision: 0, emailAddress: address, username: address, displayName: "", endpointId: server.id,
      enabled: !oauth, ...(!oauth && { password }) });
  }

  if (uncertain) return <div className="connect-mailbox">
    <Notice role="alert" tone="danger">保存结果尚未确认，请核对原请求，不要重复添加。{error}</Notice>
    <Button disabled={saving} onClick={() => save()}>核对原账号操作</Button>
  </div>;
  if (locked && !saving && home) return <div className="connect-mailbox">
    <p>普通邮箱有未完成的操作或未保存的修改。</p>
    <Button onClick={manage}>返回普通邮箱处理</Button>
  </div>;
  return <section className="connect-mailbox" aria-label="接入已有邮箱">
    <header>
      {home && !ready && <MailArtwork />}
      <h2>{ready ? `连接 ${preset.name}` : "接入已有邮箱"}</h2>
      {!ready && <p>{supportsGoogle ? "添加 Gmail 或 Google Workspace，" : "添加常用邮箱，"}在聚合收件箱统一阅读邮件。</p>}
    </header>
    <ConnectProgress step={ready ? 1 : 0} />
    {!ready ? <form key="address" onSubmit={event => {
      event.preventDefault();
      if (locked) return;
      setAddress(address.trim().toLowerCase()); setChecked(true);
    }}>
      <Field label="邮箱地址"><Input type="email" autoComplete="email" required maxLength={254} disabled={locked}
        placeholder={supportsGoogle ? "you@gmail.com" : "you@example.com"} value={address}
        onChange={event => { setAddress(event.target.value); setChecked(false); setWorkspace(false); }} /></Field>
      {checked && existing ? <>
        <Notice role="status" tone="info">这个邮箱已添加，可直接打开收件箱。</Notice>
        <Button type="button" disabled={locked} onClick={() => open(existing)}>打开已有邮箱</Button>
      </> : checked && !server ? <>
        <Notice role="alert" tone="danger">{known ? `本站暂未开放 ${known.name} 接入。` : "无法自动识别服务商。请核对地址，或选择你使用的邮箱服务。"}</Notice>
        {!known && supportsGoogle && <Button type="button" disabled={locked} onClick={() => setWorkspace(true)}>使用 Google Workspace</Button>}
      </> : <Button type="submit" variant="primary" disabled={locked}>下一步</Button>}
    </form> : <form key="credential" onSubmit={submit}>
      <div className="connect-identity"><bdi>{address}</bdi>
        <Button type="button" variant="quiet" disabled={locked} onClick={() => {
          setChecked(false); setWorkspace(false); setInvalid(false);
        }}>修改地址</Button>
      </div>
      {oauth ? <p>先保存邮箱地址，再前往 Google 授权。无需输入密码，授权前不会连接邮箱。</p> : <>
        {google ? <div className="connect-guide">
          <p>在 Google 账号中开启两步验证，创建名为 EasyEmail 的应用专用密码。部分组织账号不支持此功能。</p>
          <ButtonLink href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer" variant="quiet" wrap>前往 Google 生成应用专用密码 ↗</ButtonLink>
        </div> : <p>{preset.guideSummary} 收件服务器：{server.hostname}</p>}
        <Field label={google ? "Google 应用专用密码" : "应用密码或授权码"}><Input name="secret" type="password"
          autoComplete="new-password" maxLength={1024} required disabled={locked} aria-invalid={invalid}
          placeholder={google ? "粘贴 16 位密码，可带空格" : "使用服务商提供的专用密码"} onChange={() => setInvalid(false)} /></Field>
        {invalid && <Notice role="alert" tone="danger">请输入 16 位应用专用密码，可直接粘贴含空格的格式。</Notice>}
        <p>请勿输入网页登录密码。EasyEmail 会加密保存凭据，仅用于收件，不开启发信。</p>
      </>}
      <Button type="submit" variant="primary" disabled={locked}>{saving ? "保存中…" : oauth ? "继续授权" : "添加并继续"}</Button>
    </form>}
    {home && error && <Notice role="alert" tone="danger">{error}</Notice>}
    {!ready && endpoints?.some(row => row.hostname !== "imap.gmail.com") &&
      <Button variant="quiet" disabled={locked} onClick={manual}>手动配置其他 IMAP 邮箱</Button>}
  </section>;
}
