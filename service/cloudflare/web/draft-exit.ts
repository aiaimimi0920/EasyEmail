import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useConfirmation } from "./Confirmation";
import type { ComposeDraft } from "./cloud-drafts";

// Keep only change tokens at session level. Text and recipients stay with the
// editor, including when a different workspace or sending identity is visible.
export const DraftExitContext = createContext<Set<symbol> | null>(null);

export function useDraftWarning(draft: ComposeDraft, unsaved: boolean) {
  const edits = useContext(DraftExitContext);
  useLayoutEffect(() => {
    if (!unsaved) return;
    const token = Symbol("unsaved mail");
    edits?.add(token);
    return () => { edits?.delete(token); };
  }, [edits, draft, unsaved]);
  useLayoutEffect(() => {
    if (!unsaved) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
}

export function useDraftExit(userId: string | undefined) {
  const edits = useMemo(() => new Set<symbol>(), [userId]);
  const confirm = useConfirmation([userId, edits]);
  const busy = useRef(false), [leaving, setLeaving] = useState(false);
  async function leave(logout: () => Promise<void>) {
    if (busy.current || !userId) return;
    busy.current = true;
    try {
      const held = [...edits];
      if (held.length && !await confirm("退出登录会丢失本页未保存的邮件内容，不会撤销已提交的发送。确定退出？")) return;
      if (edits.size !== held.length || !held.every(token => edits.has(token))) return;
      setLeaving(true);
      await logout();
    } finally { busy.current = false; setLeaving(false); }
  }
  return { edits, leaving, leave };
}
