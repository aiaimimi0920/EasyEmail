import { Button, Checkbox, Input, Notice, SegmentedControl, Select, Switch } from "@neuro/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, errorMessage } from "./api";
import { useConfirmation } from "./Confirmation";

interface AiConfigDto {
  enabled: boolean;
  provider: "openai" | "deepseek" | "claude" | "gemini" | "ollama" | "custom";
  endpointUrl: string;
  modelName: string;
  credentialConfigured: boolean;
  includeSubject: boolean;
  requireConsent: boolean;
  translationEnabled: boolean;
  translationProvider: "byok" | "free";
  translationTargetLang: string;
  freeTranslateAvailable: boolean;
  analysisDestination: string | null;
  revision: number;
}

const PROVIDER_DEFAULTS: Record<string, { endpointUrl: string; modelName: string }> = {
  openai: { endpointUrl: "https://api.openai.com/v1", modelName: "gpt-4o-mini" },
  deepseek: { endpointUrl: "https://api.deepseek.com/v1", modelName: "deepseek-chat" },
  claude: { endpointUrl: "https://api.anthropic.com/v1", modelName: "claude-3-5-haiku-latest" },
  gemini: { endpointUrl: "https://generativelanguage.googleapis.com/v1beta", modelName: "gemini-2.5-flash" },
};

