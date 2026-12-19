import { Button, Field, Input } from "@neuro/ui";
import { useState } from "react";
import { normalizeProviderAppSecret } from "../../base/src/domain/mail-provider-presets";
import type { NormalAccount } from "./normal-accounts";

export function GmailPasswordField({ disabled }: { disabled: boolean }) {
  return <>
    <Field label="Google 应用专用密码"><Input name="secret" type="password" autoComplete="new-password"
      required maxLength={32} disabled={disabled} placeholder="16 位应用专用密码（非登录密码）" /></Field>
    <div className="nm-links">
      <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">生成应用专用密码 ↗</a>
      <a href="/privacy" target="_blank" rel="noopener noreferrer">隐私政策</a>
    </div>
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
    <div className="row"><Button type="submit" disabled={disabled}>保存应用专用密码</Button>
      <Button type="button" variant="quiet" disabled={disabled} onClick={() => setEditing(false)}>取消</Button></div>
  </form>;
}
