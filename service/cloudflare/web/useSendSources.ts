import { useEffect, useMemo, useState } from "react";
import { api, type Mailbox } from "./api";
import type { InboxProviderInfo } from "./InboxMailboxRail";
import type { NormalAccount } from "./normal-accounts";
import type { AgentSendSource } from "./agent-hub-model";
import { mailboxExpired } from "./mailbox-expiry";

interface SmtpStatus {
  smtp?: { revision: number; enabled: boolean; current: boolean; credentialConfigured: boolean };
}

export function useSendSources({
  userId,
  providers,
  mailboxes,
  accounts,
  enabled,
}: {
  userId: string | undefined;
  providers: readonly InboxProviderInfo[];
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  enabled: boolean;
}): AgentSendSource[] {
  const [fetchedSmtp, setFetchedSmtp] = useState<Record<string, SmtpStatus["smtp"]>>({});

  const activeMailboxes = useMemo(
    () => mailboxes.filter(box => box.releasedAt === null && box.status === "active" && !box.disabled && !box.paused && !mailboxExpired(box)),
    [mailboxes],
  );
  const activeAccounts = useMemo(
    () => accounts.filter(acc => !acc.deleted && acc.enabled),
    [accounts],
  );
  const missingSmtpAccounts = useMemo(
    () => activeAccounts.filter(acc => acc.smtp === undefined),
    [activeAccounts],
  );
  const missingKey = missingSmtpAccounts.map(acc => `${acc.id}:${acc.revision}`).join(",");

  useEffect(() => {
    if (!userId || !enabled) {
      if (!userId) setFetchedSmtp({});
      return;
    }
    if (!missingSmtpAccounts.length) return;
    let mounted = true;
    Promise.allSettled(
      missingSmtpAccounts.map(async acc => {
        const res = await api<SmtpStatus>(`/normal-accounts/${acc.id}/smtp`);
        return { id: acc.id, smtp: res.smtp };
      }),
    ).then(results => {
      if (!mounted) return;
      const patch: Record<string, SmtpStatus["smtp"]> = {};
      for (const outcome of results) {
        if (outcome.status === "fulfilled") patch[outcome.value.id] = outcome.value.smtp;
      }
      setFetchedSmtp(prev => ({ ...prev, ...patch }));
    });
    return () => { mounted = false; };
  }, [userId, enabled, missingKey]);

  const normalSources = useMemo(() => {
    if (!userId || !enabled) return [];
    const next: AgentSendSource[] = [];
    for (const acc of activeAccounts) {
      const smtp = acc.smtp ?? fetchedSmtp[acc.id];
      if (smtp && smtp.enabled && smtp.current && smtp.credentialConfigured) {
        next.push({
          id: `normal:${acc.id}`,
          kind: "normal",
          address: acc.emailAddress,
          label: `${acc.emailAddress}（外部 SMTP）`,
          accountId: acc.id,
          accountRevision: acc.revision,
          smtpRevision: smtp.revision,
        });
      }
    }
    return next;
  }, [userId, enabled, activeAccounts, fetchedSmtp]);

  return useMemo(() => {
    const sendableProviders = new Set(providers.filter(p => p.capabilities?.send).map(p => p.id));
    const platformSources: AgentSendSource[] = [];
    for (const box of activeMailboxes) {
      if (!sendableProviders.has(box.providerId)) continue;
      platformSources.push({
        id: `platform:${box.id}`,
        kind: "platform",
        address: box.address,
        label: `${box.address}（平台邮箱）`,
        mailboxId: box.id,
      });
    }
    return [...platformSources, ...normalSources];
  }, [providers, activeMailboxes, normalSources]);
}
