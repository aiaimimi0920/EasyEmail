import { useEffect, useRef, useState } from "react";
import { api, errorMessage, type Page } from "./api";

export function useSubscriptionPage<T>(path: string, revision: number, visible: boolean, retainOnRefresh = false) {
  const [page, setPage] = useState<Page<T> | null>(null), [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ cursor: string | null; message: string } | null>(null);
  const generation = useRef(0), busy = useRef(false), pagePath = useRef(path);
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!visible) { busy.current = false; setPending(false); return; }
    if (!retainOnRefresh || pagePath.current !== path) setPage(null);
    pagePath.current = path;
    void load(null);
    return () => {
      generation.current++; busy.current = false;
      activeRequest.current?.abort(); activeRequest.current = null;
    };
  }, [path, revision, visible, retainOnRefresh]);
  async function load(cursor: string | null) {
    if (!visible || busy.current) return;
    const current = ++generation.current; busy.current = true; setPending(true); setFailure(null);
    const controller = new AbortController(); activeRequest.current = controller;
    try {
      const target = cursor === null ? path : `${path}&cursor=${encodeURIComponent(cursor)}`;
      const next = await api<Page<T>>(target, "GET", undefined, undefined, controller.signal);
      if (current === generation.current) setPage(old => cursor === null ? next : { ...next, items: [...(old?.items ?? []), ...next.items] });
    } catch (error) {
      if (current === generation.current) setFailure({ cursor, message: errorMessage(error) });
    } finally {
      if (current === generation.current) { busy.current = false; setPending(false); activeRequest.current = null; }
    }
  }
  return {
    page, pending, error: failure?.message ?? "", firstPageFailed: failure?.cursor === null,
    loadMore: () => { if (page?.nextCursor && failure?.cursor !== null) void load(page.nextCursor); },
    retry: () => { if (failure) void load(failure.cursor); },
  };
}
