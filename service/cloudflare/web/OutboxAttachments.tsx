import { Button, Notice } from '@neuro/ui';
import { useEffect, useId, useRef, useState } from "react";
import { api, dateText, errorMessage } from "./api";
import { OUTBOX_MAX_FILES, OUTBOX_TOTAL_BYTES, outboxPath, type OutboxAsset, type OutboxAttachment } from "./outbox-attachments";
import { useOutboxUpload } from "./useOutboxUpload";

interface Props {
  value: OutboxAttachment[]; disabled: boolean; supported: boolean;
  onChange: (value: OutboxAttachment[]) => void; onLock: (value: boolean) => void; onReady: (value: boolean) => void;
}
export function OutboxAttachments({ value, disabled, supported, onChange, onLock, onReady }: Props) {
  const id = useId(), generation = useRef(0);
  const [available, setAvailable] = useState<boolean | null>(null), [states, setStates] = useState<Record<string, string>>({});
  const [error, setError] = useState(""), [refresh, setRefresh] = useState(0);
  const upload = useOutboxUpload(asset => { onChange([...value, asset]); }, onLock);
  const refs = value.map(item => `${item.id}:${item.version}`).join(",");
  const bytes = value.reduce((sum, item) => sum + item.size, 0);
  useEffect(() => {
    const current = ++generation.current; let timer: ReturnType<typeof setTimeout>;
    if (!value.length) { onReady(true); setStates({}); return; }
    onReady(false);
    Promise.all(value.map(item => api<{ attachment: OutboxAsset }>(outboxPath(item.id)).then(({ attachment }) => ({ item, attachment }))))
      .then(items => {
        if (current !== generation.current) return;
        const statuses = Object.fromEntries(items.map(({ item, attachment }) => [item.id,
          attachment.version !== item.version ? "unavailable" : attachment.state]));
        setStates(statuses); onReady(items.every(({ item, attachment }) => attachment.version === item.version && attachment.state === "ready"));
        const next = Math.min(...items.map(({ attachment }) => attachment.expiresAt * 1000));
        if (next > Date.now()) timer = setTimeout(() => setRefresh(old => old + 1), Math.min(next - Date.now() + 50, 2147483647));
      }).catch(failure => { if (current === generation.current) { setError(errorMessage(failure)); onReady(false); } });
    return () => { generation.current++; clearTimeout(timer); };
  }, [refs, refresh]);
  useEffect(() => {
    let active = true;
    api<{ policy: { available: boolean } }>("/outbox-attachments").then(({ policy }) => { if (active) setAvailable(policy.available); })
      .catch(failure => { if (active) setError(errorMessage(failure)); });
    return () => { active = false; };
  }, []);
  return <fieldset className="compose-attach-fieldset" disabled={disabled} aria-label="发送附件"><legend className="n-sr-only">发送附件</legend>
    <div className="compose-attach-head">
      <label className="compose-attach-trigger" htmlFor={id}>+ 添加发送附件</label>
      <input id={id} className="compose-attach-input" type="file" disabled={upload.hasJob || available !== true || value.length >= OUTBOX_MAX_FILES}
        onChange={event => {
          const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
          if (bytes + file.size > OUTBOX_TOTAL_BYTES) { setError("单封附件总大小不能超过 3 MiB"); return; }
          setError(""); upload.start(file);
        }} />
      <small className="compose-attach-limit">≤ 2 MiB / 最多 5 个</small>
      {!!value.length && <Button type="button" compact disabled={upload.hasJob} onClick={() => { setError(""); setRefresh(old => old + 1); }} variant="quiet" wrap>核对附件状态</Button>}
    </div>
    {available === false && <Notice role="status" tone="info">发送附件存储未配置</Notice>}
    {!!value.length && !supported && <Notice role="status" tone="info">此发送通道不支持附件；保留原引用，不会去掉附件后发送。</Notice>}
    {!!value.length && <ul className="compose-attach-chips">{value.map(item => <li key={item.id} className="compose-attach-chip"><div><strong>{item.filename}</strong><small>{item.size} B · {dateText(item.expiresAt)}</small>
      {states[item.id] && states[item.id] !== "ready" && <span role="status">附件不可用</span>}</div>
      <Button type="button" compact disabled={upload.hasJob} onClick={() => onChange(value.filter(row => row.id !== item.id))} variant="quiet" wrap>移除引用</Button></li>)}</ul>}
    {upload.hasJob && <div className="row"><Notice role="status" tone="info">{upload.pending ? "上传中" : "上传待确认"} · {upload.filename}</Notice>
      <Button type="button" compact disabled={upload.pending} onClick={() => void upload.check()} wrap>核对原上传</Button>
      <Button type="button" compact disabled={upload.pending} onClick={() => void upload.retry()} wrap>继续原上传</Button>
      <Button type="button" compact disabled={upload.pending} onClick={() => void upload.discard()} variant="quiet" wrap>取消原上传</Button></div>}
    {(error || upload.error) && <Notice role="alert" tone="danger">{error || upload.error}</Notice>}
  </fieldset>;
}
