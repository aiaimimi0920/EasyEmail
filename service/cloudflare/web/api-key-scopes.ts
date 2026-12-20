export type ApiKeyScopeMode = "full" | "readonly" | "custom";

export type ApiKeyScopeGroupId = "mail-read" | "mail-send" | "mail-manage" | "agent" | "ai";

export interface ApiKeyScopeGroup {
  id: ApiKeyScopeGroupId;
  label: string;
  scopes: readonly string[];
}

export const API_KEY_SCOPE_GROUPS: readonly ApiKeyScopeGroup[] = [
  {
    id: "mail-read",
    label: "邮件只读",
    scopes: [
      "mailboxes:read", "messages:read", "attachments:read", "drafts:read",
      "labels:read", "folders:read", "contacts:read", "subscriptions:read",
      "mail-accounts:read", "rules:read", "calendar:read",
    ],
  },
  {
    id: "mail-send",
    label: "发信与草稿",
    scopes: [
      "messages:send", "messages:schedule", "drafts:write", "attachments:write",
      "mail-accounts:send", "mail-accounts:schedule",
    ],
  },
  {
    id: "mail-manage",
    label: "邮箱管理",
    scopes: [
      "mailboxes:write", "mailboxes:delete", "mailboxes:remote-delete",
      "messages:write", "messages:delete", "messages:remote-delete",
      "labels:write", "folders:write", "contacts:write", "subscriptions:write",
      "mail-accounts:write", "mail-accounts:sync", "mail-accounts:remote-flags",
      "mail-accounts:remote-move", "mail-accounts:remote-delete",
      "rules:write", "calendar:write",
    ],
  },
  {
    id: "agent",
    label: "Agent 自动化",
    scopes: [
      "agent-services:read", "agent-services:write",
      "agent-accounts:read", "agent-accounts:write", "agent-accounts:sync",
      "agent-tasks:read", "agent-tasks:send",
      "agent-inbox:read", "agent-inbox:review",
      "agent-threads:write", "agent-threads:send", "agent-inbox:automate",
      "workbuddy:read", "workbuddy:write",
    ],
  },
  {
    id: "ai",
    label: "AI 与翻译",
    scopes: ["ai:read", "ai:write", "ai:execute"],
  },
];

export const ALL_KEY_SCOPES: readonly string[] = API_KEY_SCOPE_GROUPS.flatMap(group => group.scopes);

export const READ_ONLY_KEY_SCOPES: readonly string[] = ALL_KEY_SCOPES.filter(scope => scope.endsWith(":read"));

export const DEFAULT_CUSTOM_SCOPE_GROUPS: readonly ApiKeyScopeGroupId[] = ["mail-read", "mail-send"];

export const SCOPE_MODE_OPTIONS: readonly { value: ApiKeyScopeMode; label: string }[] = [
  { value: "full", label: "全部权限" },
  { value: "readonly", label: "只读" },
  { value: "custom", label: "自定义" },
];

export type ApiKeyExpiryOption = "never" | "7" | "30" | "90";

export const KEY_EXPIRY_OPTIONS: readonly { value: ApiKeyExpiryOption; label: string }[] = [
  { value: "never", label: "永不过期" },
  { value: "7", label: "7 天" },
  { value: "30", label: "30 天" },
  { value: "90", label: "90 天" },
];

export function resolveKeyScopes(mode: ApiKeyScopeMode, customGroups: readonly ApiKeyScopeGroupId[]): string[] {
  if (mode === "full") return [...ALL_KEY_SCOPES];
  if (mode === "readonly") return [...READ_ONLY_KEY_SCOPES];
  const selected = new Set(customGroups);
  const scopes: string[] = [];
  for (const group of API_KEY_SCOPE_GROUPS) {
    if (selected.has(group.id)) scopes.push(...group.scopes);
  }
  return scopes;
}

export interface ScopeSummary {
  label: string;
  title: string;
  kind: "badge" | "modules" | "raw";
  tone?: "ok";
}

export function summarizeKeyScopes(scopes: readonly string[]): ScopeSummary {
  const unique = new Set(scopes);
  const title = scopes.join(", ");
  if (ALL_KEY_SCOPES.every(scope => unique.has(scope))) {
    return { label: "全部权限", title, kind: "badge", tone: "ok" };
  }
  if (unique.size === READ_ONLY_KEY_SCOPES.length && READ_ONLY_KEY_SCOPES.every(scope => unique.has(scope))) {
    return { label: "只读", title, kind: "badge" };
  }
  const matched = API_KEY_SCOPE_GROUPS.filter(group => group.scopes.every(scope => unique.has(scope)));
  const covered = new Set(matched.flatMap(group => group.scopes));
  if (matched.length > 0 && covered.size === unique.size) {
    return { label: matched.map(group => group.label).join(" · "), title, kind: "modules" };
  }
  if (scopes.length <= 3) {
    return { label: scopes.join(" · "), title, kind: "raw" };
  }
  const partial = API_KEY_SCOPE_GROUPS
    .filter(group => group.scopes.some(scope => unique.has(scope)))
    .map(group => group.label);
  const label = partial.length > 0 ? `${partial.join(" · ")}（${scopes.length} 项）` : `${scopes.length} 项权限`;
  return { label, title, kind: "modules" };
}
