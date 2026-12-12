import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { normalInboxPath, normalMessages, type NormalMail, type NormalMailPage, type NormalSyncRequest } from "./normal-inbox";
import { useNormalSync } from "./useNormalSync";
import { checkedSyncHistory } from "./normal-sync-receipt";

export function useNormalInbox(account: NormalAccount, visible: boolean, folder = "inbox", revision = 0, folderId = "", remoteRevision = 0, serverFolderId = "", allowSeries = false) {
  const [page, setPage] = useState<NormalMailPage | null>(null), [message, setMessage] = useState<NormalMail | null>(null);
  const [history, setHistory] = useState<NormalSyncRequest[]>([]), [error, setError] = useState("");
  const [syncError, setSyncError] = useState("");
  const [readError, setReadError] = useState("");
  const [reading, setReading] = useState(false), [pageIds, setPageIds] = useState<string[]>([]), [listRevision, setListRevision] = useState(0);
  const generation = useRef(0);
  const reader = useRef<AbortController | null>(null), detail = useRef<AbortController | null>(null), mounted = useRef(true);
  const selected = useRef<string | null>(null);
  const path = normalInboxPath(account.id, serverFolderId);
  const sync = useNormalSync(account, serverFolderId, visible, allowSeries, refresh, setSyncError);
  async function refresh() {
    const current = ++generation.current, controller = new AbortController(); reader.current?.abort(); reader.current = controller;
    detail.current?.abort(); selected.current = null; setMessage(null); setReading(true); setPageIds([]); setListRevision(value => value + 1);
    try {
      const [next, requests] = await Promise.allSettled([normalMessages(account.id, "", controller.signal, folder, folderId, serverFolderId),
        api<unknown>(`${path}/sync-requests`, "GET", undefined, undefined, controller.signal)]);
      if (controller.signal.aborted || current !== generation.current || !mounted.current) return;
      if (next.status === "fulfilled") {
        setPage(next.value); setPageIds(next.value.items.map(item => item.id));
      }
      const rows = requests.status === "fulfilled" ? checkedSyncHistory(requests.value, account.id, serverFolderId) : null;
      if (rows) setHistory(rows);
      setReadError(next.status === "rejected" ? "读取缓存邮件失败：" + errorMessage(next.reason)
        : requests.status === "rejected" ? "同步记录暂不可用：" + errorMessage(requests.reason)
        : !rows ? "同步记录暂不可用，请刷新缓存邮件核对" : "");
    }
    finally { if (reader.current === controller) { reader.current = null; if (mounted.current) setReading(false); } }
  }
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; reader.current?.abort(); detail.current?.abort(); };
  }, []);
  useEffect(() => {
    generation.current++;
    selected.current = null; setPage(null); setPageIds([]); setMessage(null); setError(""); setReadError(""); setReading(false);
    if (visible) void refresh();
    return () => { generation.current++; reader.current?.abort(); detail.current?.abort(); };
  }, [visible, account.id, account.revision, folder, revision, folderId, serverFolderId]);
  useEffect(() => { if (visible && selected.current) void open(selected.current); }, [remoteRevision]);
  async function more() {
    if (!page?.nextCursor || sync.busy.current || reader.current) return;
    const current = ++generation.current, controller = new AbortController(); reader.current = controller; setReading(true); setError("");
    try { const next = await normalMessages(account.id, page.nextCursor, controller.signal, folder, folderId, serverFolderId);
      if (!controller.signal.aborted && current === generation.current && mounted.current) {
        setPage({ ...next, items: [...page.items, ...next.items] }); setPageIds(next.items.map(item => item.id));
      } }
    catch (failure) { if (!controller.signal.aborted && current === generation.current && mounted.current) setError(errorMessage(failure)); }
    finally { if (reader.current === controller) { reader.current = null; if (mounted.current) setReading(false); } }
  }
  async function open(id: string) {
    selected.current = id;
    const controller = new AbortController(); detail.current?.abort(); detail.current = controller;
    setMessage(null); setError("");
    try { const next = await api<{ message: NormalMail }>(`${path}/messages/${id}`, "GET", undefined, undefined, controller.signal);
      if (!controller.signal.aborted && mounted.current) setMessage(next.message); }
    catch (failure) { if (!controller.signal.aborted && mounted.current) setError(errorMessage(failure)); }
  }
  return { page, pageIds, listRevision, reading, message, history, error: [syncError, error].filter(Boolean).join("；"), readError, refresh, more, open, ...sync };
}
