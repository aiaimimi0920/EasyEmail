import { Button, Field, Input } from "@neuro/ui";
import { useState } from "react";
import { normalizeProviderAppSecret } from "../../base/src/domain/mail-provider-presets";
import type { NormalAccount } from "./normal-accounts";

export function GmailPasswordField({ disabled }: { disabled: boolean }) {
  return <>
    <p>仅在无法使用 Google 授权时选用。开启两步验证后，生成名为 NeuroMail 的应用专用密码。部分账号不支持此方式。</p>
    <div className="nm-links">
      <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">生成或撤销应用专用密码 ↗</a>
      <a href="/privacy" target="_blank" rel="noopener noreferrer">隐私政策</a>
    </div>
    <Field label="Google 应用专用密码"><Input name="secret" type="password" autoComplete="new-password"
      required maxLength={32} disabled={disabled} placeholder="16 位，可带空格" /></Field>
    <p>不要输入 Google 登录密码。此凭据不像 OAuth 那样限定权限范围。NeuroMail 加密保存它，用于 Gmail 收件；发信需另行配置。</p>
  </>;
}

export function GmailPasswordChange({ account, endpointId, disabled, save }: {
  account: NormalAccount; endpointId: string; disabled: boolean; save(body: Record<string, unknown>): void;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing) return <Button variant="quiet" disabled={disabled} onClick={() => setEditing(true)} wrap>
    {account.authentication === "password" ? "更新应用专用密码" : "改用应用专用密码"}
  </Button>;
  return <form className="connect-guide" onSubmit={event => {
    event.preventDefault();
    if (disabled) return;
    const form = event.currentTarget;
    const password = normalizeProviderAppSecret("gmail", String(new FormData(form).get("secret") ?? ""));
    form.reset();
    save({ expectedRevision: account.revision, emailAddress: account.emailAddress, displayName: account.displayName,
      endpointId, username: account.emailAddress, password, gmailAppPassword: true, enabled: true });
  }}>
    <GmailPasswordField disabled={disabled} />
    <p>保存后将启用此邮箱的收件。已配置的 SMTP 发信需要重新确认。</p>
    <div className="row"><Button type="submit" disabled={disabled}>保存应用专用密码</Button>
      <Button type="button" variant="quiet" disabled={disabled} onClick={() => setEditing(false)}>取消</Button></div>
  </form>;
}
