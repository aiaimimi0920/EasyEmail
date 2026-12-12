import { ApiError, errorMessage, type Page } from "./api";

const descriptions = {
  pending: "已提交，等待受理",
  reviewing: "已受理，正在核实",
  verifying: "已登记处理情况，等待独立复核",
  withdrawn: "已撤回",
  needs_contact: "未确认清理，请联系隐私团队核对范围",
  disputed: "复核未通过，请联系隐私团队跟进",
  verified: "已由人工复核",
};
type State = keyof typeof descriptions;
type Result = "processed" | "no_copy" | "needs_contact" | "withdrawn";
export interface Ticket {
  id: string; scope: "google_mail"; state: State; result: Result | null;
  requestedAt: number; reviewedAt: number | null; recordedAt: number | null; closedAt: number | null;
  userId?: string; reviewedBy?: string | null; recordedBy?: string | null; checkedBy?: string | null;
}

export function ticketTitle(row: Ticket) {
  const label = descriptions[row.state];
  if (row.state !== "verified") return label;
  return label + (row.result === "processed" ? "：在线副本已清理" : "：未找到需清理的在线副本");
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new ApiError(502, "invalid_data_receipt");
}
const identifier = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const time = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 8640000000000;

function ticket(value: unknown, admin: boolean) {
  const row = value as Ticket;
  requireValid(identifier(row?.id) && row.scope === "google_mail" && typeof row.state === "string"
    && Object.hasOwn(descriptions, row.state) && time(row.requestedAt));
  const { state, result } = row;
  const reviewed = state !== "pending" && state !== "withdrawn";
  const recorded = state !== "pending" && state !== "reviewing";
  const checked = state === "verified" || state === "disputed";
  requireValid(reviewed ? time(row.reviewedAt) : row.reviewedAt === null);
  requireValid(recorded ? time(row.recordedAt) : row.recordedAt === null);
  requireValid(recorded && state !== "verifying" ? time(row.closedAt) : row.closedAt === null);
  if (admin) {
    requireValid(identifier(row.userId) && (row.reviewedBy === null || (reviewed && identifier(row.reviewedBy))));
    requireValid(recorded ? identifier(row.recordedBy) : row.recordedBy === null);
    requireValid(checked ? identifier(row.checkedBy) && row.checkedBy !== row.recordedBy && row.checkedBy !== row.userId
      : row.checkedBy === null);
  }
  if (state === "verified" || (admin && (state === "verifying" || state === "disputed")))
    requireValid(result === "processed" || result === "no_copy");
  else requireValid(result === (admin && recorded ? state : null));
  return row;
}

export function readTickets(data: unknown, admin: boolean, history: boolean): Page<Ticket> {
  if (!admin && !history) {
    const value = (data as { request?: unknown })?.request;
    return { items: value === null ? [] : [ticket(value, false)], nextCursor: null };
  }
  const page = data as Page<unknown>;
  requireValid(Array.isArray(page?.items) && page.items.length <= 100);
  const items = page.items.map(value => ticket(value, admin));
  requireValid(items.every(row => history === !!row.closedAt) && new Set(items.map(row => row.id)).size === items.length);
  const cursor = page.nextCursor;
  requireValid(cursor === null || (identifier(cursor) && cursor === items.at(-1)?.id));
  return { items, nextCursor: cursor };
}

export interface Step {
  label: string; question: string; body: Record<string, string>; target: State;
}

export function steps(row: Ticket | undefined, admin: boolean, viewer: string): Step[] {
  if (!admin && (!row || row.closedAt)) return [{
    label: row ? "再次申请" : "申请清理 Google 邮件数据",
    question: "申请清理当前账号下所有 Google 邮箱的本站副本及关联数据？提交不会立即删除、断开连接或修改 Google 原件。",
    body: row ? { scope: "google_mail", previousId: row.id } : { scope: "google_mail" }, target: "pending",
  }];
  if (!row || row.userId === viewer) return [];
  const { id, state, result } = row;
  if (!admin) return state === "pending" ? [{ label: "撤回申请", question: "确认撤回这次申请？不会清理数据。",
    body: { id, action: "withdraw" }, target: "withdrawn" }] : [];
  if (state === "pending") return [{ label: "受理申请", question: "确认受理？这只更新进度，不会删除用户数据。",
    body: { id }, target: "reviewing" }];
  if (state === "reviewing") return [
    { label: "登记已处理", question: "确认已在站外按编号留存执行凭证，且已清理范围内的在线副本和关联数据？仅登记，需独立复核。",
      body: { id, action: "processed" }, target: "verifying" },
    { label: "登记无副本", question: "确认已核对所有相关存储、未找到需清理的副本，并按编号留存核查凭证？需独立复核。",
      body: { id, action: "no_copy" }, target: "verifying" },
    { label: "需联系核实", question: "仅在无法核实范围时使用。将以未确认清理结案，提示申请人联系隐私团队。继续？",
      body: { id, action: "needs_contact" }, target: "needs_contact" },
  ];
  if (state !== "verifying" || row.recordedBy === viewer || !result) return [];
  return [
    { label: "复核通过", question: "已独立核对执行凭证和存储状态，确认“" +
      (result === "processed" ? "在线副本已清理" : "未找到需清理的副本") + "”？结果将告知用户。",
      body: { id, action: "verify", result }, target: "verified" },
    { label: "复核不通过", question: "确认以未通过结案并转人工跟进？不会告知用户已清理。",
      body: { id, action: "dispute", result }, target: "disputed" },
  ];
}

export function receipt(data: unknown, step: Step, before: Ticket | undefined, admin: boolean, viewer: string) {
  const row = ticket((data as { request?: unknown })?.request, admin);
  requireValid(row.state === step.target && (step.body.id ? row.id === step.body.id : row.id !== before?.id));
  if (admin) {
    requireValid(row.userId === before?.userId);
    if (row.state === "reviewing") requireValid(row.reviewedBy === viewer);
    else if (row.checkedBy) requireValid(row.checkedBy === viewer && row.result === step.body.result);
    else requireValid(row.recordedBy === viewer && row.result === step.body.action);
  }
  return row;
}

export function requestError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.message === "data_request_viewer_changed") return "登录账号已变化，请重新加载页面。";
    if (error.message === "data_request_changed") return "申请状态已变化，请刷新核对。";
    if (error.message === "data_request_limit") return "24 小时内已结案 5 次，请稍后再申请或联系隐私团队。";
    if (error.message === "invalid_data_receipt") return "申请记录无法核对，请刷新。";
  }
  return errorMessage(error);
}
