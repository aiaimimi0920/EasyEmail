import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, type Mailbox } from "./api";
import type { InboxScopeFilter } from "./InboxTopTools";
import { mailboxExpired } from "./mailbox-expiry";
import { sessionRetired } from "./session-transport";
import type { NormalSyncRequest } from "./normal-inbox";
import type { NormalAccount } from "./normal-accounts";

const POLL_INTERVAL_MS = 45_000;
const AUTO_SYNC_COOLDOWN_MS = 15_000;

interface SyncFailure {
  address: string;
  message: string;
}

async function runPool<T>(items: readonly T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++]!;
      await worker(current);
    }
  });
  await Promise.all(runners);
}

export function useInboxSync({
  userId,
  visible,
  catalogReady,
  filter,
  mailboxes,
  accounts,
  onSynced,
  onAccountsChanged,
  onNotice,
  onError,
}: {
  userId?: string;
  visible: boolean;
  catalogReady: boolean;
  filter: InboxScopeFilter;
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  onSynced: () => void;
  onAccountsChanged: () => void;
  onNotice: (message: string, tone?: "success" | "info" | "warning") => void;
  onError: (message: string) => void;
}) {
  const [syncing, setSyncing] = useState(false);
  const busyRef = useRef(false);
  const queuedManualRef = useRef(false);
  const lastSyncRef = useRef<{ startedAt: number; completedAt: number } | null>(null);
  const syncedBoxIdsRef = useRef<Set<string>>(new Set());
  const syncedAccIdsRef = useRef<Set<string>>(new Set());
  const accCursorRef = useRef(0);
  const boxCursorRef = useRef(0);
  const latestRef = useRef({ filter, mailboxes, accounts, onSynced, onAccountsChanged, onNotice, onError });
  latestRef.current = { filter, mailboxes, accounts, onSynced, onAccountsChanged, onNotice, onError };

  useEffect(() => {
    syncedBoxIdsRef.current.clear();
    syncedAccIdsRef.current.clear();
    accCursorRef.current = 0;
    boxCursorRef.current = 0;
    lastSyncRef.current = null;
  }, [userId]);

  const syncAccount = useCallback(async (acc: NormalAccount, changed: () => void, extraBatch = false): Promise<{ inserted: number; failure?: SyncFailure }> => {
    let total = 0;
    const maxBatches = extraBatch ? 2 : 1;
    for (let step = 0; step < maxBatches; step++) {
      try {
        const res = await api<{ request: NormalSyncRequest }>(
          `/normal-accounts/${acc.id}/sync`,
          "POST",
          { expectedRevision: acc.revision },
          { "idempotency-key": crypto.randomUUID() },
        );
        const req = res.request;
        if (req.state === "committed") {
          const stored = req.result?.stored ?? 0;
          total += stored;
          if (stored > 0 || req.result?.reset) changed();
          if (req.result?.complete || stored < 3) break;
          continue;
        }
        if (req.state === "failed") {
          const code = req.errorCode ?? "normal_sync_interrupted";
          if (code === "normal_account_changed") latestRef.current.onAccountsChanged();
          return { inserted: total, failure: { address: acc.emailAddress, message: errorMessage(new ApiError(502, code)) } };
        }
        break;
      } catch (err) {
        if (err instanceof ApiError && err.message === "normal_account_changed") latestRef.current.onAccountsChanged();
        return { inserted: total, failure: { address: acc.emailAddress, message: errorMessage(err) } };
      }
    }
    return { inserted: total };
  }, []);

  const syncMailbox = useCallback(async (box: Mailbox): Promise<{ inserted: number; failure?: SyncFailure }> => {
    try {
      const res = await api<{ sync?: { inserted?: number } }>(`/mailboxes/${box.id}/sync`, "POST", {});
      const inserted = res.sync?.inserted ?? 0;
      return { inserted };
    } catch (err) {
      return { inserted: 0, failure: { address: box.address, message: errorMessage(err) } };
    }
  }, []);

  const syncNow = useCallback(async (opts?: { manual?: boolean; poll?: boolean; filterOverride?: InboxScopeFilter; singleAccount?: NormalAccount }) => {
    const manual = Boolean(opts?.manual);
    if (busyRef.current) {
      if (manual) queuedManualRef.current = true;
      return;
    }
    const { filter: curFilter, mailboxes: curBoxes, accounts: curAccs, onSynced: refresh, onNotice: notify, onError: reportError } = latestRef.current;
    const activeFilter = opts?.filterOverride ?? curFilter;

    const usableBoxes = curBoxes
      .filter(b => b.releasedAt === null && b.status === "active" && !b.disabled && !b.paused && !mailboxExpired(b))
      .sort((a, b) => Number(a.providerId !== "self") - Number(b.providerId !== "self") || b.createdAt - a.createdAt);
    const usableAccs = curAccs.filter(a => !a.deleted && a.enabled && a.credentialConfigured);

    let targetBoxes: Mailbox[] = [];
    let targetAccs: NormalAccount[] = [];
    let singleLabel = "";

    if (opts?.singleAccount) {
      if (opts.singleAccount.enabled && opts.singleAccount.credentialConfigured && !opts.singleAccount.deleted) {
        targetAccs = [opts.singleAccount];
      }
    } else if (activeFilter.kind === "mailbox") {
      const found = usableBoxes.find(b => b.id === activeFilter.mailboxId);
      if (found) { targetBoxes = [found]; singleLabel = found.address; }
    } else if (activeFilter.kind === "account") {
      const raw = curAccs.find(a => a.id === activeFilter.accountId && !a.deleted);
      if (raw && (!raw.enabled || !raw.credentialConfigured)) {
        if (manual) {
          reportError(`${raw.emailAddress} 未授权或已停用，请在「账户」中检查邮箱授权和启用状态。`);
          refresh();
        }
        return;
      }
      if (raw) { targetAccs = [raw]; singleLabel = raw.emailAddress; }
    } else {
      const pickWindow = <T extends { id: string }>(
        pool: readonly T[],
        seen: Set<string>,
        cursor: { current: number },
        limit: number,
      ): T[] => {
        if (pool.length <= limit) return [...pool];
        const fresh = pool.filter(item => !seen.has(item.id));
        if (fresh.length >= limit) return fresh.slice(0, limit);
        const rest = pool.filter(item => seen.has(item.id));
        const picked = [...fresh];
        if (rest.length > 0) {
          const start = cursor.current % rest.length;
          const needed = limit - picked.length;
          for (let i = 0; i < needed; i++) picked.push(rest[(start + i) % rest.length]!);
          cursor.current = (start + needed) % rest.length;
        }
        return picked;
      };
      targetAccs = pickWindow(usableAccs, syncedAccIdsRef.current, accCursorRef, manual ? 6 : 4);
      targetBoxes = pickWindow(usableBoxes, syncedBoxIdsRef.current, boxCursorRef, manual ? 12 : 8);
    }

    const startedAt = Date.now();
    if (targetBoxes.length === 0 && targetAccs.length === 0) {
      if (manual || opts?.poll) {
        lastSyncRef.current = { startedAt, completedAt: startedAt };
        refresh();
      }
      if (manual) notify("已是最新", "info");
      return;
    }

    busyRef.current = true;
    setSyncing(true);
    if (manual) reportError("");
    let insertedTotal = 0;
    const failures: SyncFailure[] = [];
    // Coalesce fast completions, but don't hide new OTPs behind a slow provider.
    let pendingRefresh: number | undefined;
    let refreshed = false;
    const changed = () => {
      pendingRefresh ??= window.setTimeout(() => {
        pendingRefresh = undefined;
        refreshed = true;
        if (!sessionRetired()) refresh();
      }, 1000);
    };

    try {
      const extraBatch = activeFilter.kind === "account" || Boolean(opts?.singleAccount);
      const tasks: (() => Promise<void>)[] = [
        ...targetAccs.map(acc => async () => {
          syncedAccIdsRef.current.add(acc.id);
          const out = await syncAccount(acc, changed, extraBatch);
          insertedTotal += out.inserted;
          if (out.failure) failures.push(out.failure);
        }),
        ...targetBoxes.map(box => async () => {
          syncedBoxIdsRef.current.add(box.id);
          const out = await syncMailbox(box);
          if (out.inserted > 0) changed();
          insertedTotal += out.inserted;
          if (out.failure) failures.push(out.failure);
        }),
      ];
      await runPool(tasks, 3, fn => fn());
      if (sessionRetired()) return;
      lastSyncRef.current = { startedAt, completedAt: Date.now() };
      const reportManual = manual || queuedManualRef.current;
      if (pendingRefresh !== undefined || (!refreshed && (reportManual || opts?.poll))) refresh();
      queuedManualRef.current = false;
      if (reportManual) {
        if (failures.length > 0 && insertedTotal === 0) {
          const first = failures[0]!;
          reportError(`${first.address} 同步失败：${first.message}`);
        } else if (insertedTotal > 0) {
          notify(singleLabel ? `${singleLabel} 新增 ${insertedTotal} 封邮件` : `已收取 ${insertedTotal} 封新邮件`, "success");
          if (failures.length > 0) reportError(`${failures[0]!.address} 同步异常：${failures[0]!.message}`);
        } else {
          notify(singleLabel ? `${singleLabel} 已是最新` : "所有邮箱已是最新", "info");
        }
      } else if (!opts?.poll && failures.length === tasks.length && insertedTotal === 0) {
        notify("同步失败，当前显示缓存邮件", "warning");
      }
    } finally {
      window.clearTimeout(pendingRefresh);
      busyRef.current = false;
      setSyncing(false);
    }
  }, [syncAccount, syncMailbox]);

  // 1. Auto-sync once initial catalog loads or when a newly bound/created mailbox enters Inbox
  useEffect(() => {
    if (!userId || !visible || !catalogReady) return;
    const hasUnsyncedAcc = accounts.some(a => !a.deleted && a.enabled && a.credentialConfigured && !syncedAccIdsRef.current.has(a.id));
    const hasUnsyncedBox = mailboxes.some(
      b => b.releasedAt === null && b.status === "active" && !b.disabled && !b.paused && !mailboxExpired(b) && !syncedBoxIdsRef.current.has(b.id),
    );
    if (hasUnsyncedAcc || hasUnsyncedBox) {
      void syncNow({ manual: false });
    }
  }, [userId, visible, catalogReady, accounts, mailboxes, syncNow]);

  // 2. Auto-sync targeted mailbox/account when user switches filter
  const prevFilterKeyRef = useRef("all");
  useEffect(() => {
    const key = filter.kind === "mailbox" ? `m:${filter.mailboxId}` : filter.kind === "account" ? `a:${filter.accountId}` : filter.kind;
    if (prevFilterKeyRef.current === key) return;
    prevFilterKeyRef.current = key;
    if (!userId || !visible || !catalogReady) return;
    if (filter.kind === "mailbox" || filter.kind === "account") {
      void syncNow({ manual: false, filterOverride: filter });
    }
  }, [userId, visible, catalogReady, filter, syncNow]);

  // 3. Auto-sync on tab return (OTP workflow) + 45s foreground poll while Inbox is open
  useEffect(() => {
    if (!userId || !visible || !catalogReady || syncing) return;
    // Keep a start-to-start cadence, but give a slow sync its full cooldown after completion.
    const nextDelay = () => {
      const last = lastSyncRef.current;
      if (!last) return POLL_INTERVAL_MS;
      return Math.max(last.startedAt + POLL_INTERVAL_MS, last.completedAt + AUTO_SYNC_COOLDOWN_MS) - Date.now();
    };
    const poll = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      const last = lastSyncRef.current;
      if (last && Date.now() - last.completedAt < AUTO_SYNC_COOLDOWN_MS) {
        timer = window.setTimeout(poll, nextDelay());
        return;
      }
      timer = window.setTimeout(poll, POLL_INTERVAL_MS);
      void syncNow({ poll: true });
    };
    let timer = window.setTimeout(poll, nextDelay());
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [userId, visible, catalogReady, syncing, syncNow]);

  return { syncing, syncNow };
}
