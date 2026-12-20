import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, type Page } from "./api";

const INDEX_PENDING_CODES = new Set([
  "conversation_index_pending",
  "normal_conversation_index_pending",
  "normal_index_pending",
]);

async function fetchPageWithIndexRetry<T>(path: string, signal: AbortSignal): Promise<Page<T>> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await api<Page<T>>(path, "GET", undefined, undefined, signal);
    } catch (failure) {
      if (attempt < 5 && failure instanceof ApiError && INDEX_PENDING_CODES.has(failure.message)) {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(resolve, 120);
          signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(failure); }, { once: true });
        });
        continue;
      }
      throw failure;
    }
  }
  return api<Page<T>>(path, "GET", undefined, undefined, signal);
}

export function useConversationPage<T>(path: string, revision: number) {
  const [page, setPage] = useState<Page<T> | null>(null), [pending, setPending] = useState(true), [error, setError] = useState("");
  const generation = useRef(0), busy = useRef(false), lastPath = useRef(path);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const current = ++generation.current, controller = new AbortController();
    activeRequest.current = controller;
    busy.current = true; setPending(true); setError("");
    if (lastPath.current !== path) { lastPath.current = path; setPage(null); }
    fetchPageWithIndexRetry<T>(path, controller.signal).then(value => { if (current === generation.current) setPage(value); })
      .catch(failure => { if (current === generation.current && !controller.signal.aborted) setError(errorMessage(failure)); })
      .finally(() => { if (current === generation.current) { busy.current = false; setPending(false); } });
    return () => { generation.current++; controller.abort(); activeRequest.current?.abort(); activeRequest.current = null; };
  }, [path, revision]);
  async function loadMore() {
    if (busy.current || !page?.nextCursor) return;
    const current = ++generation.current; busy.current = true; setPending(true); setError("");
    const controller = new AbortController(); activeRequest.current = controller;
    try {
      const next = await fetchPageWithIndexRetry<T>(`${path}&cursor=${encodeURIComponent(page.nextCursor)}`, controller.signal);
      if (current === generation.current) setPage(old => ({ ...next, items: [...(old?.items ?? []), ...next.items] }));
    } catch (failure) { if (current === generation.current && !controller.signal.aborted) setError(errorMessage(failure)); }
    finally { if (current === generation.current) { busy.current = false; setPending(false); } }
  }
  return { page, pending, error, loadMore };
}
