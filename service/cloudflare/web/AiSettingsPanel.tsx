import { Button, Checkbox, Field, Input, Notice, Panel, Select } from '@neuro/ui';
import { useEffect, useRef, useState, type FormEvent } from "react";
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
      .then((res) => {
        if (active) { setConfig(res.config); setSaved(res.config); }
      })
      .catch((failure) => {
        if (active) setError(errorMessage(failure));
      });
    return () => {
      active = false;
    };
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
      <Panel className="card" aria-label="AI 与翻译设置">
        <h2>AI 与翻译设置</h2>
        {error ? <Notice role="alert" tone="danger">{error}</Notice> : <Notice role="status" tone="info">读取配置中…</Notice>}
      </Panel>
    );
  }

  return (
    <Panel className="card ai-settings" aria-label="AI 与翻译设置">
      <h2>AI 与翻译设置</h2>
      <p>
        连接测试不会发送邮件。只有本站审核过的服务才能处理邮件，每次处理前都需要你的确认。
      </p>
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {notice && <Notice role="status" tone="info">{notice}</Notice>}
      <form onSubmit={(e) => void save(e)} onChange={() => { setNotice(""); setError(""); }}>
        <section><h3>模型连接</h3>
        <Checkbox
          checked={config.enabled}
          disabled={pending}
          onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
          label="使用自己的模型生成摘要、起草回复与润色邮件"
        />
        <div className="model-fields">
        <Field label="模型服务商">
          <Select
            value={config.provider}
            disabled={pending}
            onChange={(e) => {
              const provider = e.target.value as AiConfigDto["provider"];
              const preset = PROVIDER_DEFAULTS[provider];
              setApiKey("");
              setClearApiKey(false);
              setConfig({
                ...config,
                provider,
                ...(preset ? preset : {}),
              });
            }}
          >
            <option value="openai">OpenAI / 兼容接口</option>
            <option value="deepseek">DeepSeek</option>
            <option value="claude">Anthropic Claude</option>
            <option value="gemini">Google Gemini</option>
            <option value="custom">自定义 HTTPS 兼容端点</option>
          </Select>
        </Field>
        <Field label="HTTPS 模型端点 URL">
          <Input
            value={config.endpointUrl}
            disabled={pending}
            required
            onChange={(e) => {
              setApiKey("");
              setClearApiKey(false);
              setConfig({ ...config, endpointUrl: e.target.value });
            }}
          />
        </Field>
        <Field label="模型名称">
          <Input
            value={config.modelName}
            disabled={pending}
            required
            onChange={(e) => setConfig({ ...config, modelName: e.target.value })}
          />
        </Field>
        <Field label={moved ? "新服务的 API Key" : config.credentialConfigured ? "更新 API Key（留空不变）" : "API Key（加密保存）"}>
          <Input
            type="password"
            value={apiKey}
            autoComplete="new-password"
            disabled={pending || clearApiKey}
            placeholder={config.credentialConfigured && !moved && !clearApiKey ? "••••••••（已保存）" : ""}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </Field>
        </div>
        {moved && <p>服务商或地址已更改。请填写新密钥，或选择清除旧密钥再保存。</p>}
        {config.credentialConfigured && <Checkbox label="清除已保存的 API Key" checked={clearApiKey}
          disabled={pending} onChange={e => { setApiKey(""); setClearApiKey(e.target.checked); }} />}
        </section>
        <section><h3>隐私与授权</h3>
        <Checkbox
          checked={config.includeSubject}
          disabled={pending}
          onChange={(e) => setConfig({ ...config, includeSubject: e.target.checked })}
          label="允许将脱敏后的邮件主题包含在 AI 摘要上下文中"
        />
        <p>自动脱敏可能遗漏个人信息。{!dirty && config.enabled && !config.analysisDestination
          ? "当前模型服务未通过本站审核，不能处理邮件。" : "你可以在每次确认前查看接收服务和内容范围。"}</p>
        </section>
        <section><h3>阅读翻译</h3>
        <Checkbox
          checked={config.translationEnabled}
          disabled={pending}
          onChange={(e) => setConfig({ ...config, translationEnabled: e.target.checked })}
          label="启用阅读器 DOM 保真段落翻译（原文／译文／双语对照）"
        />
        <div className="model-fields">
        <Field label="翻译通道">
          <Select
            value={config.translationProvider}
            disabled={pending}
            onChange={(e) => setConfig({ ...config, translationProvider: e.target.value as "byok" | "free" })}
          >
            <option value="byok">使用上方已配置的 BYOK 模型翻译</option>
            <option value="free">
              使用平台免 Key 翻译通道{config.freeTranslateAvailable ? "（已就绪）" : "（暂不可用）"}
            </option>
          </Select>
        </Field>
        <Field label="默认目标语言">
          <Select
            value={config.translationTargetLang}
            disabled={pending}
            onChange={(e) => setConfig({ ...config, translationTargetLang: e.target.value })}
          >
            <option value="zh-CN">简体中文 (zh-CN)</option>
            <option value="en">English (en)</option>
            <option value="ja">日本語 (ja)</option>
            <option value="ko">한국어 (ko)</option>
          </Select>
        </Field>
        </div></section>
        {dirty && !needsDecision && !clearApiKey && <p>请先保存修改，再测试模型连接。</p>}
        <div className="row">
          <Button type="submit" variant="primary" disabled={pending || needsDecision} wrap>
            保存 AI 与翻译设置
          </Button>
          <Button
            type="button"
            variant="quiet"
            disabled={pending || !!dirty || !saved?.credentialConfigured}
            onClick={() => void testModel()}
            wrap
          >
            测试模型连接
          </Button>
        </div>
      </form>
    </Panel>
  );
}
