import { Button, Field, Input, Notice, Panel } from '@neuro/ui';
import { useState, type FormEvent } from "react";
import { api, errorMessage, verifyLogin, type User } from "./api";
import { sessionRetired } from "./session-transport";
import { BrandIcon } from './BrandIcon';
import { MailArtwork } from "./MailArtwork";
import { SenderMark } from "./SenderMark";
import { startNaccountLogin, type AuthConfig, type NaccountAuthConfig } from "./naccount-auth";

export function Authentication({ authConfig, onAuthenticated }: { authConfig: AuthConfig; onAuthenticated: (user: User) => void }) {
  const [registering, setRegistering] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function launchNaccount(config: NaccountAuthConfig) {
    setPending(true);
    setError("");
    try {
      await startNaccountLogin(config);
    } catch (failure) {
      setError(errorMessage(failure));
      setPending(false);
    }
  }

  if (authConfig.mode === "naccount") {
    return <div className="nm-home">
      <header><span><BrandIcon size={28} />NeuroMail</span><a href="/about">了解产品 <span aria-hidden="true">↗</span></a></header>
      <div className="nm-intro">
        <section className="auth naccount-signin">
          <h1>多个邮箱，<br />一个<span>收件箱</span>。</h1>
          <p>集中收发、搜索 Gmail 和常用邮箱的邮件</p>
          {error && <Notice role="alert" tone="danger">{error}</Notice>}
          <Button type="button" disabled={pending} onClick={() => void launchNaccount(authConfig)} variant="primary" wrap>
            {pending ? "正在跳转 NAccount…" : "使用 NAccount 登录"}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 12h16m-7-7 7 7-7 7" />
            </svg>
          </Button>
        </section>
        <section className="nm-inbox" aria-label="聚合收件箱示例">
          <MailArtwork />
          <div className="nm-inbox-title">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 13 6 4h12l4 9v7H2zM2 13h6l2 3h4l2-3h6" />
            </svg>
            <strong>聚合收件箱</strong><small>示例</small>
          </div>
          <ul>
            {([
              ["林知夏", "周五的设计评审", "新一版界面已经整理好了，下午一起看看？", "10:24"],
              ["山野手记", "周末来信 · 第 32 期", "沿着河岸，去看冬天的第一场雪。", "09:16"],
              ["陈宇", "回复：下周行程", "没问题，我们周一上午见。", "昨天"],
            ] as const).map(([sender, subject, excerpt, time], index) => (
              <li key={sender} data-unread={index === 0}>
                <SenderMark name={sender} unread={index === 0} />
                <div className="nm-example-copy">
                  <div><b>{sender}</b><time>{time}</time></div>
                  <strong>{subject}</strong><small>{excerpt}</small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <footer><span>NeuroMail</span><a href="/privacy">隐私政策</a><a href="/terms">服务条款</a><a href="mailto:support@aiaimimi.com">联系支持</a></footer>
    </div>;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError("");
    try {
      const login = await api<{ user: User }>(`/auth/${registering ? "register" : "login"}`, "POST", {
        username: data.get("username"), password: data.get("password"), invite: data.get("invite"),
      });
      form.reset();
      if (sessionRetired()) { window.location.reload(); return; }
      onAuthenticated(await verifyLogin(login.user));
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setPending(false); }
  }

  return <Panel className="card auth">
    <BrandIcon />
    <h1>NeuroMail</h1>
    <h2>{registering ? "注册" : "登录"}</h2>
    <form onSubmit={submit}>
      <Field label="用户名"><Input name="username" autoComplete="username" minLength={3} maxLength={64} required disabled={pending} /></Field>
      <Field label="密码"><Input name="password" type="password" autoComplete={registering ? "new-password" : "current-password"} minLength={registering ? 15 : 1} maxLength={128} required disabled={pending} /></Field>
      {registering && <Field label="邀请口令"><Input name="invite" type="password" autoComplete="off" maxLength={256} required disabled={pending} /></Field>}
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      <Button type="submit" disabled={pending} variant="primary" wrap>{pending ? "处理中…" : registering ? "注册" : "登录"}</Button>
    </form>
    <Button disabled={pending} onClick={() => { setRegistering(!registering); setError(""); }} variant="quiet" wrap>
      {registering ? "返回登录" : "使用邀请口令注册"}
    </Button>
  </Panel>;
}
