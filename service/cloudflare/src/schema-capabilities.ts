export type OptionalScheduledTable =
  | "agent_followups"
  | "agent_inbox_automation"
  | "board_tasks"
  | "naccount_auth_codes";

const MISSING_TABLE_PATTERNS: Readonly<Record<OptionalScheduledTable, RegExp>> = {
  agent_followups: /\bno such table:\s*(?:main\.)?["'`]?agent_followups["'`]?(?:\b|$)/i,
  agent_inbox_automation: /\bno such table:\s*(?:main\.)?["'`]?agent_inbox_automation["'`]?(?:\b|$)/i,
  board_tasks: /\bno such table:\s*(?:main\.)?["'`]?board_tasks["'`]?(?:\b|$)/i,
  naccount_auth_codes: /\bno such table:\s*(?:main\.)?["'`]?naccount_auth_codes["'`]?(?:\b|$)/i,
};

// Matches only SQLite/D1 missing-table preparation errors for the exact optional migration table.
// Transient transport/lock errors and missing base tables never match and always propagate.
export function isMissingTableError(error: unknown, table: OptionalScheduledTable): boolean {
  const pattern = MISSING_TABLE_PATTERNS[table];
  if (typeof error === "string") return pattern.test(error);
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    const message = (current as { message?: unknown }).message;
    if (typeof message === "string" && pattern.test(message)) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}
