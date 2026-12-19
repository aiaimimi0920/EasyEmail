import { useConfirmation } from "./Confirmation";
import { Button, Checkbox, Field, Input, Notice, Panel, Select, Textarea } from '@neuro/ui';
import { useState, type FormEvent } from "react";
import { api, errorMessage } from "./api";
import { emptyProvider, type ProviderConfig, type ProviderState } from "./admin-api";

const DEFAULT_BASE_URLS: Partial<Record<ProviderConfig["type"], string>> = {
  temporam: "https://api.temporam.com/v3",
  moemail: "https://sall.cc",
  gptmail: "https://mail.chatgpt.org.uk",
  duckmail: "https://api.duckmail.sbs",
  guerrillamail: "https://api.guerrillamail.com/ajax.php",
  im215: "https://maliapi.215.im/v1",
};
const PRESET_URLS = new Set(["", "https://", ...Object.values(DEFAULT_BASE_URLS)]);

export function ProviderEditor({ initial, onSaved, onCancel }: {
  initial: ProviderState | null; onSaved: () => void; onCancel: () => void;
}) {
  const [config, setConfig] = useState(initial?.config ?? emptyProvider());
  const [domains, setDomains] = useState(config.domains.join("\n"));
  const [recipients, setRecipients] = useState(config.sendRecipients.join("\n"));
  const [secretAction, setSecretAction] = useState("keep");
  const [apiKey, setApiKey] = useState(""), [sitePassword, setSitePassword] = useState("");
  const [pending, setPending] = useState(false), [error, setError] = useState("");
  const update = (value: Partial<ProviderConfig>) => setConfig({ ...config, ...value });
  const split = (value: string) => value.split(/[,\s]+/).filter(Boolean);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = { ...config, domains: split(domains), sendRecipients: config.type === "cloudflare" ? split(recipients) : [] };
    const clearPrompt = ["duckmail", "guerrillamail"].includes(next.type) && next.authentication === "anonymous"
      ? "清除平台供应商凭据？不会退回环境凭据；当前显式配置的上游匿名访问仍保留。"
      : "清除平台供应商凭据？不会退回环境凭据，后续外部操作将被阻止。";
    if (secretAction === "clear" && !(await confirm(clearPrompt))) return;
    if (next.sendTransport && (next.sendTransport !== initial?.config.sendTransport || JSON.stringify(next.sendRecipients) !== JSON.stringify(initial?.config.sendRecipients))
      && !(await confirm("确认启用或修改发送渠道及收件范围？渠道接受不代表最终送达。"))) return;
    setPending(true); setError("");
    try {
      await api(`/admin/providers/${config.id}`, "PUT", { expectedRevision: initial?.revision ?? 0, config: next, secretAction,
        ...(secretAction === "replace" ? { secret: { apiKey, ...(config.type === "cloudflare" ? { sitePassword } : {}) } } : {}) });
      onSaved();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setApiKey(""); setSitePassword(""); setPending(false); }
  }

  const confirm = useConfirmation([initial, config, domains, recipients, secretAction, apiKey, sitePassword, pending]);
  return <Panel className="card" aria-label="供应商配置编辑">
    <h3>{initial ? `编辑 ${config.id} · 版本 ${initial.revision}` : "新增供应商实例"}</h3>
    <form onSubmit={submit} autoComplete="off">
      <fieldset disabled={pending}>
        <Field label="实例 ID"><Input value={config.id} required pattern="[a-z][a-z0-9-]{0,47}" maxLength={48} disabled={!!initial} onChange={(event) => update({ id: event.target.value })} /></Field>
        <Field label="供应商类型"><Select value={config.type} disabled={!!initial} onChange={(event) => {
          const type = event.target.value as ProviderConfig["type"];
          const presetUrl = !initial && PRESET_URLS.has(config.baseUrl.trim()) ? (DEFAULT_BASE_URLS[type] ?? "https://") : config.baseUrl;
          update({ type, baseUrl: presetUrl, authentication: type === "guerrillamail" ? "anonymous" : undefined, sendTransport: undefined, sendRecipients: [] }); setRecipients("");
          if (!initial && type === "guerrillamail" && !domains.trim()) setDomains("guerrillamailblock.com");
          setSecretAction("keep"); setApiKey(""); setSitePassword("");
        }}><option value="cloudflare">Cloudflare Email</option><option value="temporam">Temporam</option><option value="moemail">MoEmail（仅管理员）</option><option value="gptmail">GPTMail（仅管理员）</option><option value="duckmail">DuckMail</option><option value="guerrillamail">GuerrillaMail</option><option value="im215">215.im（仅管理员）</option></Select></Field>
        <Field label="API 地址"><Input type="url" value={config.baseUrl} required maxLength={2048} disabled={!!initial} onChange={(event) => update({ baseUrl: event.target.value })} /></Field>
        <Checkbox checked={config.enabled} onChange={(event) => update({ enabled: event.target.checked })} label="启用供应商" />
        <Field label="域名白名单"><Textarea value={domains} required={["gptmail", "guerrillamail"].includes(config.type)} maxLength={6000} onChange={(event) => setDomains(event.target.value)} /></Field>
        {["duckmail", "guerrillamail"].includes(config.type) && <Field label="上游访问方式"><Select value={config.authentication ?? "api-key"} onChange={(event) => update({ authentication: event.target.value as ProviderConfig["authentication"] })}>
          {config.type !== "guerrillamail" && <option value="api-key">平台 API Key</option>}<option value="anonymous">公共匿名接口</option>
        </Select></Field>}
        {config.type === "cloudflare" && <>
          <Field label="发送渠道"><Select value={config.sendTransport ?? ""} onChange={(event) => update({ sendTransport: event.target.value as ProviderConfig["sendTransport"] || undefined })}>
            <option value="">关闭发送</option><option value="worker">邮箱 JWT 发信</option><option value="binding">管理员 Binding 发信</option>
          </Select></Field>
          <Field label="允许收件地址"><Textarea value={recipients} maxLength={6000} onChange={(event) => setRecipients(event.target.value)} placeholder="每行一个；单独 * 允许任意收件人" /></Field>
        </>}
        <Field label="凭据操作"><Select value={secretAction} onChange={(event) => { setSecretAction(event.target.value); setApiKey(""); setSitePassword(""); }}>
          <option value="keep">保留当前凭据</option>{config.type !== "guerrillamail" && <option value="replace">替换凭据</option>}<option value="clear">清除凭据</option>
        </Select></Field>
        {secretAction === "replace" && <>
          <Field label="供应商 API Key"><Input type="password" autoComplete="off" value={apiKey} required maxLength={4096} onChange={(event) => setApiKey(event.target.value)} /></Field>
          {config.type === "cloudflare" && <Field label="站点密码"><Input type="password" autoComplete="off" value={sitePassword} maxLength={4096} onChange={(event) => setSitePassword(event.target.value)} /></Field>}
        </>}
        {error && <Notice role="alert" tone="danger">{error}</Notice>}
        <div className="row"><Button type="submit" wrap>{pending ? "保存中…" : "保存供应商"}</Button><Button type="button" onClick={onCancel} variant="quiet" wrap>取消编辑</Button></div>
      </fieldset>
    </form>
  </Panel>;
}
