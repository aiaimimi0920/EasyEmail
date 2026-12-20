import { Button, Checkbox, Input, Notice, Select, Switch } from "@neuro/ui";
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
      setNotice(clearApiKey ? "设置已保存，已清除模型 API Key" : "AI 与翻译设置已保存");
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
      setNotice(`模型连接测试成功（${res.latencyMs} ms）。这不代表邮件外发已通过审核。`);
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
        <div className="gw-panel-head">
          <h2>AI 与翻译设置</h2>
        </div>
        <div className="gw-card">
          {error ? <Notice role="alert" tone="danger">{error}</Notice> : <Notice role="status" tone="info">读取配置中…</Notice>}
        </div>
      </section>
    );
  }

  const keyLabel = moved ? "新服务的 API Key" : config.credentialConfigured ? "更新 API Key（留空不变）" : "API Key（加密保存）";

  return (
    <section className="gw-section ai-settings" aria-label="AI 与翻译设置">
      <div className="gw-panel-head">
        <div className="gw-panel-title">
          <h2>AI 与翻译设置</h2>
          <span className="gw-pill" data-tone={saved?.enabled ? "ok" : undefined}>
            <span className="gw-pill-dot" aria-hidden="true" />
            {saved?.enabled ? "已启用" : "未启用"}
          </span>
        </div>
        <div className="gw-panel-actions">
          <Button
            type="button"
            variant="secondary"
            compact
            disabled={pending || !!dirty || !saved?.credentialConfigured}
            onClick={() => void testModel()}
          >
            测试模型连接
          </Button>
          <Button
            type="submit"
            form={`${uid}-form`}
            variant="primary"
            compact
            disabled={pending || needsDecision}
          >
            保存 AI 与翻译设置
          </Button>
        </div>
      </div>

      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {notice && <Notice role="status" tone="info">{notice}</Notice>}

      <form
        id={`${uid}-form`}
        className="gw-settings-stack"
        onSubmit={(e) => void save(e)}
        onChange={() => { setNotice(""); setError(""); }}
      >
        <div className="gw-card">
          <div className="gw-card-head">
            <h3>模型连接</h3>
            {config.credentialConfigured && (
              <span className="gw-pill" data-tone={moved ? "warn" : "ok"}>
                <span className="gw-pill-dot" aria-hidden="true" />
                {moved ? "需确认密钥" : "已保存密钥"}
              </span>
            )}
          </div>
          <div className="gw-row">
            <span id={`${uid}-en`} className="gw-row-label">使用自己的模型生成摘要、起草回复与润色邮件</span>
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
            <label htmlFor={`${uid}-provider`} className="gw-row-label">模型服务商</label>
            <div className="gw-row-control">
              <Select
                id={`${uid}-provider`}
                compact
                className="gw-input-md"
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
                <option value="openai">OpenAI / 兼容接口</option>
                <option value="deepseek">DeepSeek</option>
                <option value="claude">Anthropic Claude</option>
                <option value="gemini">Google Gemini</option>
                <option value="custom">自定义 HTTPS 兼容端点</option>
              </Select>
            </div>
          </div>
          <div className="gw-row">
            <label htmlFor={`${uid}-endpoint`} className="gw-row-label">HTTPS 模型端点 URL</label>
            <div className="gw-row-control">
              <Input
                id={`${uid}-endpoint`}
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
            <label htmlFor={`${uid}-model`} className="gw-row-label">模型名称</label>
            <div className="gw-row-control">
              <Input
                id={`${uid}-model`}
                compact
                className="gw-input-md gw-mono"
                value={config.modelName}
                disabled={pending}
                required
                onChange={(e) => setConfig({ ...config, modelName: e.target.value })}
              />
            </div>
          </div>
          <div className="gw-row">
            <label htmlFor={`${uid}-key`} className="gw-row-label">{keyLabel}</label>
            <div className="gw-row-control">
              <Input
                id={`${uid}-key`}
                compact
                type="password"
                className="gw-input-wide gw-mono"
                value={apiKey}
                autoComplete="new-password"
                disabled={pending || clearApiKey}
                placeholder={config.credentialConfigured && !moved && !clearApiKey ? "••••••••（已保存）" : ""}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>
          </div>
          {moved && <Notice role="status" tone="warning">服务商或地址已变更，请填写新 API Key 或勾选清除旧密钥。</Notice>}
          {config.credentialConfigured && (
            <div className="gw-row">
              <span className="gw-row-label">密钥清理</span>
              <div className="gw-row-control">
                <Checkbox
                  label="清除已保存的 API Key"
                  checked={clearApiKey}
                  disabled={pending}
                  onChange={e => { setApiKey(""); setClearApiKey(e.target.checked); }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="gw-card">
          <div className="gw-card-head">
            <h3>隐私与授权</h3>
          </div>
          <div className="gw-row">
            <span id={`${uid}-subj`} className="gw-row-label">允许将脱敏后的邮件主题包含在 AI 摘要上下文中</span>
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
          <div className="gw-card-head">
            <h3>阅读翻译</h3>
            <span className="gw-pill" data-tone={config.translationEnabled ? "ok" : undefined}>
              <span className="gw-pill-dot" aria-hidden="true" />
              {config.translationEnabled ? "已开启" : "关闭"}
            </span>
          </div>
          <div className="gw-row">
            <span id={`${uid}-tr`} className="gw-row-label">启用阅读器 DOM 保真段落翻译（原文／译文／双语对照）</span>
            <div className="gw-row-control">
              <Switch
                aria-labelledby={`${uid}-tr`}
                checked={config.translationEnabled}
                disabled={pending}
                onChange={(e) => setConfig({ ...config, translationEnabled: e.target.checked })}
              />
            </div>
          </div>
          <div className="gw-row">
            <label htmlFor={`${uid}-tr-prov`} className="gw-row-label">翻译通道</label>
            <div className="gw-row-control">
              <Select
                id={`${uid}-tr-prov`}
                compact
                className="gw-input-wide"
                value={config.translationProvider}
                disabled={pending}
                onChange={(e) => setConfig({ ...config, translationProvider: e.target.value as "byok" | "free" })}
              >
                <option value="byok">使用上方已配置的 BYOK 模型翻译</option>
                <option value="free">
                  使用平台免 Key 翻译通道{config.freeTranslateAvailable ? "（已就绪）" : "（暂不可用）"}
                </option>
              </Select>
            </div>
          </div>
          <div className="gw-row">
            <label htmlFor={`${uid}-tr-lang`} className="gw-row-label">默认目标语言</label>
            <div className="gw-row-control">
              <Select
                id={`${uid}-tr-lang`}
                compact
                className="gw-input-md"
                value={config.translationTargetLang}
                disabled={pending}
                onChange={(e) => setConfig({ ...config, translationTargetLang: e.target.value })}
              >
                <option value="zh-CN">简体中文 (zh-CN)</option>
                <option value="en">English (en)</option>
                <option value="ja">日本語 (ja)</option>
                <option value="ko">한국어 (ko)</option>
              </Select>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
