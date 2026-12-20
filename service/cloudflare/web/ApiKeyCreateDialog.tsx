import { Button, Checkbox, CopyButton, Dialog, Icon, Input, Notice, SegmentedControl } from "@neuro/ui";
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";
import { api, errorMessage, type ApiKey, type Page } from "./api";
import {
  API_KEY_SCOPE_GROUPS,
  DEFAULT_CUSTOM_SCOPE_GROUPS,
  KEY_EXPIRY_OPTIONS,
  SCOPE_MODE_OPTIONS,
  resolveKeyScopes,
  type ApiKeyExpiryOption,
  type ApiKeyScopeGroupId,
  type ApiKeyScopeMode,
} from "./api-key-scopes";

interface CreatedSecret {
  name: string;
  token: string;
}

export function ApiKeyCreateDialog({
  open,
  apiBaseUrl,
  returnFocusRef,
  onClose,
  onCreated,
}: {
  open: boolean;
  apiBaseUrl: string;
  returnFocusRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCreated: (next: Page<ApiKey>) => void;
}) {
  const uid = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<ApiKeyScopeMode>("full");
  const [customGroups, setCustomGroups] = useState<ApiKeyScopeGroupId[]>([...DEFAULT_CUSTOM_SCOPE_GROUPS]);
  const [expiry, setExpiry] = useState<ApiKeyExpiryOption>("never");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedSecret | null>(null);

  const selectedScopes = resolveKeyScopes(mode, customGroups);
  const canSubmit = !pending && !!name.trim() && selectedScopes.length > 0;

  function resetDraft() {
    setName("");
    setMode("full");
    setCustomGroups([...DEFAULT_CUSTOM_SCOPE_GROUPS]);
    setExpiry("never");
    setError("");
    setCreated(null);
  }

  function handleClose() {
    if (pending) return;
    resetDraft();
    onClose();
  }

  function toggleGroup(id: ApiKeyScopeGroupId, checked: boolean) {
    const next = new Set(customGroups);
    if (checked) next.add(id);
    else next.delete(id);
    setCustomGroups(API_KEY_SCOPE_GROUPS.map(group => group.id).filter(groupId => next.has(groupId)));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const trimmed = name.trim();
    setPending(true);
    setError("");
    try {
      const key = await api<{ token: string }>("/api-keys", "POST", {
        name: trimmed,
        scopes: selectedScopes,
        expiresInSeconds: expiry === "never" ? null : Number(expiry) * 86400,
      });
      const nextPage = await api<Page<ApiKey>>("/api-keys");
      onCreated(nextPage);
      setCreated({ name: trimmed, token: key.token });
      setName("");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      title={created ? "API Key 已生成" : "新建密钥"}
      className="gw-key-dialog"
      closeLabel="关闭"
      busy={pending}
      dismissOnOutside={!created}
      initialFocusRef={created ? doneRef : nameRef}
      returnFocusRef={returnFocusRef}
      open={open || !!created}
      onOpenChange={(next) => { if (!next) handleClose(); }}
    >
      {created ? (
        <div className="gw-key-dialog-body">
          <div className="gw-key-secret-status">
            <span className="gw-key-secret-name">
              <Icon name="check" />
              <strong>{created.name}</strong>
            </span>
            <small className="gw-key-secret-once">仅展示一次</small>
          </div>
          <div className="gw-prefix-field gw-prefix-copy">
            <span className="gw-prefix-label">API Key</span>
            <code className="gw-prefix-code" data-testid="new-key">{created.token}</code>
            <CopyButton
              compact
              variant="quiet"
              className="gw-copy-icon-btn"
              label="复制 API Key"
              copiedLabel="已复制"
              onCopy={() => navigator.clipboard.writeText(created.token)}
            >
              {""}
            </CopyButton>
          </div>
          <div className="gw-prefix-field gw-prefix-copy">
            <span className="gw-prefix-label">API 地址</span>
            <code className="gw-prefix-code">{apiBaseUrl}</code>
            <CopyButton
              compact
              variant="quiet"
              className="gw-copy-icon-btn"
              label="复制 API 地址"
              copiedLabel="已复制"
              onCopy={() => navigator.clipboard.writeText(apiBaseUrl)}
            >
              {""}
            </CopyButton>
          </div>
          <footer className="gw-modal-footer">
            <Button ref={doneRef} compact type="button" variant="primary" onClick={handleClose}>完成</Button>
          </footer>
        </div>
      ) : (
        <form className="gw-key-dialog-body" onSubmit={(e) => void submit(e)}>
          <label className="gw-prefix-field gw-prefix-full">
            <span className="gw-prefix-label">名称</span>
            <Input
              ref={nameRef}
              name="name"
              aria-label="名称"
              compact
              maxLength={80}
              placeholder="例如：我的客户端"
              required
              disabled={pending}
              value={name}
              onChange={(e) => { setError(""); setName(e.target.value); }}
            />
          </label>

          <div className="gw-prefix-field gw-prefix-full gw-prefix-segments">
            <span className="gw-prefix-label">权限</span>
            <SegmentedControl
              hideLabel
              name={`${uid}-mode`}
              label="权限"
              value={mode}
              disabled={pending}
              options={SCOPE_MODE_OPTIONS}
              onValueChange={(next) => setMode(next as ApiKeyScopeMode)}
            />
          </div>

          {mode === "custom" && (
            <div className="gw-scope-tray" role="group" aria-label="自定义权限模块">
              <span className="gw-scope-tray-label">模块</span>
              <div className="gw-scope-checks">
                {API_KEY_SCOPE_GROUPS.map(group => (
                  <Checkbox
                    key={group.id}
                    label={group.label}
                    checked={customGroups.includes(group.id)}
                    disabled={pending}
                    onChange={e => toggleGroup(group.id, e.target.checked)}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="gw-prefix-field gw-prefix-full gw-prefix-segments">
            <span className="gw-prefix-label">有效期</span>
            <SegmentedControl
              hideLabel
              name={`${uid}-expiry`}
              label="有效期"
              value={expiry}
              disabled={pending}
              options={KEY_EXPIRY_OPTIONS}
              onValueChange={(next) => setExpiry(next as ApiKeyExpiryOption)}
            />
          </div>

          {error && <Notice role="alert" tone="danger">{error}</Notice>}

          <footer className="gw-modal-footer">
            <Button compact type="button" variant="secondary" disabled={pending} onClick={handleClose}>取消</Button>
            <Button compact type="submit" variant="primary" disabled={!canSubmit}>创建</Button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
