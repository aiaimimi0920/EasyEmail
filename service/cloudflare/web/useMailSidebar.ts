import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, type Mailbox, type Page } from "./api";
import type { NormalAccount } from "./normal-accounts";
import type { InboxNavView, InboxProviderInfo, InboxRailCounts } from "./InboxMailboxRail";
import { useMailboxCreation } from "./useMailboxCreation";

export interface MailSidebarSelection {
  view: InboxNavView | null;
  mailboxId: string;
  accountId: string;
  nonce: string;
}

async function fetchAllPages<T>(basePath: string): Promise<T[]> {
  const items: T[] = [];
  let cursor = "";
  const sep = basePath.includes("?") ? "&" : "?";
  for (let page = 0; page < 20; page++) {
    const path = `${basePath}${sep}limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await api<Page<T>>(path);
    items.push(...res.items);
    if (!res.nextCursor || res.items.length === 0) break;
    cursor = res.nextCursor;
  }
  return items;
}

export function useMailSidebar(userId: string | undefined, outgoingRevision: number, onInboxRefresh: () => void) {
  const [providers, setProviders] = useState<InboxProviderInfo[]>([]);
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [accounts, setAccounts] = useState<NormalAccount[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [railCounts, setRailCounts] = useState<InboxRailCounts>({});
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [selection, setSelection] = useState<MailSidebarSelection>({
    view: "inbox",
    mailboxId: "",
    accountId: "",
    nonce: "init",
  });
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState("");
  const [syncError, setSyncError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [lastCreated, setLastCreated] = useState<Mailbox | null>(null);

  const bumpCatalog = useCallback(() => setCatalogRevision(value => value + 1), []);
  const refreshAccounts = useCallback(() => {
    if (!userId) return;
    fetchAllPages<NormalAccount>("/normal-accounts?includeSmtp=1")
      .then(items => setAccounts(items))
      .catch(() => {});
  }, [userId]);

  const handleMailboxCreated = useCallback((mailbox: Mailbox) => {
    setLastCreated(mailbox);
    setMailboxes(prev => [mailbox, ...prev.filter(item => item.id !== mailbox.id)]);
    bumpCatalog();
    onInboxRefresh();
  }, [bumpCatalog, onInboxRefresh]);

  const creation = useMailboxCreation(handleMailboxCreated);

  useEffect(() => {
    if (!userId) { setCatalogReady(false); return; }
    let active = true;
    Promise.allSettled([
      api<{ items: InboxProviderInfo[] }>("/providers"),
      fetchAllPages<Mailbox>("/mailboxes"),
      fetchAllPages<NormalAccount>("/normal-accounts?includeSmtp=1"),
    ]).then(([providerRes, mailboxRes, accountRes]) => {
      if (!active) return;
      if (providerRes.status === "fulfilled") { setProviders(providerRes.value.items); setLoadError(""); }
      else setLoadError(errorMessage(providerRes.reason));
      if (mailboxRes.status === "fulfilled") setMailboxes(mailboxRes.value);
      if (accountRes.status === "fulfilled") setAccounts(accountRes.value);
      setCatalogReady(true);
    });
    return () => { active = false; };
  }, [userId, catalogRevision]);

  const selectView = useCallback((view: InboxNavView) => {
    setSyncError("");
    setSyncStatus("");
    setSelection({ view, mailboxId: "", accountId: "", nonce: crypto.randomUUID() });
  }, []);

  const selectMailbox = useCallback((box: Mailbox) => {
    setSyncError("");
    setSyncStatus("");
    setSelection({ view: null, mailboxId: box.id, accountId: "", nonce: crypto.randomUUID() });
  }, []);

  const selectAccount = useCallback((acc: NormalAccount) => {
    setSyncError("");
    setSyncStatus("");
    setSelection({ view: null, mailboxId: "", accountId: acc.id, nonce: crypto.randomUUID() });
  }, []);

  const clearSelection = useCallback(() => {
    setSyncError("");
    setSyncStatus("");
    setSelection({ view: "inbox", mailboxId: "", accountId: "", nonce: crypto.randomUUID() });
  }, []);

  const syncMailbox = useCallback(async (box: Mailbox) => {
    if (syncingId) return;
    setSyncingId(box.id);
    setSyncError("");
    setSyncStatus("");
    try {
      const result = await api<{ sync?: { inserted?: number; complete?: boolean } }>(`/mailboxes/${box.id}/sync`, "POST", {});
      const inserted = result.sync?.inserted ?? 0;
      setSyncStatus(inserted > 0 ? `${box.address}：新增 ${inserted} 封邮件` : `${box.address}：已是最新`);
      onInboxRefresh();
    } catch (failure) {
      setSyncError(`${box.address}：${errorMessage(failure)}`);
    } finally {
      setSyncingId(null);
    }
  }, [syncingId, onInboxRefresh]);

  const reset = useCallback(() => {
    setProviders([]);
    setMailboxes([]);
    setAccounts([]);
    setCatalogReady(false);
    setRailCounts({});
    setSelection({ view: "inbox", mailboxId: "", accountId: "", nonce: "init" });
    setSyncingId(null);
    setSyncStatus("");
    setSyncError("");
    setLoadError("");
    setDrawerOpen(false);
    setCreateOpen(false);
    setLastCreated(null);
  }, []);

  return {
    providers,
    mailboxes,
    accounts,
    catalogReady,
    railCounts,
    selection,
    syncingId,
    syncStatus,
    syncError,
    loadError,
    drawerOpen,
    setDrawerOpen,
    createOpen,
    setCreateOpen,
    lastCreated,
    setLastCreated,
    creation,
    bumpCatalog,
    refreshAccounts,
    selectView,
    selectMailbox,
    selectAccount,
    clearSelection,
    syncMailbox,
    reset,
  };
}
