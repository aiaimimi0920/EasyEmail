import { Button, ButtonLink, DropdownMenu, Icon, IconButton, NavigationItem } from '@neuro/ui';
import { useState, type ReactNode } from 'react';
import { RailIcon } from '../../../apps/desktop/src/components/AppIcons';
import { BrandIcon } from './BrandIcon';
import type { User } from './api';

const mailViews = [
  { id: 'mailboxes', label: '邮箱管理', short: '邮箱', icon: 'mail' },
  { id: 'inbox', label: '聚合收件箱', short: '收件箱', icon: 'inbox' },
  { id: 'subscriptions', label: '订阅邮件', short: '订阅', icon: 'newsletters' },
  { id: 'contacts', label: '联系人', short: '联系人', icon: 'grid' },
] as const;

const menus = [
  { title: 'Agent', icon: 'agent', items: [
    { id: 'agent-tasks', label: 'Agent 任务', icon: 'queue' },
    { id: 'agent-threads', label: 'Agent 线程', icon: 'drafts' },
    { id: 'agents', label: 'Agent 服务', icon: 'agent' },
    { id: 'agent-accounts', label: 'Agent 邮箱', icon: 'mail' },
    { id: 'workbuddy', label: 'WorkBuddy 邮箱', icon: 'agent' },
  ] },
  { title: '设置', icon: 'setup', items: [
    { id: 'normal', label: '普通邮箱', icon: 'all-mail' },
    { id: 'rules', label: '收件规则', icon: 'queue' },
    { id: 'ai-settings', label: 'AI 与翻译设置', icon: 'setup' },
    { id: 'keys', label: 'API Key', icon: 'setup' },
    { id: 'security', label: '账号安全', icon: 'setup' },
    { id: 'admin', label: '平台管理', icon: 'grid' },
  ] },
] as const;

const symbols: Record<string, string> = {
  contacts: 'M6 4H4v16h16V4H6zm-3 4h3m-3 4h3m-3 4h3 M16 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0zm-8 7c1-4 9-4 10 0',
  rules: 'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11 M8 4h4v4H8z M13 10h4v4h-4z M6 16h4v4H6z',
  'agent-threads': 'M3 4h14v11H9l-5 4v-4H3z M20 9h1v10h-2v2l-4-2h-4 M7 8h6m-6 3h4',
  'ai-settings': 'M10 3c1 6 2 7 8 8-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-8z M19 2v5m-2.5-2.5h5M19 16v5m-2.5-2.5h5',
  keys: 'M15 13a6 6 0 1 0-5-5L2 16v5h5v-3h3v-3l2-2z M16 7h.1',
  security: 'M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5z M8.5 12l2.5 2.5 5-6',
  workbuddy: 'M3 7h18v13H3z M8 7V4h8v3 M3 11q9 5 18 0 M12 12v4',
};

type Entry = (typeof mailViews)[number] | (typeof menus)[number]['items'][number];

function EntryIcon({ item }: { item: Entry }) {
  return symbols[item.id] ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d={symbols[item.id]} /></svg>
    : <RailIcon kind={item.icon} />;
}

function AccountMenu({ user, naccount, onSecurity, onLogout }: {
  user: User; naccount: boolean; onSecurity: () => void; onLogout: () => void;
}) {
  const name = naccount && /^na_[a-f0-9]{32}$/.test(user.username)
    ? `NAccount · ${user.username.slice(-4)}` : user.username;
  return <div className="workbench-account">
    <DropdownMenu label="账号菜单" trigger={
      <Button type="button" className="account-trigger" variant="quiet" aria-label="账号菜单" title={user.username}>
        <span className="account-avatar" aria-hidden="true">{name[0].toUpperCase()}</span>
        <span className="account-name">{name}</span><Icon name="more" />
      </Button>
    } items={[
      { id: 'security', label: <span className="account-profile">账号安全<small>{user.username}</small></span>, onSelect: onSecurity },
      { id: 'logout', label: '退出登录', onSelect: onLogout },
    ]} />
  </div>;
}

export function WorkbenchShell({ user, naccount, view, onNavigate, onLogout, children }: {
  user: User; naccount: boolean; view: string; onNavigate: (view: string) => void; onLogout: () => void; children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const group = menus.find(menu => menu.items.some(item => item.id === view));
  const current = group?.items.find(item => item.id === view) ?? mailViews.find(item => item.id === view);
  const title = view === 'outgoing' ? '写信与发送记录' : current?.label ?? 'NeuroMail';
  function navigate(id: string) { setMobileOpen(false); onNavigate(id); }
  return <main className="ee-workbench" data-collapsed={collapsed} data-view={view}>
    <ButtonLink className="skip-link" href="#workspace-content" variant="primary">跳到工作区</ButtonLink>
    <aside className="workbench-rail" data-mobile-open={mobileOpen}>
      <div className="workbench-brand"><BrandIcon /><strong>NeuroMail</strong>
        <IconButton className="rail-toggle" label={collapsed ? '展开导航' : '收起导航'} aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)} variant="quiet" compact><Icon name="chevron" /></IconButton>
        <IconButton className="mobile-toggle" label="全部导航" aria-controls="mail-navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(value => !value)} variant="quiet"><Icon name={mobileOpen ? 'close' : 'menu'} /></IconButton>
      </div>
      <nav id="mail-navigation" aria-label="邮件工作台">
        <Button className="compose-entry" variant={view === 'outgoing' ? 'quiet' : 'primary'} aria-label="写信与发送记录" title="写信与发送记录"
          aria-current={view === 'outgoing' ? 'page' : undefined} onClick={() => navigate('outgoing')}>
          <RailIcon kind="compose" /><span>写信</span>
        </Button>
        <div className="navigation-group">
          {mailViews.map(item => <NavigationItem key={item.id} className="navigation-item" aria-label={item.label}
            title={item.label} active={view === item.id} aria-pressed={view === item.id} onClick={() => navigate(item.id)}>
            <EntryIcon item={item} />
            <span className="rail-full">{item.id === 'mailboxes' ? '我的邮箱' : item.label}</span>
            <span className="rail-short">{item.short}</span>
          </NavigationItem>)}
        </div>
        <div className="navigation-group rail-tools">
          {menus.map(menu => <DropdownMenu key={menu.title} label={menu.title} trigger={
            <NavigationItem className="navigation-item" active={menu === group} aria-label={menu.title}
              title={menu === group ? title : menu.title}>
              <RailIcon kind={menu.icon} /><span>{menu.title}</span><Icon name="chevron" className="rail-chevron" />
            </NavigationItem>
          } items={menu.items.filter(item => item.id !== 'admin' || user.isAdmin).map(item => ({
            id: item.id, onSelect: () => navigate(item.id),
            label: <span className="rail-option" aria-current={item.id === view ? 'page' : undefined}>
              <EntryIcon item={item} />{item.label}{item.id === view && <Icon name="check" />}
            </span>,
          }))} />)}
        </div>
      </nav>
      <AccountMenu key={user.id} user={user} naccount={naccount} onSecurity={() => navigate('security')} onLogout={onLogout} />
    </aside>
    <section className="workbench-board">
      {view !== 'mailboxes' && <header className="workbench-heading">
        <h1 aria-label={`${title}工作区`}>{title}</h1>
      </header>}
      <div id="workspace-content" className="workbench-content" tabIndex={-1}>{children}</div>
    </section>
  </main>;
}
