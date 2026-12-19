import { Badge, Button } from "@neuro/ui";
import type { User } from "./api";

export function accountDisplayName(user: User, naccount: boolean) {
  return naccount && /^na_[a-f0-9]{32}$/.test(user.username) ? `NAccount · ${user.username.slice(-4)}` : user.username;
}

export function AccountIdentityBar({ user, naccount, onSecurity, onLogout }: {
  user: User; naccount: boolean; onSecurity?: () => void; onLogout(): void;
}) {
  const name = accountDisplayName(user, naccount);
  return <section className="account-identity-bar" aria-label="当前登录身份">
    <div className="account-identity-person">
      <span className="account-vault-avatar" aria-hidden="true">{Array.from(name)[0]?.toUpperCase() || "@"}</span>
      <span className="account-vault-text">
        <strong><bdi>{name}</bdi></strong>
        <small>{naccount ? "通过 NAccount 登录" : "NeuroMail 平台账号"}</small>
        {naccount && name !== user.username && <small className="account-vault-id"><bdi>{user.username}</bdi></small>}
      </span>
      {user.isAdmin && <Badge tone="info">管理员</Badge>}
    </div>
    <div className="account-vault-actions">
      {onSecurity && <Button variant="quiet" compact onClick={onSecurity}>账户</Button>}
      <Button variant="quiet" compact onClick={onLogout}>退出登录</Button>
    </div>
  </section>;
}
