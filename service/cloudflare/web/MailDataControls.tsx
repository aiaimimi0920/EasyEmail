import { Button, Notice, Panel } from "@neuro/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, dateText } from "./api";
import { useConfirmation } from "./Confirmation";
import { readTickets, receipt, requestError, steps, ticketTitle, type Step, type Ticket } from "./mail-data-ticket";

function TicketDetails({ row, admin, viewer }: { row: Ticket; admin: boolean; viewer: string }) {
  return <div>
    <strong>{ticketTitle(row)}</strong>
    <small>申请编号 {row.id}</small>
    {admin && <small>用户 ID：{row.userId}</small>}
    <small>提交于 {dateText(row.requestedAt)}</small>
    {row.reviewedAt && <small>受理于 {dateText(row.reviewedAt)}{admin && " · " + (row.reviewedBy ?? "旧申请未记录受理人")}</small>}
    {admin && row.recordedAt && row.state !== "withdrawn" && <small>
      登记于 {dateText(row.recordedAt)} · {row.recordedBy}
      {row.result === "no_copy" ? " · 无副本" : row.result === "processed" ? " · 已处理" : " · 需联系核实"}
    </small>}
    {row.closedAt && <small>结案于 {dateText(row.closedAt)}{admin && row.checkedBy && " · 复核人 " + row.checkedBy}</small>}
    {admin && row.userId === viewer && !row.closedAt && <small>本人申请须交由其他管理员处理。</small>}
    {admin && row.state === "verifying" && row.recordedBy === viewer && <small>需另一位管理员复核。</small>}
    {row.state === "verified" && <small>仅指核查时的本站在线数据；受限备份和必要审计记录可能仍保留。</small>}
  </div>;
}

export function MailDataControls({ userId, admin = false, leaving }: { userId: string; admin?: boolean; leaving: boolean }) {
  const path = admin ? "/admin/data-requests" : "/account/data-request";
  const headers = { "x-expected-user": userId };
  const [items, setItems] = useState<Ticket[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState(""), [pending, setPending] = useState(true);
  const [history, setHistory] = useState(false);
  const active = useRef<AbortController | null>(null);
  const confirming = useRef(false);
  const latest = useRef({ items, history, pending, leaving, error });
  useLayoutEffect(() => { latest.current = { items, history, pending, leaving, error }; });
  const confirm = useConfirmation([userId, admin, items, pending, history, leaving, error]);
  const busy = pending || leaving;

  async function load(archive: boolean, after = "") {
    if (active.current || leaving) return;
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (archive) query.set("history", "1");
    if (after) query.set("cursor", after);
    if (!after) { setItems([]); setCursor(null); }
    setHistory(archive);
    active.current = controller; setPending(true); setError("");
    try {
      const data = await api(path + (query.size ? "?" + query : ""), "GET", undefined, headers,
        AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]));
      if (controller.signal.aborted) return;
      const page = readTickets(data, admin, archive);
      setItems(old => after ? [...old, ...page.items] : page.items); setCursor(page.nextCursor);
    } catch (failure) { if (!controller.signal.aborted) setError(requestError(failure)); }
    finally { if (active.current === controller) { active.current = null; setPending(false); } }
  }
  useEffect(() => {
    void load(false);
    return () => { active.current?.abort(); active.current = null; };
  }, [userId, admin]);
  async function submit(step: Step, before?: Ticket) {
    const ready = () => {
      const now = latest.current;
      return !active.current && !now.pending && !now.leaving && !now.history && !now.error &&
        (before ? now.items.includes(before) : !admin && !now.items.length);
    };
    if (confirming.current || !ready()) return;
    confirming.current = true;
    try {
      if (!await confirm((before ? "申请 " + before.id + "：" : "") + step.question) || !ready()) return;
    } finally { confirming.current = false; }
    const controller = new AbortController();
    active.current = controller; setPending(true); setError("");
    try {
      const data = await api(path, "POST", step.body, headers, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]));
      if (controller.signal.aborted) return;
      const row = receipt(data, step, before, admin, userId);
      setItems(old => admin ? old.flatMap(item => item !== before ? [item] : row.closedAt ? [] : [row]) : [row]);
    } catch (failure) { if (!controller.signal.aborted) setError("未确认处理结果，请刷新核对。" + requestError(failure)); }
    finally { if (active.current === controller) { active.current = null; setPending(false); } }
  }
  function actions(row?: Ticket) {
    return !history && steps(row, admin, userId).map(step =>
      <Button key={step.label} variant="quiet" wrap disabled={busy || !!error} onClick={() => void submit(step, row)}>{step.label}</Button>);
  }
  const title = admin ? "邮件数据清理申请" : "邮件数据与隐私";
  return <Panel className="card security-settings" aria-label={title}>
    <h2>{title}</h2>
    {admin ? <p>核对该用户全部 Google 邮箱的本站数据。这里仅登记人工操作，不会删除数据。请按申请编号留存凭证，交由另一位管理员复核。</p> : <>
      <p>先在对应邮箱断开授权或移除连接，再到 Google 撤销权限或应用专用密码。退出登录不会清除服务器副本。</p>
      <div className="nm-links">
        <a href="/about" target="_blank" rel="noopener noreferrer">产品介绍</a>
        <a href="/privacy#removal" target="_blank" rel="noopener noreferrer">隐私政策</a>
        <a href="/terms" target="_blank" rel="noopener noreferrer">服务条款</a>
        <a href="mailto:privacy@aiaimimi.com">联系隐私团队</a>
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">管理 Google 授权 ↗</a>
        <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">管理应用专用密码 ↗</a>
      </div>
      <p>清理范围是当前账号下所有 Google 邮箱的本站副本，包括邮件和附件。受理前可撤回，受理后如需变更请联系隐私团队。不会删除 Google 原件。</p>
    </>}
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
    <div aria-live="polite" aria-busy={pending}>
      {items.map(row => <article key={row.id} className="row">
        <TicketDetails row={row} admin={admin} viewer={userId} />
        {actions(row)}
      </article>)}
      {!items.length && !busy && !error && (history || admin) && !cursor && <p>{history ? "暂无结案记录" : "暂无待处理申请"}</p>}
    </div>
    <div className="row">
      {!admin && !items.length && !pending && actions()}
      <Button variant="quiet" disabled={busy} onClick={() => void load(history)}>刷新申请状态</Button>
      <Button variant="quiet" disabled={busy} onClick={() => void load(!history)}>{history ? "返回当前申请" : "已结案记录"}</Button>
      {cursor && <Button disabled={busy || !!error} onClick={() => void load(history, cursor)}>加载更多申请</Button>}
    </div>
  </Panel>;
}
