import type { AgentService } from "./agent-services-api";
import type { Outgoing } from "./outgoing";
import type { UnifiedMessageSummary } from "./normal-inbox";

export type AgentNavKey = "all" | "open" | "completed" | `agent:${string}`;

export interface AgentPlatformPreset {
  id: "muse" | "agentmail" | "clawemail" | "workbuddy" | "email_agent";
  label: string;
  badge: string;
  color: string;
  bg: string;
  namePlaceholder: string;
  emailPlaceholder: string;
}

export const AGENT_PLATFORM_PRESETS: readonly AgentPlatformPreset[] = [
  {
    id: "muse",
    label: "Meta Muse Mail",
    badge: "M",
    color: "#a371f7",
    bg: "rgba(163, 113, 247, 0.16)",
    namePlaceholder: "Meta Muse 助手",
    emailPlaceholder: "ops@muse.ai",
  },
  {
    id: "agentmail",
    label: "AgentMail",
    badge: "A",
    color: "#58a6ff",
    bg: "rgba(88, 166, 255, 0.16)",
    namePlaceholder: "AgentMail 节点",
    emailPlaceholder: "runner@agentmail.to",
  },
  {
    id: "clawemail",
    label: "ClawEmail",
    badge: "C",
    color: "#f0883e",
    bg: "rgba(240, 136, 62, 0.16)",
    namePlaceholder: "ClawEmail 代理",
    emailPlaceholder: "assistant@claw.163.com",
  },
  {
    id: "workbuddy",
    label: "WorkBuddy",
    badge: "W",
    color: "#3fb950",
    bg: "rgba(63, 185, 80, 0.16)",
    namePlaceholder: "WorkBuddy 助理",
    emailPlaceholder: "bot@workbuddy.ai",
  },
  {
    id: "email_agent",
    label: "自定义",
    badge: "E",
    color: "#8b949e",
    bg: "rgba(139, 148, 158, 0.16)",
    namePlaceholder: "自定义邮件 Agent",
    emailPlaceholder: "agent@example.com",
  },
];

export function presetForAgent(serviceKind: string, emailAddress = ""): AgentPlatformPreset {
  const byKind = AGENT_PLATFORM_PRESETS.find(item => item.id === serviceKind);
  if (byKind && byKind.id !== "email_agent") return byKind;
  const lower = emailAddress.toLowerCase();
  if (lower.endsWith("@muse.ai") || lower.endsWith("@musi.ai")) return AGENT_PLATFORM_PRESETS[0]!;
  if (lower.endsWith("@agentmail.to") || lower.endsWith("@agentmail.cc")) return AGENT_PLATFORM_PRESETS[1]!;
  if (lower.endsWith("@claw.163.com")) return AGENT_PLATFORM_PRESETS[2]!;
  if (lower.includes("workbuddy")) return AGENT_PLATFORM_PRESETS[3]!;
  return AGENT_PLATFORM_PRESETS[4]!;
}

export interface AgentSendSource {
  id: string;
  kind: "platform" | "normal";
  address: string;
  label: string;
  mailboxId?: string;
  accountId?: string;
  accountRevision?: number;
  smtpRevision?: number;
}

export interface AgentDispatchPrefill {
  agentId?: string;
  senderId?: string;
  subject?: string;
  text?: string;
}

export interface AgentTimelineMessage {
  key: string;
  direction: "outgoing" | "incoming";
  timestamp: number;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  body?: string;
  detailPath: string;
  stateLabel?: string;
  sourceKind: "platform" | "normal";
  mailboxId?: string;
  accountId?: string;
  messageId: string;
  archived?: boolean;
}

export interface AgentHubThread {
  id: string;
  agent: AgentService;
  subject: string;
  senderAddress: string;
  senderSourceId: string | null;
  state: "open" | "completed";
  hasReply: boolean;
  updatedAt: number;
  messages: AgentTimelineMessage[];
}

export function extractEmailAddress(raw: string): string {
  const bracket = /<([^<>\s]+@[^<>\s]+)>/.exec(raw);
  if (bracket) return bracket[1]!.trim().toLowerCase();
  const bare = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(raw);
  return bare ? bare[0].trim().toLowerCase() : raw.trim().toLowerCase();
}

export function normalizeThreadSubject(subject: string): string {
  let current = subject.trim();
  while (/^(?:re|fwd|fw|回复|转发)\s*[:：]\s*/i.test(current)) {
    current = current.replace(/^(?:re|fwd|fw|回复|转发)\s*[:：]\s*/i, "").trim();
  }
  return current || "（无主题）";
}

export interface RawOutgoingEntry {
  item: Outgoing;
  sourceKind: "platform" | "normal";
  sourceId: string;
  accountId?: string;
  detailPath: string;
}

