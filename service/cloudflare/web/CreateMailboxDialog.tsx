import { Badge, Button, Dialog, Field, Input, Notice, Select } from "@neuro/ui";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, dateText, errorMessage, type Compose, type Mailbox, type Page } from "./api";
import type { Creation } from "./creation-api";
import { CreationAcknowledgement } from "./CreationHistory";
import { CreateMailboxHistoryPane } from "./CreateMailboxHistoryPane";
import {
  CreateMailboxRail,
  CreateProviderIcon,
  providerMeta,
  type AllocationProvider,
  type CreateChannel,
} from "./CreateMailboxRail";
import type { useMailboxCreation } from "./useMailboxCreation";

interface CustomPrefix {
  enabled: boolean;
  minLength: number;
  maxLength: number;
  domains: string[];
}

export interface CreateMailboxDialogProps {
  creation: ReturnType<typeof useMailboxCreation>;
  lastCreated: Mailbox | null;
  onCompose: Compose;
  onClose(): void;
}

export function CreateMailboxDialog({
  creation,
  lastCreated,
  onCompose,
  onClose,
}: CreateMailboxDialogProps) {
  const formId = useId();
  const [providers, setProviders] = useState<AllocationProvider[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [selected, setSelected] = useState<CreateChannel>("");
  const [domains, setDomains] = useState<string[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domain, setDomain] = useState("");
  const [autoDomain, setAutoDomain] = useState("");
  const [naming, setNaming] = useState<"random" | "custom">("random");
  const [prefix, setPrefix] = useState("");
  const [custom, setCustom] = useState<CustomPrefix | null>(null);
  const [customError, setCustomError] = useState("");
  const [ownedCount, setOwnedCount] = useState<number | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  const { pending, unresolved, recover } = creation;
  const selection = selected === "automatic" ? "automatic" : "manual";
  const providerId = selected !== "automatic" && selected !== "history" ? selected : "";
  const provider = providers.find(row => row.id === providerId) ?? null;

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    setCopied(false);
  }, [lastCreated?.id]);

  useEffect(() => {
    let active = true;
    api<{ items: AllocationProvider[] }>("/providers")
      .then(catalog => {
        if (!active) return;
        setProviders(catalog.items);
        setCatalogReady(true);
        setSelected(old => {
          if (old === "automatic" || old === "history") return old;
          if (old && catalog.items.some(item => item.id === old)) return old;
          return catalog.items.find(item => item.allocation.available)?.id ?? catalog.items[0]?.id ?? "";
        });
      })
      .catch(failure => {
        if (active) setError(errorMessage(failure));
      });
    return () => { active = false; };
  }, [refresh, creation.refresh]);

  useEffect(() => {
    let active = true;
    setHistoryError("");
    Promise.allSettled([
      api<Page<Creation>>("/mailbox-creations?state=unresolved&limit=1"),
      api<Page<Mailbox>>("/mailboxes?limit=25"),
    ]).then(([unresolvedResult, ownedResult]) => {
      if (!active) return;
      if (unresolvedResult.status === "fulfilled") {
        recover(unresolvedResult.value.items[0] ?? null);
        setHistoryFailed(false);
      } else {
        setHistoryError(errorMessage(unresolvedResult.reason));
        setHistoryFailed(true);
      }
      if (ownedResult.status === "fulfilled") {
        setOwnedCount(ownedResult.value.items.length);
      }
    });
    return () => { active = false; };
  }, [refresh, creation.refresh, recover]);

  const prevDomainsProvider = useRef("");
  useEffect(() => {
    if (selected === "history" || selection === "automatic" || naming === "custom") {
      setDomainsLoading(false);
      return;
    }
    let active = true;
    const providerChanged = prevDomainsProvider.current !== providerId;
    prevDomainsProvider.current = providerId;
    if (providerChanged) {
      setDomains([]);
      setDomain("");
    }
    if (providerId) {
      setDomainsLoading(true);
      api<{ domains: string[] }>(`/providers/${providerId}/domains`)
        .then(response => {
          if (!active) return;
          setDomains(response.domains);
          setDomain(old => response.domains.includes(old) ? old : response.domains[0] ?? "");
        })
        .catch(failure => {
          if (active) setError(errorMessage(failure));
        })
        .finally(() => {
          if (active) setDomainsLoading(false);
        });
    }
    return () => { active = false; };
  }, [providerId, selected, selection, naming, refresh, creation.refresh]);

  const prevCustomKey = useRef("");
  useEffect(() => {
    setCustomError("");
    const customKey = selected === "history" || naming !== "custom" || selection !== "manual" ? "" : providerId;
    const keyChanged = prevCustomKey.current !== customKey;
    prevCustomKey.current = customKey;
    if (!customKey) {
      setCustom(null);
      return;
    }
    if (keyChanged) setCustom(null);
    let active = true;
    api<{ customPrefix: CustomPrefix }>(`/providers/${providerId}/custom-prefix`)
      .then(response => {
        if (!active) return;
        setCustom(response.customPrefix);
        setDomain(old => response.customPrefix.domains.includes(old) ? old : response.customPrefix.domains[0] ?? "");
      })
      .catch(failure => {
        if (active) setCustomError(errorMessage(failure));
      });
    return () => { active = false; };
  }, [selected, naming, selection, providerId, refresh, creation.refresh]);

  const supportsCustom = selection === "automatic"
    ? providers.some(row => row.capabilities.customPrefix === "preflight-required")
    : provider?.capabilities.customPrefix === "preflight-required";

  useEffect(() => {
    if (!supportsCustom && naming === "custom" && !unresolved) {
      setNaming("random");
    }
  }, [supportsCustom, naming, unresolved]);

  const handleSelectChannel = useCallback((channel: CreateChannel) => {
    if (pending || !!unresolved) return;
    setSelected(channel);
    setError("");
    setCustomError("");
  }, [pending, unresolved]);

  const handleRefresh = useCallback(() => {
    if (pending) return;
    setError("");
    setCustomError("");
    setHistoryError("");
    setRefresh(value => value + 1);
    creation.refreshHistory();
  }, [pending, creation]);

  async function copyCreatedAddress() {
    if (!lastCreated) return;
    try {
      await navigator.clipboard.writeText(lastCreated.address);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("复制失败，请手动选中地址复制");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const body: Record<string, string> = selection === "automatic"
      ? { selection: "automatic", ...(autoDomain.trim() ? { domain: autoDomain.trim() } : {}) }
      : { providerId, domain };
    if (naming === "custom") body.prefix = prefix;
    void creation.create(body);
  }

  const eligible = (row: AllocationProvider) =>
    row.allocation.available && (naming === "random" || row.capabilities.customPrefix === "preflight-required");
  const eligibleCount = providers.filter(eligible).length;
  const available = selection === "automatic"
    ? eligibleCount > 0
    : Boolean(provider && eligible(provider) && (naming === "random" || (custom?.enabled && custom.domains.length > 0)));
  const displayedDomains = naming === "custom" ? custom?.domains ?? [] : domains;
  const invalidPrefix = naming === "custom" && (
    !/^[a-z0-9]{1,30}$/.test(prefix)
    || (selection === "manual" && (!custom || prefix.length < custom.minLength || prefix.length > custom.maxLength))
  );
  const submitDisabled = pending
    || (!creation.ready && !unresolved)
    || (!unresolved && (historyFailed || !available || invalidPrefix || (selection === "manual" && !domain)));
  const footerError = creation.error || error || customError || historyError;

  const meta = provider ? providerMeta(provider.type) : null;
  const paneBadge = selection === "automatic"
    ? { label: "自动分配", tone: "info" as const }
    : !provider || !meta
      ? { label: "未配置", tone: "neutral" as const }
      : provider.allocation.state === "cooling"
        ? { label: "冷却中", tone: "warning" as const }
        : provider.allocation.state === "unconfigured"
          ? { label: "未配置", tone: "neutral" as const }
          : { label: meta.label, tone: meta.badgeTone };

  const submitLabel = pending ? "创建中…" : unresolved ? "检查创建结果" : "创建邮箱";

  return <Dialog
    title="创建邮箱"
    closeLabel="关闭"
    open
    busy={pending}
    dismissOnOutside={!pending && !unresolved}
    onOpenChange={open => { if (!open && !pending) onClose(); }}
    className="ext-bind-dialog create-mailbox-dialog"
  >
    <div className="ext-bind-split">
      <CreateMailboxRail
        providers={providers}
        selected={unresolved && selected === "history" ? (providerId || "automatic") : selected}
        disabled={pending || !!unresolved}
        refreshing={pending}
        hasUnresolved={!!unresolved}
        ownedCount={ownedCount}
        onSelect={handleSelectChannel}
        onRefresh={handleRefresh}
      />

      {selected === "history" && !unresolved ? (
        <CreateMailboxHistoryPane
          providers={providers}
          refresh={refresh + creation.refresh}
          pending={pending}
          lockedKey={creation.lockedKey}
          onSelectCreation={creation.select}
          onRecover={creation.recover}
          onFailure={setHistoryFailed}
          onCountChange={setOwnedCount}
          onCompose={onCompose}
          onClose={onClose}
        />
      ) : (
        <div className="ext-bind-pane">
          <div className="ext-bind-scroll">
            <div className="ext-bind-provider-head">
              <span className="ext-bind-provider-icon" aria-hidden="true">
                <CreateProviderIcon type={selection === "automatic" ? "automatic" : provider?.type ?? "cloudflare"} size={17} />
              </span>
              <strong className="ext-bind-provider-name">
                {selection === "automatic" ? "自动分配" : provider?.id || "邮箱通道"}
              </strong>
              {selection === "manual" && provider?.adminOnly && <Badge tone="warning">仅管理员</Badge>}
              <Badge tone={paneBadge.tone}>{paneBadge.label}</Badge>
            </div>

            {lastCreated && !unresolved && (
              <div className="create-result-banner" role="status">
                <span className="create-result-dot" aria-hidden="true" />
                <div className="create-result-body">
                  <code className="create-result-address"><bdi>{lastCreated.address}</bdi></code>
                  <small className="create-result-expiry">
                    {lastCreated.expiresAt !== null
                      ? `有效期至 ${dateText(lastCreated.expiresAt)}`
                      : providerMeta(providers.find(row => row.id === lastCreated.providerId)?.type ?? "").lifetime}
                  </small>
                </div>
                <div className="create-result-actions">
                  <Button type="button" variant="quiet" compact onClick={() => void copyCreatedAddress()}>
                    {copied ? "已复制" : "复制地址"}
                  </Button>
                  <Button type="button" variant="secondary" compact onClick={() => { onClose(); onCompose(lastCreated.id); }}>
                    写信
                  </Button>
                </div>
              </div>
            )}

            {catalogReady && providers.length === 0 && !unresolved && !footerError && (
              <Notice role="status" tone="info">暂无可用供应商，请刷新状态或联系管理员</Notice>
            )}

            {unresolved && (
              <Notice role="status" className="creation-status" tone="info">{unresolved}</Notice>
            )}

            {creation.creation && (
              <div className="create-ack-box">
                <CreationAcknowledgement
                  key={creation.creation.id}
                  creation={creation.creation}
                  pending={pending}
                  onConfirm={creation.acknowledge}
                />
              </div>
            )}

            {(providers.length > 0 || !!unresolved) && (
              <form id={formId} onSubmit={submit} className="ext-bind-sheet">
                {supportsCustom && (
                  <div className="ext-inline-bar">
                    <span className="ext-inline-bar-prefix">命名</span>
                    <div className="ext-inline-mode-bar" role="group" aria-label="命名方式">
                      <Button
                        type="button"
                        variant="quiet"
                        compact
                        disabled={pending || !creation.ready || !!unresolved}
                        aria-pressed={naming === "random"}
                        className="ext-inline-mode-btn"
                        onClick={() => { setNaming("random"); setError(""); setCustomError(""); }}
                      >
                        随机前缀
                      </Button>
                      <Button
                        type="button"
                        variant="quiet"
                        compact
                        disabled={pending || !creation.ready || !!unresolved}
                        aria-pressed={naming === "custom"}
                        className="ext-inline-mode-btn"
                        onClick={() => { setNaming("custom"); setError(""); setCustomError(""); }}
                      >
                        自定义前缀
                      </Button>
                    </div>
                  </div>
                )}

                {naming === "custom" && (
                  <div className="ext-capsule-row">
                    <Field label="邮箱前缀">
                      <Input
                        compact
                        value={prefix}
                        maxLength={custom?.maxLength ?? 30}
                        pattern="[a-z0-9]+"
                        required
                        minLength={custom?.minLength ?? 1}
                        placeholder="小写字母或数字"
                        disabled={pending || !!unresolved}
                        onChange={event => setPrefix(event.target.value)}
                      />
                    </Field>
                  </div>
                )}

                {selection === "automatic" ? (
                  <div className="ext-capsule-row">
                    <Field label="指定域名">
                      <Input
                        compact
                        value={autoDomain}
                        maxLength={253}
                        placeholder="可选，留空自动匹配"
                        disabled={pending || !!unresolved}
                        onChange={event => setAutoDomain(event.target.value)}
                      />
                    </Field>
                  </div>
                ) : (
                  <div className="ext-capsule-row">
                    <Field label="域名">
                      <Select
                        compact
                        value={domain}
                        disabled={pending || !!unresolved || displayedDomains.length === 0}
                        onChange={event => setDomain(event.target.value)}
                      >
                        {displayedDomains.length > 0
                          ? displayedDomains.map(value => <option key={value} value={value}>{value}</option>)
                          : <option value="">{domainsLoading ? "读取域名…" : "暂无可用域名"}</option>}
                      </Select>
                    </Field>
                  </div>
                )}

                <div className="ext-server-strip">
                  {selection === "automatic" ? (
                    <>
                      <span>有效期</span>
                      <code>自管理无期限 · 临时通道带期限</code>
                      <span className="ext-server-meta">{eligibleCount} 个可用</span>
                    </>
                  ) : provider && meta && (
                    <>
                      <span>有效期</span>
                      <code>{meta.lifetime}</code>
                      <span className="ext-server-meta">
                        {provider.capabilities.customPrefix === "preflight-required" ? "支持自定义前缀" : "随机前缀"}
                      </span>
                    </>
                  )}
                </div>

                {selection === "manual" && provider?.allocation.cooldownUntil && (
                  <Notice role="status" tone="info">分配冷却至 {dateText(provider.allocation.cooldownUntil)}</Notice>
                )}
                {naming === "custom" && selection === "manual" && custom && !custom.enabled && (
                  <Notice role="status" tone="info">此供应商已关闭自定义前缀</Notice>
                )}
              </form>
            )}
          </div>

          <footer className="ext-bind-footer">
            <div className="ext-bind-footer-status">
              {footerError && <Notice role="alert" tone="danger">{footerError}</Notice>}
            </div>
            <Button type="button" variant="quiet" compact disabled={pending} onClick={onClose}>
              取消
            </Button>
            <Button
              type={unresolved ? "button" : "submit"}
              form={unresolved ? undefined : formId}
              variant="primary"
              compact
              disabled={submitDisabled}
              onClick={unresolved ? () => void creation.create({}) : undefined}
            >
              {submitLabel}
            </Button>
          </footer>
        </div>
      )}
    </div>
  </Dialog>;
}
