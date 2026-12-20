import { Button, Notice } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { dateText, type Compose, type Mailbox } from "./api";
import type { NormalAccount } from "./normal-accounts";
import { providerMeta } from "./CreateMailboxRail";
import type { InboxProviderInfo } from "./InboxMailboxRail";

export function InboxMailboxStrip({
  mailbox,
  account,
  providers,
  syncing,
  syncStatus,
  syncError,
  onSync,
  onCompose,
}: {
  mailbox: Mailbox | null;
  account: NormalAccount | null;
  providers: readonly InboxProviderInfo[];
  syncing: boolean;
  syncStatus: string;
  syncError: string;
  onSync(mailbox: Mailbox): void;
  onCompose: Compose;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    setCopied(false);
  }, [mailbox?.id, account?.id]);

  if (!mailbox && !account && !syncError && !syncStatus) return null;

  const address = mailbox?.address ?? account?.emailAddress ?? "";
  const meta = mailbox ? providerMeta(providers.find(item => item.id === mailbox.providerId)?.type ?? mailbox.providerId) : null;
  const subtext = mailbox
    ? `${meta?.label ?? mailbox.providerId} · ${mailbox.expiresAt !== null ? `至 ${dateText(mailbox.expiresAt)}` : (meta?.shortLifetime ?? "可用")}`
    : account
      ? `${account.displayName || "外部邮箱"} · ${account.authentication === "google-oauth2" ? "Google OAuth" : "IMAP"}`
      : "";
  const usable = Boolean(mailbox && mailbox.status === "active" && !mailbox.disabled && !mailbox.paused && !mailbox.expired && mailbox.releasedAt === null);

  async function copyAddress() {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore if clipboard unavailable.
    }
  }

  return <>
    {(mailbox || account) && (
      <div className="inbox-context-strip" role="region" aria-label="当前选中邮箱">
        <div className="inbox-context-meta">
          <code className="inbox-context-addr"><bdi>{address}</bdi></code>
          <small className="inbox-context-sub">{subtext}</small>
        </div>
        <div className="inbox-context-acts">
          <Button type="button" variant="secondary" compact onClick={() => void copyAddress()}>
            {copied ? "已复制" : "复制"}
          </Button>
          {mailbox && usable && (
            <Button type="button" variant="secondary" compact disabled={syncing} onClick={() => onSync(mailbox)}>
              {syncing ? "收信中…" : "收信"}
            </Button>
          )}
          {mailbox && usable && (
            <Button type="button" variant="quiet" compact onClick={() => onCompose(mailbox.id)}>
              写信
            </Button>
          )}
        </div>
      </div>
    )}
    {syncStatus && <Notice role="status" tone="info" className="inbox-sync-notice">{syncStatus}</Notice>}
    {syncError && <Notice role="alert" tone="danger" className="inbox-sync-notice">{syncError}</Notice>}
  </>;
}
