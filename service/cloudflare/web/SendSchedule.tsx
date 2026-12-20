import { Field, Input, Select } from '@neuro/ui';
import { useId, type KeyboardEvent } from "react";

export function preventImplicitSend(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) event.preventDefault();
}

export type SendMode = "direct" | "undo-5s" | "undo-10s" | "undo-20s" | "queued" | "scheduled";

export function undoGraceSeconds(mode: SendMode): number | null {
  if (mode === "undo-5s") return 5;
  if (mode === "undo-10s") return 10;
  if (mode === "undo-20s") return 20;
  return null;
}

export function scheduledValue(mode: SendMode, localTime: string): number | null | undefined {
  if (mode === "direct") return undefined;
  const grace = undoGraceSeconds(mode);
  if (grace !== null) return Math.floor(Date.now() / 1000) + grace;
  if (mode === "queued") return null;
  const time = new Date(localTime).getTime(), now = Date.now();
  if (!Number.isFinite(time) || time <= now || time > now + 30 * 86400000) throw new Error("请选择未来 30 天内的计划发送时间");
  return Math.floor(time / 1000);
}

export function SendSchedule({ mode, time, disabled, onChange, compact }: {
  mode: SendMode; time: string; disabled: boolean; onChange: (mode: SendMode, time: string) => void; compact?: boolean;
}) {
  const id = useId(), date = new Date(time);
  return <fieldset className={compact ? "compose-schedule-compact" : undefined} disabled={disabled}><legend className={compact ? "n-sr-only" : undefined}>发送安排</legend>
    <Field label="发送方式"><Select id={`${id}-mode`} value={mode} onChange={e => onChange(e.target.value as SendMode, time)}>
      <option value="direct">立即发送</option>
      <option value="undo-5s">防误发撤回缓冲（5 秒）</option>
      <option value="undo-10s">防误发撤回缓冲（10 秒）</option>
      <option value="undo-20s">防误发撤回缓冲（20 秒）</option>
      <option value="queued">后台排队</option>
      <option value="scheduled">定时发送</option>
    </Select></Field>
    {mode === "scheduled" && <><Field label="计划发送时间">
      <Input id={`${id}-time`} type="datetime-local" value={time} required onChange={e => onChange(mode, e.target.value)} /></Field>
      {Number.isFinite(date.getTime()) && <small>{date.toLocaleString()} · UTC {date.toISOString()}</small>}</>}
  </fieldset>;
}