const TARGET_LANG_OPTIONS = [
  { value: "zh-CN", label: "简体中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
];

function normalizedEndpoint(value: string) {
  try {
    const url = new URL(value);
    return url.origin + url.pathname.replace(/\/+$/, "");
  } catch { return null; }
}

export function AiSettingsPanel() {
  const uid = useId();
  const [config, setConfig] = useState<AiConfigDto | null>(null);
  const [saved, setSaved] = useState<AiConfigDto | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const confirm = useConfirmation([saved, config, apiKey, clearApiKey]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const moved = saved?.credentialConfigured && config && (saved.provider !== config.provider
    || saved.endpointUrl !== normalizedEndpoint(config.endpointUrl));
  const needsDecision = !!moved && !apiKey.trim() && !clearApiKey;
  const dirty = clearApiKey || !!apiKey || (config && saved
    && (Object.keys(config) as (keyof AiConfigDto)[]).some(key => config[key] !== saved[key]));

  useEffect(() => {
    let active = true;
    api<{ config: AiConfigDto }>("/ai/config")
      .then((res) => { if (active) { setConfig(res.config); setSaved(res.config); } })
      .catch((failure) => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!config || !saved || busy.current || needsDecision) return;
    if (clearApiKey && !await confirm(`将清除 NeuroMail 为 ${saved.endpointUrl} 保存的 API Key，不会在服务商处撤销它。继续保存设置？`)) return;
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ config: AiConfigDto }>("/ai/config", "PUT", {
        enabled: config.enabled,
        provider: config.provider,
        endpointUrl: config.endpointUrl,
        modelName: config.modelName,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(clearApiKey ? { clearApiKey: true } : {}),
        includeSubject: config.includeSubject,
        requireConsent: config.requireConsent,
        translationEnabled: config.translationEnabled,
        translationProvider: config.translationProvider,
        translationTargetLang: config.translationTargetLang,
        expectedRevision: config.revision,
      });
      setConfig(res.config);
      setSaved(res.config);
      setApiKey("");
      setClearApiKey(false);
      setNotice(clearApiKey ? "设置已保存，已清除模型 API Key" : "设置已保存");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function testModel() {
    if (busy.current || dirty || !saved?.credentialConfigured) return;
    const destination = saved.endpointUrl;
    if (!await confirm(`将向 ${destination} 发送已保存的 API Key 用于认证，并使用模型 ${saved.modelName} 发送固定测试文本“Reply with OK only.”。不发送邮件内容，可能产生调用费用。确认测试一次？`)
      || busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ ok: boolean; latencyMs: number }>("/ai/test", "POST", {
        consentConfirmed: true, destination, expectedRevision: saved.revision,
      });
      if (res.ok !== true) { setError("模型连接测试失败"); return; }
      setNotice(`连接成功（${res.latencyMs} ms）`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  if (!config) {
    return (
      <section className="gw-section ai-settings" aria-label="AI 与翻译设置">
        <div className="gw-card">
          {error ? <Notice role="alert" tone="danger">{error}</Notice> : <Notice role="status" tone="info">读取配置中…</Notice>}
        </div>
      </section>
    );
  }

  return (
    <form
      className="gw-section ai-settings"
      aria-label="AI 与翻译设置"
      onSubmit={(e) => void save(e)}
      onChange={() => { setNotice(""); setError(""); }}
    >
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {notice && <Notice role="status" tone="info">{notice}</Notice>}

      <div className="gw-card">
        <div className="gw-row gw-row-toggle">
          <span id={`${uid}-en`} className="gw-row-label">AI 助手</span>
          <div className="gw-row-control">
            <Switch
              aria-labelledby={`${uid}-en`}
              checked={config.enabled}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
            />
          </div>
        </div>
        <div className="gw-row">
          <span className="gw-row-label">模型</span>
          <div className="gw-row-control">
            <label className="gw-prefix-field gw-prefix-provider">
              <span className="gw-prefix-label">服务商</span>
              <Select
                compact
                aria-label="模型服务商"
                value={config.provider}
                disabled={pending}
                onChange={(e) => {
                  const provider = e.target.value as AiConfigDto["provider"];
                  const preset = PROVIDER_DEFAULTS[provider];
                  setApiKey("");
                  setClearApiKey(false);
                  setConfig({ ...config, provider, ...(preset ? preset : {}) });
                }}
              >
                <option value="openai">OpenAI</option>
                <option value="deepseek">DeepSeek</option>
                <option value="claude">Claude</option>
                <option value="gemini">Gemini</option>
                <option value="custom">自定义</option>
              </Select>
            </label>
            <label className="gw-prefix-field gw-prefix-model">
              <span className="gw-prefix-label">名称</span>
              <Input
                compact
                aria-label="模型名称"
                className="gw-mono"
                value={config.modelName}
                disabled={pending}
                required
                onChange={(e) => setConfig({ ...config, modelName: e.target.value })}
              />
            </label>
          </div>
        </div>
        <div className="gw-row">
          <label htmlFor={`${uid}-endpoint`} className="gw-row-label">端点 URL</label>
          <div className="gw-row-control">
            <Input
              id={`${uid}-endpoint`}
              aria-label="HTTPS 模型端点 URL"
              compact
              className="gw-input-wide gw-mono"
              value={config.endpointUrl}
              disabled={pending}
              required
              onChange={(e) => {
                setApiKey("");
                setClearApiKey(false);
                setConfig({ ...config, endpointUrl: e.target.value });
              }}
            />
          </div>
        </div>
        <div className="gw-row">
          <div className="gw-row-identity">
            <label htmlFor={`${uid}-key`} className="gw-row-label">API Key</label>
            {config.credentialConfigured && (
              <span className="gw-inline-tag" data-tone={moved ? "warn" : "ok"}>
                {moved ? "需更新" : "已保存"}
              </span>
            )}
          </div>
          <div className="gw-row-control">
            <Input
              id={`${uid}-key`}
              compact
              type="password"
              className="gw-input-wide gw-mono"
              value={apiKey}
              autoComplete="new-password"
              disabled={pending || clearApiKey}
              placeholder={config.credentialConfigured && !moved && !clearApiKey ? "••••••••" : "输入密钥"}
              onChange={(e) => setApiKey(e.target.value)}
            />
            {config.credentialConfigured && (
              <Checkbox
                label="清除"
                aria-label="清除已保存的 API Key"
                checked={clearApiKey}
                disabled={pending}
                onChange={e => { setApiKey(""); setClearApiKey(e.target.checked); }}
              />
            )}
          </div>
        </div>
        {moved && <Notice role="status" tone="warning">服务商或端点已变更，请填写新密钥或勾选清除。</Notice>}
        <div className="gw-row gw-row-toggle">
          <span id={`${uid}-subj`} className="gw-row-label">摘要含主题</span>
          <div className="gw-row-control">
            <Switch
              aria-labelledby={`${uid}-subj`}
              checked={config.includeSubject}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, includeSubject: e.target.checked })}
            />
          </div>
        </div>
        {!dirty && config.enabled && !config.analysisDestination && (
          <Notice role="status" tone="warning">当前模型服务未通过本站审核，不可用于邮件分析。</Notice>
        )}
      </div>

      <div className="gw-card">
        <div className="gw-row gw-row-toggle">
          <span id={`${uid}-tr`} className="gw-row-label">邮件翻译</span>
          <div className="gw-row-control">
            <Switch
              aria-labelledby={`${uid}-tr`}
              checked={config.translationEnabled}
              disabled={pending}
              onChange={(e) => setConfig({ ...config, translationEnabled: e.target.checked })}
            />
          </div>
        </div>
        {config.translationEnabled && (
          <>
            <div className="gw-row">
              <span className="gw-row-label">翻译通道</span>
              <div className="gw-row-control">
                <SegmentedControl
                  hideLabel
                  name={`${uid}-tr-prov`}
                  label="翻译通道"
                  value={config.translationProvider}
                  disabled={pending}
                  options={[
                    { value: "byok", label: "自配模型" },
                    { value: "free", label: config.freeTranslateAvailable ? "平台免 Key" : "免 Key（不可用）", disabled: !config.freeTranslateAvailable },
                  ]}
                  onValueChange={(next) => setConfig({ ...config, translationProvider: next as "byok" | "free" })}
                />
              </div>
            </div>
            <div className="gw-row">
              <span className="gw-row-label">目标语言</span>
              <div className="gw-row-control">
                <SegmentedControl
                  hideLabel
                  name={`${uid}-tr-lang`}
                  label="目标语言"
                  value={config.translationTargetLang}
                  disabled={pending}
                  options={TARGET_LANG_OPTIONS}
                  onValueChange={(next) => setConfig({ ...config, translationTargetLang: next })}
                />
              </div>
            </div>
          </>
        )}
      </div>

      <div className="gw-action-bar">
        <Button
          type="button"
          variant="secondary"
          compact
          disabled={pending || !!dirty || !saved?.credentialConfigured}
          onClick={() => void testModel()}
        >
          测试连接
        </Button>
        <Button
          type="submit"
          variant="primary"
          compact
          disabled={pending || needsDecision}
        >
          保存设置
        </Button>
      </div>
    </form>
  );
}
