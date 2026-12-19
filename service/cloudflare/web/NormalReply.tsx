import { Button, Notice } from '@neuro/ui';
import { createContext, useContext, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { api, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { normalInboxPath } from "./normal-inbox";

export type ReplyGuard = MutableRefObject<(() => boolean) | null>;
export interface NormalReplyIntent {
  nonce: string; account: NormalAccount;
  reply: { accountId: string; accountRevision: number; messageId: string; serverFolderId?: string; to: string; subject: string; threading: "available" | "unavailable" };
}
interface ReplyContext {
  guard: ReplyGuard; request: NormalReplyIntent | null; pending: boolean; view: string;
  reject: () => void; open: (signal: AbortSignal, accountId: string, messageId: string, serverFolderId?: string) => Promise<void>;
}
const Context = createContext<ReplyContext | null>(null);
export function useNormalReply() {
  const value = useContext(Context); if (!value) throw new Error("NormalReplyProvider is required"); return value;
}
export function NormalReplyProvider({ children, view, onOpen }: { children: ReactNode; view: string; onOpen: () => void }) {
  const guard = useRef<(() => boolean) | null>(null), active = useRef<AbortSignal | null>(null);
  const [request, setRequest] = useState<NormalReplyIntent | null>(null), [pending, setPending] = useState(false), [error, setError] = useState("");
  const reject = () => setError("请先处理普通邮箱的未决操作或未保存内容");
  async function open(signal: AbortSignal, accountId: string, messageId: string, serverFolderId = "") {
    if (active.current && !active.current.aborted) return;
    if (!guard.current?.()) { reject(); return; }
    active.current = signal; setPending(true); setError("");
    try {
      const preview = await api<Omit<NormalReplyIntent, "nonce">>(`${normalInboxPath(accountId, serverFolderId)}/messages/${messageId}/reply`, "GET", undefined, undefined, signal);
      if (signal.aborted) return;
      if (!guard.current?.()) { reject(); return; }
      if (preview.account.id !== accountId || preview.reply.accountId !== accountId || preview.reply.messageId !== messageId
        || (preview.reply.serverFolderId ?? "") !== serverFolderId || preview.account.revision !== preview.reply.accountRevision) throw new Error("invalid reply preview");
      setRequest({ nonce: crypto.randomUUID(), ...preview }); onOpen();
    } catch (failure) { if (!signal.aborted) setError(errorMessage(failure)); }
    finally { if (active.current === signal) { active.current = null; setPending(false); } }
  }
  return <Context.Provider value={{ guard, request, pending, view, reject, open }}>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}{pending && <Notice role="status" tone="info">正在读取回复来源…</Notice>}{children}
  </Context.Provider>;
}
export function NormalReplyButton({ accountId, messageId, serverFolderId, disabled }: { accountId: string; messageId: string; serverFolderId?: string; disabled: boolean }) {
  const reply = useNormalReply(), source = useRef<AbortController | null>(null);
  // Some readers stay mounted when navigating away. Their old intent must not
  // reopen compose after the user has left the message or changed workspaces.
  useLayoutEffect(() => {
    const controller = new AbortController();
    source.current = controller;
    return () => { controller.abort(); source.current = null; };
  }, [reply.view, accountId, messageId, serverFolderId, disabled]);
  return <Button disabled={disabled || reply.pending} onClick={() => {
    if (source.current) void reply.open(source.current.signal, accountId, messageId, serverFolderId);
  }} variant="secondary" wrap><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 17 4 12l5-5M4 12h11a5 5 0 0 1 5 5v2" /></svg>回复</Button>;
}
