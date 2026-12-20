import { Button, ButtonLink, Dialog, Icon, IconButton, NavigationItem } from "@neuro/ui";
import { useEffect, useState, type ReactNode } from "react";
import { RailIcon } from "../../../apps/desktop/src/components/AppIcons";
import { BrandIcon } from "./BrandIcon";
import { AccountIdentityBar, accountDisplayName } from "./AccountIdentityBar";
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

const menus = [
  { title: "邮件", items: [
    { id: "contacts", label: "联系人", icon: "grid" },
    { id: "subscriptions", label: "订阅邮件", icon: "newsletters" },
    { id: "rules", label: "收件规则", icon: "queue" },
  ] },
  { title: "设置", items: [
    { id: "normal", label: "普通邮箱", icon: "all-mail" },
    { id: "ai-settings", label: "AI 与翻译设置", icon: "setup" },
    { id: "keys", label: "API Key", icon: "setup" },
    { id: "security", label: "账户", icon: "setup" },
    { id: "admin", label: "平台管理", icon: "grid" },
  ] },
  { title: "自动化", items: [
    { id: "agent-tasks", label: "Agent 任务", icon: "queue" },
    { id: "agent-threads", label: "Agent 线程", icon: "drafts" },
    { id: "agents", label: "Agent 服务", icon: "agent" },
    { id: "agent-accounts", label: "Agent 邮箱", icon: "mail" },
    { id: "workbuddy", label: "WorkBuddy 邮箱", icon: "agent" },
  ] },
] as const;

const symbols: Record<string, string> = {
  contacts: "M6 4H4v16h16V4H6zm-3 4h3m-3 4h3m-3 4h3 M16 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0zm-8 7c1-4 9-4 10 0",
  rules: "M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11 M8 4h4v4H8z M13 10h4v4h-4z M6 16h4v4H6z",
  "agent-threads": "M3 4h14v11H9l-5 4v-4H3z M20 9h1v10h-2v2l-4-2h-4 M7 8h6m-6 3h4",
  "ai-settings": "M10 3c1 6 2 7 8 8-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-8z M19 2v5m-2.5-2.5h5M19 16v5m-2.5-2.5h5",
  keys: "M15 13a6 6 0 1 0-5-5L2 16v5h5v-3h3v-3l2-2z M16 7h.1",
  security: "M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5z M8.5 12l2.5 2.5 5-6",
  workbuddy: "M3 7h18v13H3z M8 7V4h8v3 M3 11q9 5 18 0 M12 12v4",
};

type Entry = (typeof menus)[number]["items"][number];

function EntryIcon({ item }: { item: Entry }) {
  return symbols[item.id] ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d={symbols[item.id]} /></svg>
    : <RailIcon kind={item.icon} />;
}

export function WorkbenchShell({
  user,
  naccount,
  view,
  composeOpen,
  onComposeOpen,
  onOpenCreate,
  onSelectInboxHome,
  hasUnresolvedCreation,
  drawerOpen,
  onDrawerOpenChange,
  sidebarNav,
  onNavigate,
  onLogout,
  leaving,
  children,
}: {
  leaving: boolean;
  composeOpen: boolean;
  onComposeOpen: () => void;
  onOpenCreate: () => void;
  onSelectInboxHome: () => void;
  hasUnresolvedCreation: boolean;
  drawerOpen: boolean;
  onDrawerOpenChange: (open: boolean) => void;
  sidebarNav: ReactNode;
  user: User;
  naccount: boolean;
  view: string;
  onNavigate: (view: string) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [more, setMore] = useState(false);
  const compactRail = useCompactRail();
  const group = menus.find(menu => menu.items.some(item => item.id === view));
  const moreActive = !!group && view !== "security";
  const current = group?.items.find(item => item.id === view);
  const title = view === "inbox" ? "聚合收件箱" : current?.label ?? "NeuroMail";
  const name = accountDisplayName(user, naccount);
  const avatarLetter = Array.from(name)[0]?.toUpperCase() || "@";

  function navigate(id: string) {
    setMore(false);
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
          <Button
            type="button"
            variant="secondary"
            compact
            className="inbox-create-btn"
            aria-label="创建邮箱"
            onClick={() => { onDrawerOpenChange(false); onOpenCreate(); }}
          >
            <Icon name="plus" /><span className="inbox-create-text">创建邮箱</span>
            {hasUnresolvedCreation && <span className="inbox-unread-dot" aria-hidden="true" />}
          </Button>
        </div>

        <nav id="mail-navigation" className="workbench-rail-nav" aria-label="邮件工作台">
          {compactRail && !drawerOpen && (
            <NavigationItem
              type="button"
              active={view === "inbox"}
              className="rail-mobile-inbox"
              aria-label="聚合收件箱"
              aria-pressed={view === "inbox"}
              onClick={() => { setMore(false); onDrawerOpenChange(false); onSelectInboxHome(); }}
            >
              收件箱
            </NavigationItem>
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

          <Dialog
            title="更多功能"
            open={more}
            onOpenChange={setMore}
            className="mail-tools-dialog"
            trigger={
              <NavigationItem
                className="rail-footer-more"
                active={moreActive}
                aria-label="更多"
                title={moreActive ? title : "更多功能"}
              >
                <Icon name="more" /><span>更多</span>
              </NavigationItem>
            }
          >
            <div className="mail-tools">
              {menus.map(menu => (
                <section key={menu.title}>
                  <h3>{menu.title}</h3>
                  {menu.items.filter(item => item.id !== "admin" || user.isAdmin).map(item => (
                    <NavigationItem key={item.id} className="rail-option" active={item.id === view} onClick={() => navigate(item.id)}>
                      <EntryIcon item={item} />{item.label}
                    </NavigationItem>
                  ))}
                </section>
              ))}
            </div>
          </Dialog>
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
          </Button>
        </div>
      </aside>

      <section className="workbench-board">
        {view !== "inbox" && (
          <header className="workbench-heading">
            <h1 aria-label={`${title}工作区`}>{title}</h1>
            <Button
              type="button"
              variant="primary"
              compact
              className="compose-top-cta"
              aria-label="写信"
              data-open={composeOpen ? "true" : undefined}
              onClick={() => { setMore(false); onComposeOpen(); }}
            >
              <RailIcon kind="compose" /><span>写信</span>
            </Button>
          </header>
        )}
        <div id="workspace-content" className="workbench-content" tabIndex={-1}>
          {view === "normal" && <AccountIdentityBar user={user} naccount={naccount} onSecurity={() => navigate("security")} onLogout={onLogout} />}
          {children}
        </div>
      </section>
    </main>
  );
}
