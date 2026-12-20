import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage, type Mailbox, type Page } from "./api";
import type { AgentService } from "./agent-services-api";
import type { InboxProviderInfo } from "./InboxMailboxRail";
import type { NormalAccount } from "./normal-accounts";
import type { UnifiedMessageSummary } from "./normal-inbox";
import type { Outgoing } from "./outgoing";
import {
  buildAgentThreads,
  type AgentHubThread,
  type AgentSendSource,
  type AgentTimelineMessage,
  type RawOutgoingEntry,
} from "./agent-hub-model";

interface SmtpStatus {
  smtp?: { revision: number; enabled: boolean; current: boolean; credentialConfigured: boolean };
}

export interface AgentHubController {
  agents: AgentService[];
  sendSources: AgentSendSource[];
  threads: AgentHubThread[];
  bodies: Record<string, string>;
  loading: boolean;
  error: string;
  refresh: () => void;
  refreshAgents: () => void;
  loadBodies: (thread: AgentHubThread) => Promise<void>;
  dispatchTask: (params: {
    agent: AgentService;
    sourceId: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }) => Promise<void>;
  toggleThreadCompleted: (thread: AgentHubThread) => Promise<void>;
}

export function useAgentHub({
  userId,
  providers,
  mailboxes,
  accounts,
  loadWorkspace,
  outgoingRevision,
  inboxRevision,
  onOutgoingChanged,
}: {
  userId: string | undefined;
  providers: readonly InboxProviderInfo[];
  mailboxes: readonly Mailbox[];
  accounts: readonly NormalAccount[];
  loadWorkspace: boolean;
  outgoingRevision: number;
  inboxRevision: number;
  onOutgoingChanged: () => void;
}): AgentHubController {
  const [agents, setAgents] = useState<AgentService[]>([]);
  const [sendSources, setSendSources] = useState<AgentSendSource[]>([]);
  const [outgoingEntries, setOutgoingEntries] = useState<RawOutgoingEntry[]>([]);
  const [incomingItems, setIncomingItems] = useState<UnifiedMessageSummary[]>([]);
  const [bodies, setBodies] = useState<Record<string, string>>({});
  const [localCompleted, setLocalCompleted] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [agentRev, setAgentRev] = useState(0);
  const [syncRev, setSyncRev] = useState(0);
  const loadingBodies = useRef(new Set<string>());

  const activeMailboxes = useMemo(
    () => mailboxes.filter(box => box.releasedAt === null && box.status === "active" && !box.disabled && !box.paused && !box.expired),
    [mailboxes],
  );
  const activeAccounts = useMemo(
    () => accounts.filter(acc => !acc.deleted && acc.enabled),
    [accounts],
  );
  const accountKey = activeAccounts.map(acc => `${acc.id}:${acc.revision}`).join(",");
  const mailboxKey = activeMailboxes.map(box => box.id).join(",");
  const sendableProviderKey = providers.filter(p => p.capabilities?.send).map(p => p.id).join(",");

  const refreshAgents = useCallback(() => setAgentRev(v => v + 1), []);
  const refresh = useCallback(() => {
    setAgentRev(v => v + 1);
    setSyncRev(v => v + 1);
  }, []);

  useEffect(() => {
    if (!userId) {
      setAgents([]);
      setSendSources([]);
      setOutgoingEntries([]);
      setIncomingItems([]);
      setBodies({});
      setLocalCompleted(new Set());
      setError("");
      return;
    }
    let active = true;
    api<Page<AgentService>>("/agent-services?limit=100")
      .then(page => { if (active) setAgents(page.items); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, [userId, agentRev]);

  useEffect(() => {
    if (!userId || !loadWorkspace) return;
    let active = true;
    Promise.allSettled(
      activeAccounts.map(async acc => {
        const res = await api<SmtpStatus>(`/normal-accounts/${acc.id}/smtp`);
        return { acc, smtp: res.smtp };
      }),
    ).then((smtpResults) => {
      if (!active) return;
      const sendableProviders = new Set(providers.filter(p => p.capabilities?.send).map(p => p.id));
      const sources: AgentSendSource[] = [];
      for (const outcome of smtpResults) {
        if (outcome.status !== "fulfilled") continue;
        const { acc, smtp } = outcome.value;
        if (smtp && smtp.enabled && smtp.current && smtp.credentialConfigured) {
          sources.push({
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
      for (const box of activeMailboxes) {
        if (!sendableProviders.has(box.providerId)) continue;
        sources.push({
          id: `platform:${box.id}`,
          kind: "platform",
          address: box.address,
          label: `${box.address}（平台邮箱）`,
          mailboxId: box.id,
        });
      }
      setSendSources(sources);
    });
    return () => { active = false; };
  }, [userId, loadWorkspace, sendableProviderKey, mailboxKey, accountKey, syncRev]);

  useEffect(() => {
    if (!userId || !loadWorkspace || agents.length === 0) {
      if (!userId || agents.length === 0) {
        setOutgoingEntries([]);
        setIncomingItems([]);
      }
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    const outgoingCalls = [
      api<Page<Outgoing>>("/outgoing?limit=50").then(page =>
        page.items.map<RawOutgoingEntry>(item => ({
          item,
          sourceKind: "platform",
          sourceId: `platform:${item.mailboxId ?? ""}`,
          detailPath: `/outgoing/${item.id}`,
        })),
      ),
      ...activeAccounts.map(acc =>
        api<Page<Outgoing>>(`/normal-accounts/${acc.id}/outgoing?limit=50`).then(page =>
          page.items.map<RawOutgoingEntry>(item => ({
            item,
            sourceKind: "normal",
            sourceId: `normal:${acc.id}`,
            accountId: acc.id,
            detailPath: `/normal-accounts/${acc.id}/outgoing/${item.id}`,
          })),
        ),
      ),
    ];
    Promise.all([
      Promise.allSettled(outgoingCalls),
      api<Page<UnifiedMessageSummary>>("/messages?sources=all&folder=all&limit=100").catch(() => ({ items: [] as UnifiedMessageSummary[], nextCursor: null })),
    ]).then(([outSettled, inPage]) => {
      if (!active) return;
      const mergedOut: RawOutgoingEntry[] = [];
      for (const outcome of outSettled) {
        if (outcome.status === "fulfilled") mergedOut.push(...outcome.value);
      }
      setOutgoingEntries(mergedOut);
      setIncomingItems(inPage.items);
    }).catch(failure => {
      if (active) setError(errorMessage(failure));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [userId, loadWorkspace, agents.length, accountKey, outgoingRevision, inboxRevision, syncRev]);

  const threads = useMemo(
    () => buildAgentThreads(agents, outgoingEntries, incomingItems, sendSources, localCompleted),
    [agents, outgoingEntries, incomingItems, sendSources, localCompleted],
  );

  const loadBodies = useCallback(async (thread: AgentHubThread) => {
    const pendingMsgs = thread.messages.filter(msg => !bodies[msg.key] && !loadingBodies.current.has(msg.key));
    if (!pendingMsgs.length) return;
    for (const msg of pendingMsgs) loadingBodies.current.add(msg.key);
    const results = await Promise.allSettled(
      pendingMsgs.map(async (msg: AgentTimelineMessage) => {
        if (msg.direction === "outgoing") {
          const res = await api<{ outgoing?: { text?: string } }>(msg.detailPath);
          return { key: msg.key, text: res.outgoing?.text || msg.snippet };
        }
        const res = await api<{ message?: { textBody?: string; htmlBody?: string } }>(msg.detailPath);
        const raw = res.message?.textBody?.trim() || res.message?.htmlBody?.replace(/<[^>]+>/g, " ").trim() || msg.snippet;
        return { key: msg.key, text: raw };
      }),
    );
    const patch: Record<string, string> = {};
    for (let i = 0; i < pendingMsgs.length; i++) {
      loadingBodies.current.delete(pendingMsgs[i]!.key);
      const outcome = results[i];
      if (outcome?.status === "fulfilled") patch[outcome.value.key] = outcome.value.text;
    }
    if (Object.keys(patch).length) setBodies(prev => ({ ...prev, ...patch }));
  }, [bodies]);

  const dispatchTask = useCallback(async ({
    agent,
    sourceId,
    subject,
    text,
    idempotencyKey,
  }: {
    agent: AgentService;
    sourceId: string;
    subject: string;
    text: string;
    idempotencyKey: string;
  }) => {
    const source = sendSources.find(item => item.id === sourceId);
    if (!source) throw new Error("请先选择可用的发件邮箱");
    if (source.kind === "normal") {
      await api(
        `/normal-accounts/${source.accountId}/send`,
        "POST",
        {
          expectedRevision: source.accountRevision,
          smtpRevision: source.smtpRevision,
          to: [agent.emailAddress],
          subject,
          text,
        },
        { "idempotency-key": idempotencyKey },
      );
    } else {
      await api(
        `/mailboxes/${source.mailboxId}/outgoing`,
        "POST",
        { to: [agent.emailAddress], subject, text },
        { "idempotency-key": idempotencyKey },
      );
    }
    onOutgoingChanged();
    setSyncRev(v => v + 1);
  }, [sendSources, onOutgoingChanged]);

  const toggleThreadCompleted = useCallback(async (thread: AgentHubThread) => {
    const nextCompleted = thread.state !== "completed";
    setLocalCompleted(prev => {
      const copy = new Set(prev);
      if (nextCompleted) copy.add(thread.id);
      else copy.delete(thread.id);
      return copy;
    });
    const platformReplies = thread.messages.filter(m => m.direction === "incoming" && m.sourceKind === "platform" && m.mailboxId);
    if (platformReplies.length > 0) {
      await Promise.allSettled(
        platformReplies.map(msg =>
          api(`/mailboxes/${msg.mailboxId}/messages/${msg.messageId}`, "PATCH", { archived: nextCompleted }),
        ),
      );
      setSyncRev(v => v + 1);
    }
  }, []);

  return {
    agents,
    sendSources,
    threads,
    bodies,
    loading,
    error,
    refresh,
    refreshAgents,
    loadBodies,
    dispatchTask,
    toggleThreadCompleted,
  };
}
