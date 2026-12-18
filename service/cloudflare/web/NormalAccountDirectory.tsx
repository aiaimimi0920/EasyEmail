import { Button, Input } from "@neuro/ui";
import { useState } from "react";
import type { Page } from "./api";
import type { NormalAccount } from "./normal-accounts";

export function NormalAccountDirectory({ page, selectedId, disabled, readError, onAdd, onRefresh, onChoose, onMore }: {
  page: Page<NormalAccount> | null;
  selectedId?: string;
  disabled: boolean;
  readError: boolean;
  onAdd(): void;
  onRefresh(): void;
  onChoose(account: NormalAccount): void;
  onMore(): void;
}) {
  const [query, setQuery] = useState("");
  const rows = page?.items ?? [];
  const term = query.trim().toLowerCase();
  const filtered = term
    ? rows.filter(row => [row.displayName, row.emailAddress].some(value => value.toLowerCase().includes(term)))
    : rows;

  return <section className="account-vault" aria-label="已接入邮箱">
    <header className="account-vault-header">
      <h3>已接入邮箱 {page && <small aria-label="已加载邮箱数量">{rows.length}{page.nextCursor ? "+" : ""}</small>}</h3>
      <div className="account-vault-actions">
        <Button variant="quiet" compact disabled={disabled} onClick={onRefresh}>刷新普通邮箱</Button>
        <Button variant="secondary" compact disabled={disabled} onClick={onAdd}>添加普通邮箱</Button>
      </div>
    </header>
    {(rows.length >= 6 || query) && <Input type="search" aria-label="筛选已加载的邮箱"
      placeholder="筛选已加载的邮箱" value={query} onChange={event => setQuery(event.target.value)} />}
    {!page && !readError && <p className="account-vault-empty" role="status">正在读取邮箱…</p>}
    {page && !readError && filtered.length === 0 && <p className="account-vault-empty" role="status">
      {term ? "没有匹配的已加载邮箱" : "暂无普通邮箱"}
    </p>}
    {filtered.length > 0 && <ul className="account-vault-list">
      {filtered.map(row => {
        const label = row.displayName || row.emailAddress;
        const separateAddress = label.toLowerCase() !== row.emailAddress.toLowerCase();
        const state = !row.credentialConfigured ? "待验证" : row.enabled ? "允许连接" : "已停用";
        return <li key={row.id}>
          <Button variant="quiet" className="account-vault-row" aria-label={label}
            aria-pressed={selectedId === row.id} disabled={disabled} onClick={() => onChoose(row)}>
            <span className="account-vault-row-body"><span className="account-vault-avatar" aria-hidden="true">{Array.from(label)[0]?.toUpperCase() || "@"}</span>
            <span className="account-vault-text">
              <strong><bdi>{label}</bdi></strong>
              {separateAddress && <small><bdi>{row.emailAddress}</bdi></small>}
            </span>
            <small className="account-vault-status" data-enabled={row.credentialConfigured && row.enabled}>{state}</small></span>
          </Button>
        </li>;
      })}
    </ul>}
    {page?.nextCursor && <Button variant="quiet" compact disabled={disabled} onClick={onMore}>加载更多普通邮箱</Button>}
  </section>;
}
