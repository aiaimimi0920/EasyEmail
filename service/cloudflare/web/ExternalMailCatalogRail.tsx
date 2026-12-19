import { Button, Input } from "@neuro/ui";
import { useState } from "react";
import { ExternalProviderIcon } from "./ExternalMailIcons";
import type { ExternalMailProvider } from "./external-mail-providers";

export function ExternalMailCatalogRail({
  providers,
  selectedId,
  disabled,
  onSelect,
}: {
  providers: readonly ExternalMailProvider[];
  selectedId: string;
  disabled: boolean;
  onSelect(provider: ExternalMailProvider): void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = providers.filter(provider => {
    if (!needle) return true;
    const hosts = provider.variantEndpoints.map(ep => ep.hostname).join(" ");
    const domains = provider.preset?.domains.join(" ") ?? "";
    return `${provider.title} ${provider.subtitle} ${hosts} ${domains}`.toLowerCase().includes(needle);
  });

  return <aside className="ext-catalog-rail" aria-label="外部邮箱服务商目录">
    <div className="ext-catalog-search">
      <Input
        compact
        type="search"
        disabled={disabled}
        aria-label="搜索服务商"
        placeholder="搜索服务商…"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
    </div>

    <div className="ext-catalog-list" role="group" aria-label="服务商列表">
      {visible.map(provider => {
        const active = provider.id === selectedId;
        const boundCount = provider.protocol === "workbuddy"
          ? provider.workbuddyAccounts.length
          : provider.boundAccounts.filter(row => row.enabled && row.credentialConfigured).length;
        const unavailable = provider.protocol === "standard" && !provider.endpoint;
        return <Button
          key={provider.id}
          type="button"
          variant="quiet"
          compact
          disabled={disabled}
          aria-pressed={active}
          data-unavailable={unavailable ? "true" : undefined}
          className="ext-catalog-item"
          onClick={() => onSelect(provider)}
        >
          <ExternalProviderIcon icon={provider.icon} size={15} />
          <span className="ext-catalog-item-name">{provider.title}</span>
          <span className="ext-catalog-item-kind" data-bound={boundCount > 0 ? "true" : undefined}>
            {boundCount > 0 ? `已绑 ${boundCount}` : provider.kindLabel}
          </span>
        </Button>;
      })}
      {visible.length === 0 && <div className="ext-catalog-empty">无匹配服务商</div>}
    </div>
  </aside>;
}
