import { Button, Notice, Panel } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { api, dateText, errorMessage, type Page } from "./api";
import { useConfirmation } from "./Confirmation";

interface Ticket {
  id: string; userId?: string; requestedAt: number; reviewedAt: number | null; state: "pending" | "reviewing";
}

export function MailDataControls({ userId, admin = false }: { userId: string; admin?: boolean }) {
  const path = admin ? "/admin/data-requests" : "/account/data-request";
  const [items, setItems] = useState<Ticket[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(""), [pending, setPending] = useState(true);
  const active = useRef<AbortController | null>(null);
  const confirm = useConfirmation([userId, admin, items, pending]);

  async function load(after = "") {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller; setPending(true); setError("");
    try {
      if (admin) {
        const page = await api<Page<Ticket>>(path + (after ? "?cursor=" + after : ""), "GET", undefined, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setItems(old => after ? [...old, ...page.items] : page.items); setCursor(page.nextCursor);
      } else {
        const data = await api<{ request: Ticket | null }>(path, "GET", undefined, undefined, controller.signal);
        if (!controller.signal.aborted) setItems(data.request ? [data.request] : []);
      }
    } catch (failure) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
    finally { if (active.current === controller) { active.current = null; setPending(false); } }
  }
  useEffect(() => { void load(); return () => active.current?.abort(); }, [userId, admin]);
  async function submit(id?: string) {
    if (active.current || pending || admin !== !!id) return;
    const accepted = await confirm(id ? `确认受理申请 ${id}？这只更新进度，不会删除用户数据。`
      : "申请清理当前账号下所有 Google 邮箱的本站副本及关联数据？管理员会先核实范围。提交不会立即删除、断开连接或修改 Google 原件。");
    if (!accepted || active.current || pending) return;
    const controller = new AbortController();
    active.current = controller; setPending(true); setError("");
    try {
      const { request } = await api<{ request: Ticket }>(path, "POST", id ? { id } : { scope: "google_mail" }, undefined, controller.signal);
      if (!request?.id || (id && request.id !== id)) throw new Error("申请状态未确认，请刷新");
      if (!controller.signal.aborted) setItems(old => id ? old.map(row => row.id === id ? request : row) : [request]);
    } catch (failure) { if (!controller.signal.aborted) setError("未确认处理结果，请刷新核对。" + errorMessage(failure)); }
    finally { if (active.current === controller) { active.current = null; setPending(false); } }
  }
  const title = admin ? "邮件数据清理申请" : "邮件数据与隐私";
  return <Panel className="card security-settings" aria-label={title}>
    <h2>{title}</h2>
    {admin ? <p>范围：该用户全部 Google 邮箱的本站数据。受理后请核实申请并按清理流程处理。受理不代表已删除。</p> : <>
      <p>先在对应邮箱断开授权或移除连接，再到 Google 撤销权限或应用专用密码。退出登录不会清除服务器副本。</p>
      <div className="nm-links">
        <a href="/about" target="_blank" rel="noopener noreferrer">产品介绍</a>
        <a href="/privacy#removal" target="_blank" rel="noopener noreferrer">隐私政策</a>
        <a href="/terms" target="_blank" rel="noopener noreferrer">服务条款</a>
        <a href="mailto:privacy@aiaimimi.com">联系隐私团队</a>
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">管理 Google 授权 ↗</a>
        <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">管理应用专用密码 ↗</a>
      </div>
      <p>清理申请覆盖当前账号下所有 Google 邮箱，包含本站保存的邮件和附件。需人工核实，不会立即删除，也不会删除 Google 原件。</p>
    </>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    {items.map(row => <div key={row.id} className="row">
      <div><strong>{row.state === "reviewing" ? "已受理，正在核实" : "已提交，等待受理"}</strong>
        <small>申请编号 {row.id} · {dateText(row.requestedAt)}</small>
        {admin && <small>用户 ID：{row.userId}</small>}</div>
      {admin && row.state === "pending" && <Button disabled={pending} onClick={() => void submit(row.id)}>受理申请</Button>}
    </div>)}
    <div className="row">
      {!items.length && !pending && !error && (admin ? <p>暂无申请</p> :
        <Button variant="quiet" wrap onClick={() => void submit()}>申请清理 Google 邮件数据</Button>)}
      <Button variant="quiet" disabled={pending} onClick={() => void load()}>刷新申请状态</Button>
      {cursor && <Button disabled={pending} onClick={() => void load(cursor)}>加载更多申请</Button>}
    </div>
  </Panel>;
}
