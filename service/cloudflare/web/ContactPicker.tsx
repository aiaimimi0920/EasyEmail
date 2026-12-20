import { Button, Field, Input, Notice, Select } from '@neuro/ui';
import { useState } from "react";
import { useContacts } from "./useContacts";
import type { RecipientTarget } from "./compose-recipients";

export function ContactPicker({ visible, disabled, onPick, open, onOpenChange }: {
  visible: boolean; disabled: boolean;
  onPick: (address: string, target: RecipientTarget, append: boolean) => void;
  open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(false), [query, setQuery] = useState(""), [selected, setSelected] = useState("");
  const [target, setTarget] = useState<RecipientTarget>("to");
  const controlled = open !== undefined;
  const opened = controlled ? open : internalOpen;
  const list = useContacts(visible && opened), contact = list.page?.items.find(item => item.id === selected);
  if (controlled && !opened) return null;
  return <section className="compose-contact-drawer" aria-label="写信联系人">
    {!controlled && <Button type="button" disabled={disabled} onClick={() => { setInternalOpen(value => !value); list.refresh(); }} variant="secondary" compact wrap>从联系人选择</Button>}
    {opened && <>
      <div className="row compose-contact-row">
        <Field label="查找收件联系人"><Input disabled={disabled} value={query} maxLength={160} placeholder="搜索联系人…" onChange={event => setQuery(event.target.value)} /></Field>
        <Button type="button" variant="secondary" compact disabled={disabled || list.pending} onClick={() => { setSelected(""); list.search(query); }} wrap>查找收件联系人</Button>
        {controlled && <Button type="button" variant="quiet" compact onClick={() => onOpenChange?.(false)}>收起</Button>}
      </div>
      <div className="row compose-contact-row"><Field label="收件联系人"><Select disabled={disabled || list.pending} value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">请选择联系人</option>{list.page?.items.map(item => <option key={item.id} value={item.id}>{item.displayName} · {item.emailAddress}</option>)}</Select></Field>
        <Field label="联系人目标"><Select aria-label="联系人目标" disabled={disabled} value={target} onChange={event => setTarget(event.target.value as RecipientTarget)}>
          <option value="to">收件地址</option><option value="cc">抄送地址</option><option value="bcc">密送地址</option></Select></Field>
        <Button type="button" variant="secondary" compact disabled={disabled || list.pending || !contact} onClick={() => { if (contact && !disabled) onPick(contact.emailAddress, target, false); }} wrap>使用此收件地址</Button>
        <Button type="button" variant="quiet" compact disabled={disabled || list.pending || !contact} onClick={() => { if (contact && !disabled) onPick(contact.emailAddress, target, true); }} wrap>追加此地址</Button></div>
      {list.error && <Notice role="alert" tone="danger">{list.error}</Notice>}
      {!list.pending && list.page?.items.length === 0 && <Notice role="status" tone="info">没有匹配的联系人</Notice>}
      {list.page?.nextCursor && <Button type="button" variant="quiet" compact disabled={disabled || list.pending} onClick={list.loadMore} wrap>加载更多收件联系人</Button>}
    </>}
  </section>;
}