export function buildAgentThreads(
  agents: readonly AgentService[],
  outgoingEntries: readonly RawOutgoingEntry[],
  incomingItems: readonly UnifiedMessageSummary[],
  sendSources: readonly AgentSendSource[],
  localCompleted: ReadonlySet<string>,
): AgentHubThread[] {
  const byEmail = new Map<string, AgentService>();
  for (const agent of agents) {
    byEmail.set(agent.emailAddress.trim().toLowerCase(), agent);
  }
  const sourceByAddress = new Map<string, string>();
  for (const src of sendSources) {
    sourceByAddress.set(src.address.trim().toLowerCase(), src.id);
  }

  const groups = new Map<string, {
    agent: AgentService;
    subject: string;
    senderAddress: string;
    senderSourceId: string | null;
    messages: AgentTimelineMessage[];
  }>();

  function addMessage(agent: AgentService, subject: string, senderAddress: string, senderSourceId: string | null, msg: AgentTimelineMessage) {
    const norm = normalizeThreadSubject(subject);
    const groupKey = `${agent.id}::${norm.toLowerCase()}`;
    const existing = groups.get(groupKey);
    if (existing) {
      if (!existing.messages.some(item => item.key === msg.key)) existing.messages.push(msg);
      if (!existing.senderSourceId && senderSourceId) existing.senderSourceId = senderSourceId;
      if (!existing.senderAddress && senderAddress) existing.senderAddress = senderAddress;
      return;
    }
    groups.set(groupKey, {
      agent,
      subject: norm,
      senderAddress,
      senderSourceId,
      messages: [msg],
    });
  }

  for (const entry of outgoingEntries) {
    const recipients = Array.isArray(entry.item.to) ? entry.item.to : [entry.item.to];
    for (const rawTo of recipients) {
      const addr = extractEmailAddress(String(rawTo || ""));
      const agent = byEmail.get(addr);
      if (!agent) continue;
      const fromAddr = extractEmailAddress(entry.item.from);
      const stateLabel = entry.item.state === "accepted" ? "已发送"
        : entry.item.state === "rejected" ? "发送失败"
        : entry.item.state === "pending" ? "发送中" : "待核对";
      addMessage(agent, entry.item.subject || "", fromAddr, entry.sourceId, {
        key: `out:${entry.sourceKind}:${entry.item.id}`,
        direction: "outgoing",
        timestamp: entry.item.createdAt,
        from: fromAddr,
        to: agent.emailAddress,
        subject: entry.item.subject || "（无主题）",
        snippet: entry.item.contentPurgedAt !== null ? "发送内容已清除" : (entry.item.subject || "（无主题）"),
        detailPath: entry.detailPath,
        stateLabel,
        sourceKind: entry.sourceKind,
        accountId: entry.accountId,
        messageId: entry.item.id,
      });
    }
  }

  for (const item of incomingItems) {
    const senderAddr = extractEmailAddress(item.sender);
    const agent = byEmail.get(senderAddr);
    if (!agent) continue;
    const recipientAddr = extractEmailAddress(item.recipient || item.mailboxAddress || "");
    const sourceId = sourceByAddress.get(recipientAddr) ?? null;
    const isNormal = item.sourceKind === "normal";
    const detailPath = isNormal
      ? `/normal-accounts/${item.accountId}/messages/${item.id}`
      : `/mailboxes/${item.mailboxId}/messages/${item.id}`;
    addMessage(agent, item.subject || "", recipientAddr, sourceId, {
      key: `in:${isNormal ? "normal" : "platform"}:${item.id}`,
      direction: "incoming",
      timestamp: item.receivedAt ?? item.observedAt,
      from: agent.emailAddress,
      to: recipientAddr,
      subject: item.subject || "（无主题）",
      snippet: item.snippet || item.subject || "（无主题）",
      detailPath,
      sourceKind: isNormal ? "normal" : "platform",
      mailboxId: isNormal ? undefined : item.mailboxId,
      accountId: isNormal ? item.accountId : undefined,
      messageId: item.id,
      archived: isNormal ? item.platformState.archived : item.archived,
    });
  }

  const threads: AgentHubThread[] = [];
  for (const [id, group] of groups.entries()) {
    group.messages.sort((a, b) => a.timestamp - b.timestamp);
    const incoming = group.messages.filter(m => m.direction === "incoming");
    const last = group.messages[group.messages.length - 1]!;
    const allIncomingArchived = incoming.length > 0 && incoming.every(m => m.archived);
    const completed = localCompleted.has(id) || allIncomingArchived;
    threads.push({
      id,
      agent: group.agent,
      subject: group.subject,
      senderAddress: group.senderAddress,
      senderSourceId: group.senderSourceId ?? sourceByAddress.get(group.senderAddress) ?? sendSources[0]?.id ?? null,
      state: completed ? "completed" : "open",
      hasReply: incoming.length > 0,
      updatedAt: last.timestamp,
      messages: group.messages,
    });
  }
  threads.sort((a, b) => b.updatedAt - a.updatedAt);
  return threads;
}
