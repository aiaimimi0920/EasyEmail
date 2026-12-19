import { Button, Field, Notice, Select } from "@neuro/ui";
import { useLayoutEffect, useState } from "react";
import type { useNormalAccounts } from "./useNormalAccounts";

type Directory = ReturnType<typeof useNormalAccounts>;

// Keep both editors mounted. A platform reply must not replace an unfinished personal message, or vice versa.
export function useComposeIdentity(state: Directory, visible: boolean, locked: boolean, platformRequest?: string) {
  const [platform, setPlatform] = useState<boolean | null>(null);
  useLayoutEffect(() => { if (platformRequest) setPlatform(true); }, [platformRequest]);
  const { page, selected } = state;
  useLayoutEffect(() => {
    if (!visible || locked || platform === true || selected || !page || page.nextCursor || state.directoryError) return;
    if (!page.items.length) setPlatform(true);
    else if (page.items.length === 1 && state.canChoose()) {
      const row = page.items[0];
      if (row && !state.pending && !state.unconfirmed && state.choose(row)) setPlatform(false);
    }
  }, [visible, locked, platform, selected, page, state.directoryError]);
  return { platform: platform === true, personal: visible && !platform && !!selected, setPlatform };
}

export function ComposeIdentity({ state, identity, locked, canChange, manage }: {
  state: Directory; identity: ReturnType<typeof useComposeIdentity>; locked: boolean;
  canChange(): boolean; manage(): void;
}) {
  const { page, selected, directoryError } = state;
  const rows = page?.items.filter(row => row.id !== selected?.id) ?? [];
  const value = identity.platform ? "platform" : selected?.id ?? "";
  function choose(id: string) {
    if (id === "platform") { identity.setPlatform(true); return; }
    const row = rows.find(item => item.id === id);
    if (selected?.id === id || (row && !locked && canChange() && state.choose(row))) identity.setPlatform(false);
  }
  return <div className="compose-identity">
    {(!!rows.length || selected || !page || page.nextCursor) && <Field label="发件身份">
      <Select value={value} onChange={event => choose(event.target.value)}>
        {!value && <option value="" disabled>选择发件邮箱</option>}
        {selected && <option value={selected.id}>{selected.emailAddress}</option>}
        {rows.map(row => <option key={row.id} value={row.id} disabled={locked}>{row.emailAddress}</option>)}
        <option value="platform">平台邮箱</option>
      </Select>
    </Field>}
    {page?.nextCursor && <Button variant="quiet" disabled={state.pending || state.unconfirmed} onClick={() => void state.more()}>加载更多邮箱</Button>}
    {page && !rows.length && !selected && !page.nextCursor && !directoryError &&
      <Button variant="secondary" compact onClick={manage}>添加个人邮箱</Button>}
    {directoryError ? <Notice role="alert" tone="danger">发件邮箱读取失败：{directoryError}
      <Button variant="quiet" onClick={state.retryDirectory}>重试读取邮箱</Button></Notice>
      : !page && !selected && <small role="status">正在读取发件邮箱…</small>}
    {locked && !!rows.length && <small>请先保存修改或处理未完成的操作，再切换个人邮箱。</small>}
  </div>;
}
