import { Button, ButtonLink, IconButton } from "@neuro/ui";
import type { ReactNode } from "react";
import { BrandIcon } from "./BrandIcon";
import { accountDisplayName } from "./AccountIdentityBar";
import type { User } from "./api";

export function WorkbenchShell({
  user,
  naccount,
  view,
  inboxCount,
  taskCount,
  topTools,
  banner,
  onOpenCompose,
  onSelectInboxHome,
  onSelectTasksHome,
  onNavigate,
  leaving,
  children,
}: {
  user: User;
  naccount: boolean;
  view: string;
  inboxCount?: number;
  taskCount?: number;
  topTools?: ReactNode;
  banner?: ReactNode;
  onOpenCompose?: () => void;
  onSelectInboxHome: () => void;
  onSelectTasksHome: () => void;
  onNavigate: (view: string) => void;
  leaving: boolean;
  children: ReactNode;
}) {
  const title = view === "inbox" ? "聚合收件箱"
    : view === "tasks" ? "任务"
    : view === "settings" ? "设置"
    : view === "security" ? "账户"
    : "NMail";
  const name = accountDisplayName(user, naccount);
  const avatarLetter = Array.from(name)[0]?.toUpperCase() || "@";

  return (
    <main className="ee-workbench" data-view={view} inert={leaving} aria-busy={leaving}>
      <ButtonLink className="skip-link" href="#workspace-content" variant="primary">跳到工作区</ButtonLink>

      <header className="workbench-topbar">
        <div className="topbar-left">
          <Button
            type="button"
            variant="quiet"
            compact
            className="workbench-brand-btn"
            aria-label="NMail"
            title="NMail"
            onClick={onSelectInboxHome}
          >
            <BrandIcon size={22} />
            <strong className="workbench-brand-name">NMail</strong>
          </Button>

          <nav id="mail-navigation" className="topbar-seg" aria-label="邮件工作台">
            <Button
              type="button"
              variant="quiet"
              compact
              className="topbar-seg-btn"
              aria-current={view === "inbox" ? "page" : undefined}
              aria-pressed={view === "inbox"}
              onClick={onSelectInboxHome}
            >
              <span>收件箱</span>
              {typeof inboxCount === "number" && <span className="topbar-seg-cnt">{inboxCount}</span>}
            </Button>
            <Button
              type="button"
              variant="quiet"
              compact
              className="topbar-seg-btn"
              aria-current={view === "tasks" ? "page" : undefined}
              aria-pressed={view === "tasks"}
              onClick={onSelectTasksHome}
            >
              <span>任务</span>
              {typeof taskCount === "number" && <span className="topbar-seg-cnt">{taskCount}</span>}
            </Button>
          </nav>

          {topTools && (
            <>
              <span className="topbar-sep" aria-hidden="true" />
              <div className="topbar-tools">{topTools}</div>
            </>
          )}
        </div>

        <div className="topbar-right">
          {onOpenCompose && (view === "inbox" || view === "tasks") && (
            <Button
              type="button"
              variant="primary"
              compact
              className="topbar-compose-btn"
              aria-label="发信"
              onClick={onOpenCompose}
            >
              <svg viewBox="0 0 24 24" width="13.5" height="13.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
              </svg>
              <span>发信</span>
            </Button>
          )}

          <IconButton
            type="button"
            variant="quiet"
            compact
            className="topbar-util-btn"
            label="设置"
            title="设置"
            aria-current={view === "settings" ? "page" : undefined}
            aria-pressed={view === "settings"}
            onClick={() => onNavigate("settings")}
          >
            <svg viewBox="0 0 24 24" width="15.5" height="15.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </IconButton>

          <div className="workbench-account">
            <Button
              type="button"
              variant="quiet"
              compact
              className="account-trigger"
              aria-label="账户"
              title={name}
              aria-current={view === "security" ? "page" : undefined}
              aria-pressed={view === "security"}
              onClick={() => onNavigate("security")}
            >
              <span className="account-avatar" aria-hidden="true">{avatarLetter}</span>
            </Button>
          </div>
        </div>
      </header>

      <section className="workbench-board">
        {banner}
        {view === "security" && (
          <header className="workbench-heading">
            <h1 aria-label={`${title}工作区`}>{title}</h1>
          </header>
        )}
        <div id="workspace-content" className="workbench-content" tabIndex={-1}>
          {children}
        </div>
      </section>
    </main>
  );
}
