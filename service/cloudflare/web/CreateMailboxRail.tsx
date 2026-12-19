import { Button, IconButton } from "@neuro/ui";

export interface AllocationProvider {
  id: string;
  type: string;
  allocation: { available: boolean; state: string; cooldownUntil: number | null };
  capabilities: { customPrefix: false | "preflight-required" };
}

export type CreateChannel = "automatic" | "history" | string;

const TYPE_META: Record<string, { label: string; color: string; short: string }> = {
  cloudflare: { label: "自建域名", color: "#F38020", short: "CF" },
  temporam: { label: "临时邮箱", color: "#38BDF8", short: "TM" },
  moemail: { label: "临时邮箱", color: "#F472B6", short: "ME" },
  duckmail: { label: "临时邮箱", color: "#FACC15", short: "DK" },
  gptmail: { label: "临时邮箱", color: "#10B981", short: "GP" },
  guerrillamail: { label: "临时邮箱", color: "#EF4444", short: "GM" },
  im215: { label: "临时邮箱", color: "#8B5CF6", short: "IM" },
};

export function providerTypeLabel(type: string): string {
  return TYPE_META[type]?.label ?? type;
}

export function CreateProviderIcon({ type, size = 15 }: { type: string; size?: number }) {
  if (type === "automatic") {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="var(--n-signal)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z" />
      <path d="M19 16v4m-2-2h4" />
    </svg>;
  }
  if (type === "history") {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M3.5 7l8.5 6 8.5-6" />
    </svg>;
  }
  const meta = TYPE_META[type];
  if (type === "cloudflare") {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 17.5h10.2a3.3 3.3 0 0 0 .5-6.56A5.2 5.2 0 0 0 7.6 9.6 3.8 3.8 0 0 0 7 17.5z" fill="#F38020" fillOpacity=".18" stroke="#F38020" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>;
  }
  const color = meta?.color ?? "#94A3B8";
  const short = meta?.short ?? type.slice(0, 2).toUpperCase();
  return <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
    <rect x="1" y="1" width="18" height="18" rx="4.5" fill={color} fillOpacity=".16" stroke={color} strokeOpacity=".55" strokeWidth="1.2" />
    <text x="10" y="13.2" textAnchor="middle" fill={color} fontSize="7.4" fontWeight="700" fontFamily="ui-monospace, SFMono-Regular, monospace">{short}</text>
  </svg>;
}

function providerStatusText(provider: AllocationProvider): { text: string; ready?: boolean; warn?: boolean } {
  if (provider.allocation.state === "cooling") return { text: "冷却中", warn: true };
  if (provider.allocation.state === "unconfigured") return { text: "未配置" };
  if (provider.allocation.available) return { text: "可用", ready: true };
  return { text: "不可用" };
}

export function CreateMailboxRail({
  providers,
  selected,
  disabled,
  refreshing,
  hasUnresolved,
  ownedCount,
  onSelect,
  onRefresh,
}: {
  providers: readonly AllocationProvider[];
  selected: CreateChannel;
  disabled: boolean;
  refreshing: boolean;
  hasUnresolved: boolean;
  ownedCount: number | null;
  onSelect(channel: CreateChannel): void;
  onRefresh(): void;
}) {
  return <aside className="ext-catalog-rail create-mailbox-rail" aria-label="创建邮箱通道">
    <div className="create-rail-header">
      <span>分配通道</span>
      <IconButton
        type="button"
        variant="quiet"
        compact
        label="刷新供应商状态"
        title="刷新供应商状态"
        disabled={refreshing}
        onClick={onRefresh}
        className="create-rail-refresh"
      >
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" />
        </svg>
      </IconButton>
    </div>

    <div className="ext-catalog-list" role="group" aria-label="邮箱供应商列表">
      {providers.map(provider => {
        const state = providerStatusText(provider);
        return <Button
          key={provider.id}
          type="button"
          variant="quiet"
          compact
          disabled={disabled}
          aria-pressed={selected === provider.id}
          data-unavailable={!provider.allocation.available ? "true" : undefined}
          className="ext-catalog-item"
          onClick={() => onSelect(provider.id)}
        >
          <CreateProviderIcon type={provider.type} size={15} />
          <span className="ext-catalog-item-name">{provider.id}</span>
          <span
            className="ext-catalog-item-kind"
            data-bound={state.ready ? "true" : undefined}
            data-warn={state.warn ? "true" : undefined}
          >
            {state.text}
          </span>
        </Button>;
      })}

      {providers.length > 0 && (
        <Button
          type="button"
          variant="quiet"
          compact
          disabled={disabled}
          aria-pressed={selected === "automatic"}
          className="ext-catalog-item"
          onClick={() => onSelect("automatic")}
        >
          <CreateProviderIcon type="automatic" size={15} />
          <span className="ext-catalog-item-name">自动分配</span>
          <span className="ext-catalog-item-kind">自动</span>
        </Button>
      )}
    </div>

    <div className="create-rail-footer">
      <Button
        type="button"
        variant="quiet"
        compact
        disabled={disabled}
        aria-pressed={selected === "history"}
        className="ext-catalog-item"
        onClick={() => onSelect("history")}
      >
        <CreateProviderIcon type="history" size={15} />
        <span className="ext-catalog-item-name">已创建邮箱</span>
        <span className="ext-catalog-item-kind" data-warn={hasUnresolved ? "true" : undefined}>
          {hasUnresolved ? "待确认" : ownedCount !== null ? String(ownedCount) : "—"}
        </span>
      </Button>
    </div>
  </aside>;
}
