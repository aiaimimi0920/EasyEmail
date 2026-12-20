import { Button, ButtonLink, IconButton, NavigationItem } from "@neuro/ui";
import { useEffect, useState, type ReactNode } from "react";
import { RailIcon } from "../../../apps/desktop/src/components/AppIcons";
import { BrandIcon } from "./BrandIcon";
import { accountDisplayName } from "./AccountIdentityBar";
import type { User } from "./api";

function useCompactRail() {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 900px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 900px)");
    const sync = () => setCompact(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return compact;
}

export function WorkbenchShell({
  user,
  naccount,
  view,
  onSelectInboxHome,
  onSelectAgentHome,
  drawerOpen,
  onDrawerOpenChange,
  sidebarNav,
  onNavigate,
  leaving,
  children,
}: {
  leaving: boolean;
  onSelectInboxHome: () => void;
  onSelectAgentHome: () => void;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  sidebarNav: ReactNode;
  user: User;
  naccount: boolean;
  view: string;
  onNavigate: (view: string) => void;
  children: ReactNode;
}) {
  const compactRail = useCompactRail();
  const title = view === "inbox" ? "聚合收件箱"
    : view === "agent" ? "Agent"
    : view === "settings" ? "设置"
    : view === "security" ? "账户"
    : "NeuroMail";
  const name = accountDisplayName(user, naccount);
  const avatarLetter = Array.from(name)[0]?.toUpperCase() || "@";

  function navigate(id: string) {
    onDrawerOpenChange(false);
    onNavigate(id);
  }

  return (
    <main className="ee-workbench" data-view={view} inert={leaving} aria-busy={leaving}>
      <ButtonLink className="skip-link" href="#workspace-content" variant="primary">跳到工作区</ButtonLink>

      {drawerOpen && (
        <div className="inbox-drawer-backdrop" aria-hidden="true" onClick={() => onDrawerOpenChange(false)} />
      )}

      <aside className="workbench-rail" data-drawer-open={drawerOpen ? "true" : "false"}>
        <div className="workbench-brand">
          <IconButton
            type="button"
            variant="quiet"
            compact
            className="rail-drawer-toggle"
            label="展开邮箱列表"
            onClick={() => onDrawerOpenChange(true)}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </IconButton>
          <div className="workbench-brand-id" title="NeuroMail">
            <BrandIcon />
            <strong className="workbench-brand-name">邮件</strong>
          </div>
        </div>

        <nav id="mail-navigation" className="workbench-rail-nav" aria-label="邮件工作台">
          {compactRail && !drawerOpen && (
            <>
              <NavigationItem
                type="button"
                active={view === "inbox"}
                className="rail-mobile-inbox"
                aria-label="聚合收件箱"
                aria-pressed={view === "inbox"}
                onClick={() => { onDrawerOpenChange(false); onSelectInboxHome(); }}
              >
                收件箱
              </NavigationItem>
              <NavigationItem
                type="button"
                active={view === "agent"}
                className="rail-mobile-inbox"
                aria-label="全部任务"
                aria-pressed={view === "agent"}
                onClick={() => { onDrawerOpenChange(false); onSelectAgentHome(); }}
              >
                Agent
              </NavigationItem>
            </>
          )}

          <div className="rail-drawer-panel" data-open={drawerOpen ? "true" : "false"} hidden={compactRail && !drawerOpen}>
            <div className="rail-drawer-head">
              <div className="workbench-brand-id">
                <BrandIcon />
                <strong className="workbench-brand-name">邮件</strong>
              </div>
              <IconButton
                type="button"
                variant="quiet"
                compact
                label="关闭邮箱列表"
                onClick={() => onDrawerOpenChange(false)}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </IconButton>
            </div>
            {(!compactRail || drawerOpen) && sidebarNav}
          </div>

          <div className="rail-footer-stack">
            <NavigationItem
              type="button"
              className="rail-footer-item rail-footer-settings"
              active={view === "settings"}
              aria-label="设置"
              title="设置"
              onClick={() => navigate("settings")}
            >
              <span className="rail-footer-icon" aria-hidden="true"><RailIcon kind="setup" /></span>
              <span className="rail-footer-label">设置</span>
            </NavigationItem>
          </div>
        </nav>

        <div className="workbench-account">
          <Button
            type="button"
            className="account-trigger"
            variant="quiet"
            compact
            aria-label="账户"
            title={name}
            aria-current={view === "security" ? "page" : undefined}
            aria-pressed={view === "security"}
            onClick={() => navigate("security")}
          >
            <span className="account-avatar" aria-hidden="true">{avatarLetter}</span>
            <span className="account-trigger-name" aria-hidden="true">{name}</span>
          </Button>
        </div>
      </aside>

      <section className="workbench-board">
        {view !== "inbox" && view !== "settings" && view !== "agent" && (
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
