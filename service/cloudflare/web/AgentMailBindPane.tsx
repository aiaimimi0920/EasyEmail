import { Badge, Button, ButtonLink, Notice } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import { ExternalProviderIcon } from "./ExternalMailIcons";
import type { ExternalMailProvider, WorkBuddyAccountSummary } from "./external-mail-providers";

export function AgentMailBindPane({
  provider,
  userId,
  leaving,
  onPendingChange,
  onClose,
  onWorkBuddyBound,
}: {
  provider: ExternalMailProvider;
  userId: string;
  leaving: boolean;
  onPendingChange(busy: boolean): void;
  onClose(): void;
  onWorkBuddyBound(account: WorkBuddyAccountSummary, message: string): void;
}) {
  const [authSession, setAuthSession] = useState<{ state: string; authUrl: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const alive = useRef(true);
  const headers = { "x-expected-user": userId };

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    setAuthSession(null);
    setError("");
    setNotice("");
  }, [provider.id]);

  useEffect(() => {
    onPendingChange(pending);
    return () => onPendingChange(false);
  }, [pending, onPendingChange]);

  const locked = pending || leaving;

  async function startWorkBuddyAuth() {
    if (locked) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ auth: { state: string; authUrl: string } }>(
        "/workbuddy/auth/start",
        "POST",
        {},
        headers,
      );
      if (!alive.current) return;
      setAuthSession(res.auth);
      setNotice("授权会话已就绪，打开官方授权页登录后点击「检查授权结果」。");
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure));
    } finally {
      if (alive.current) setPending(false);
    }
  }

  async function pollWorkBuddyAuth() {
    if (locked || !authSession) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ stage: string; account?: WorkBuddyAccountSummary }>(
        "/workbuddy/auth/poll",
        "POST",
        { state: authSession.state },
        headers,
      );
      if (!alive.current) return;
      if (res.stage === "authorized" && res.account) {
        setAuthSession(null);
        onWorkBuddyBound(res.account, `已绑定智能体邮箱 ${res.account.emailAddress}`);
        onClose();
      } else {
        setNotice("尚未完成官方授权，请在授权页确认后重试。");
      }
    } catch (failure) {
      if (alive.current) setError(errorMessage(failure));
    } finally {
      if (alive.current) setPending(false);
    }
  }

  const isWorkBuddy = provider.protocol === "workbuddy";
  const isClawEmail = provider.protocol === "clawemail";

  return <div className="ext-bind-pane">
    <div className="ext-bind-scroll">
      <div className="ext-bind-provider-head">
        <span className="ext-bind-provider-icon" aria-hidden="true">
          <ExternalProviderIcon icon={provider.icon} size={18} />
        </span>
        <strong className="ext-bind-provider-name">{provider.title}</strong>
        <Badge tone={isWorkBuddy ? "info" : "neutral"}>{provider.badge}</Badge>
      </div>

      {isWorkBuddy ? (
        <div className="ext-bind-sheet">
          <div className="ext-server-strip">
            <span>PROTOCOL</span>
            <code>HTTPS REST · 浏览器授权</code>
            <span className="ext-server-meta">@agent.qq.com</span>
            <a href="https://www.workbuddy.cn" target="_blank" rel="noopener noreferrer">WorkBuddy 官网 ↗</a>
          </div>
          {provider.workbuddyAccounts.length > 0 && (
            <Notice role="status" tone="info">
              已绑定 {provider.workbuddyAccounts.length} 个 WorkBuddy 智能体邮箱
            </Notice>
          )}
          {authSession && (
            <div className="ext-bind-track">
              <div className="row">
                <ButtonLink href={authSession.authUrl} target="_blank" rel="noopener noreferrer" variant="primary" compact>
                  打开官方授权页 ↗
                </ButtonLink>
                <Button type="button" variant="secondary" compact disabled={locked} onClick={() => void pollWorkBuddyAuth()}>
                  检查授权结果
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : isClawEmail ? (
        <div className="ext-bind-sheet">
          <div className="ext-server-strip">
            <span>PROTOCOL</span>
            <code>Open API · mail-cli</code>
            <span className="ext-server-meta">@claw.163.com</span>
            <a href="https://claw.163.com" target="_blank" rel="noopener noreferrer">访问 claw.163.com ↗</a>
          </div>
          <Notice role="status" tone="info">
            网易 ClawEmail (@claw.163.com) 通过官方 Open API 与 mail-cli 驱动，暂未开放公共 IMAP 直连。
          </Notice>
        </div>
      ) : (
        <div className="ext-bind-sheet">
          <div className="ext-server-strip">
            <span>PROTOCOL</span>
            <code>Noise XX · Protobuf WSS</code>
            <span className="ext-server-meta">@muse.ai</span>
            <a href="https://www.muse.ai" target="_blank" rel="noopener noreferrer">访问 muse.ai ↗</a>
          </div>
          <Notice role="status" tone="info">
            Meta Muse Mail (@muse.ai) 采用本机内存加密只读通道，请在 EasyEmail 桌面客户端中连接。
          </Notice>
        </div>
      )}
    </div>

    <footer className="ext-bind-footer">
      <div className="ext-bind-footer-status">
        {error && <Notice role="alert" tone="danger">{error}</Notice>}
        {notice && <Notice role="status" tone="info">{notice}</Notice>}
      </div>
      <Button type="button" variant="quiet" compact disabled={locked} onClick={onClose}>
        {isWorkBuddy ? "取消" : "关闭"}
      </Button>
      {isWorkBuddy && (
        <Button
          type="button"
          variant="primary"
          compact
          disabled={locked}
          onClick={() => void (authSession ? pollWorkBuddyAuth() : startWorkBuddyAuth())}
        >
          {pending ? "连接中…" : authSession ? "检查授权结果" : "发起 WorkBuddy 授权"}
        </Button>
      )}
    </footer>
  </div>;
}
