import { useConfirmation } from "./Confirmation";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import { composeDraft, draftFields, draftKey, emptyDraft, type CloudDraft, type ComposeDraft } from "./cloud-drafts";
import { composeIssue } from "./compose-preflight";

export function useCloudDraft(value: ComposeDraft, replace: (draft: ComposeDraft, reason: "open" | "save" | "remove") => void, locked: boolean,
  options: { basePath?: string; createEmpty?: () => ComposeDraft; replacementIdentity?: unknown } = {}) {
  const base = options.basePath ?? "/drafts", createEmpty = options.createEmpty ?? emptyDraft;
  const [saved, setSaved] = useState<CloudDraft | null>(null);
  const [issue, setIssue] = useState("");
  useEffect(() => { setIssue(""); }, [value]);
  function preflight(body: Record<string, unknown>, draft = false) {
    const message = composeIssue(body, draft);
    setIssue(message);
    return !message;
  }
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [revision, setRevision] = useState(0);
  const id = useRef<string>(crypto.randomUUID()), busy = useRef(false), active = useRef(false);
  const dirty = draftKey(value) !== draftKey(saved ? composeDraft(saved) : createEmpty());
  useEffect(() => {
    if (!dirty || locked) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, locked]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const canReplace = async () => !dirty || (await confirm("当前内容尚未保存到云端，是否放弃这些修改？"));

  function reset() { id.current = crypto.randomUUID(); setSaved(null); setError(""); }
  async function action(run: () => Promise<void>) {
    if (busy.current || locked) return;
    busy.current = true; setPending(true); setError("");
    try { await run(); }
    catch (failure) { if (active.current) setError(errorMessage(failure)); }
    finally { busy.current = false; if (active.current) setPending(false); }
  }
  async function open(draftId: string) {
    if (busy.current || locked || !await canReplace() || !active.current || busy.current) return;
    await action(async () => {
      const result = await api<{ draft: CloudDraft }>(`${base}/${draftId}`);
      if (active.current) { id.current = result.draft.id; setSaved(result.draft); replace(composeDraft(result.draft), "open"); }
    });
  }
  async function save() {
    if (busy.current || locked) return;
    const body = { ...draftFields(value), expectedRevision: saved?.revision ?? 0 };
    if (!preflight(body, true)) return;
    await action(async () => {
      const result = await api<{ draft: CloudDraft }>(`${base}/${id.current}`, "PUT", body);
      if (active.current) { setSaved(result.draft); replace(composeDraft(result.draft), "save"); setRevision(old => old + 1); }
    });
  }
  async function remove(draftId: string, expectedRevision: number) {
    if (busy.current || locked || !(await confirm("删除这份云端草稿？若它正在编辑，当前编辑内容也将清除；已提交发送不会撤销。")) || busy.current) return;
    await action(async () => {
      await api(`${base}/${draftId}`, "DELETE", { expectedRevision });
      if (active.current) {
        if (id.current === draftId) { reset(); replace(createEmpty(), "remove"); }
        setRevision(old => old + 1);
      }
    });
  }
  function submitted(outgoingId: string | null) {
    setSaved(old => old && old.state === "editing" ? { ...old, state: "submitted", revision: old.revision + 1, outgoingId } : old);
    setRevision(old => old + 1);
  }
  const confirm = useConfirmation([base, value, saved, locked, options.replacementIdentity]);
  return { saved, pending, busy, error, issue, preflight, revision, dirty, canReplace, reset, open, save, remove, submitted,
    check: () => open(id.current) };
}
