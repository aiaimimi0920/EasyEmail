import { useLayoutEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { normalInboxPath, type NormalSyncRequest } from "./normal-inbox";
import { checkedNormalSync, normalSyncRejectedBeforeReservation } from "./normal-sync-receipt";

type Batch = NonNullable<NormalSyncRequest["result"]>;
type Phase = "running" | "stopping" | "stopped" | "limit" | "complete" | "reset" | "interrupted" | "check";
type Progress = { batches: Batch[]; phase: Phase };
type Attempt = { key: string; revision: number; batches?: Batch[] };

export function useNormalSync(account: NormalAccount, serverFolderId: string, visible: boolean, allowSeries: boolean,
  refresh: () => Promise<void>, setError: (message: string) => void) {
  const [pending, setPending] = useState(false), [uncertain, setUncertain] = useState(false);
  const [result, setResult] = useState<NormalSyncRequest | null>(null), [progress, setProgress] = useState<Progress | null>(null);
  const busy = useRef(false), stopped = useRef(false), mounted = useRef(false);
  const operation = useRef<Attempt | null>(null), refreshVisible = useRef<typeof refresh | null>(null);
  const path = normalInboxPath(account.id, serverFolderId);

  function stop() {
    if (!busy.current || stopped.current) return;
    stopped.current = true;
    setProgress(value => value?.phase === "running" ? { ...value, phase: "stopping" } : value);
  }
  useLayoutEffect(() => {
    refreshVisible.current = visible ? refresh : null;
    if (!visible || !allowSeries) stop();
  });
  useLayoutEffect(() => {
    mounted.current = true;
    const onVisibility = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stop);
    return () => {
      mounted.current = false; stopped.current = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stop);
    };
  }, []);

  async function synchronize(reconcile = false, series = false) {
    const original = operation.current;
    if (busy.current || !visible || (reconcile && !original)
      || (series && (original || serverFolderId || !allowSeries || document.hidden))) return;
    let batches = series ? [] : original?.batches;
    const deadline = performance.now() + 90_000;
    const report = (phase: Phase) => setProgress(batches ? { batches, phase } : null);
    // Looking up or replaying an uncertain attempt never authorizes the next batch.
    busy.current = true; stopped.current = !series;
    setPending(true); setError(""); setResult(null); report(series ? "running" : "check");
    let refreshNeeded = false;
    try {
      for (;;) {
        const current: Attempt = original ?? { key: crypto.randomUUID(), revision: account.revision, batches };
        operation.current = current;
        let receipt: NormalSyncRequest;
        try {
          const response = reconcile ? await api<{ request: unknown }>(`${path}/sync-requests/${current.key}`)
            : await api<{ request: unknown }>(`${path}/sync`, "POST", { expectedRevision: current.revision }, { "idempotency-key": current.key });
          if (!mounted.current) return;
          receipt = checkedNormalSync(response.request, account.id, current.revision, current.key, serverFolderId);
          if (receipt.result && batches?.some(batch => batch.batchId === receipt.result?.batchId)) {
            throw new ApiError(502, "normal_sync_response_invalid");
          }
        } catch (failure) {
          if (!mounted.current) return;
          const rejected = !original && normalSyncRejectedBeforeReservation(failure);
          if (rejected) operation.current = null;
          setUncertain(!rejected); setError(errorMessage(failure)); report(rejected ? "interrupted" : "check");
          break;
        }
        setResult(receipt);
        if (receipt.state === "pending") { setUncertain(true); report("check"); break; }
        operation.current = null; setUncertain(false); refreshNeeded = true;
        if (receipt.state === "failed") {
          setError(errorMessage(new ApiError(503, receipt.errorCode ?? "normal_sync_interrupted")));
          report("interrupted"); break;
        }
        if (!batches) break;
        const batch = receipt.result!, previous = batches.at(-1);
        const reset = batch.reset || (previous && (previous.epochId !== batch.epochId || previous.cursor.uidValidity !== batch.cursor.uidValidity));
        batches = reset ? [batch] : [...batches, batch];
        if (reset) { report("reset"); break; }
        if (batch.complete) { report("complete"); break; }
        if (!series || stopped.current || document.hidden) { report("stopped"); break; }
        if (batches.length >= 5 || performance.now() >= deadline) { report("limit"); break; }
        report("running");
      }
      if (refreshNeeded) await refreshVisible.current?.();
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return { busy, result, pending, uncertain, progress, synchronize, stop };
}
