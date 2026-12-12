import { Button, Notice } from '@neuro/ui';
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import type { SendJob } from "./send-jobs";

export function UndoSendBanner({ job, basePath = "/send-jobs", onUndone, onStatusError }: {
  job: SendJob | null;
  basePath?: string;
  onUndone(cancelledJob: SendJob): void;
  onStatusError?(msg: string): void;
}) {
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [cancelling, setCancelling] = useState(false);
  const cancelKeyRef = useRef<string>("");
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (!job || !job.cancellable || job.state !== "queued") {
      setRemainingSec(0);
      cancelKeyRef.current = "";
      return;
    }
    const updateRemaining = () => {
      const diff = Math.max(0, job.dueAt - Math.floor(Date.now() / 1000));
      setRemainingSec(diff);
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 500);
    return () => window.clearInterval(timer);
  }, [job]);

  if (!job || !job.cancellable || job.state !== "queued" || (!cancelKeyRef.current && (remainingSec <= 0 || remainingSec > 60))) {
    return null;
  }

  async function undoNow() {
    if (!job || cancelling) return;
    setCancelling(true);
    if (!cancelKeyRef.current) cancelKeyRef.current = crypto.randomUUID();
    try {
      const res = await api<{ job: SendJob }>(
        `${basePath}/${job.id}/cancel`,
        "POST",
        { expectedRevision: job.revision },
        { "idempotency-key": cancelKeyRef.current },
      );
      if (!active.current) return;
      const next = res.job;
      if (!next || next.id !== job.id || next.requestKey !== job.requestKey || next.state !== "cancelled"
        || next.accountId !== job.accountId || next.mailboxId !== job.mailboxId || !(next.revision > job.revision)) {
        onStatusError?.("未确认撤回，请核对原任务，勿重复发送。"); return;
      }
      cancelKeyRef.current = ""; onUndone(next);
    } catch (err) {
      if (active.current) onStatusError?.("未确认撤回：" + errorMessage(err));
    } finally {
      setCancelling(false);
    }
  }

  return <div className="row" role="region" aria-label="撤回发送缓冲">
    <Notice role="status" tone="info">
      {remainingSec > 0 ? <>距计划发送约 <strong>{remainingSec} 秒</strong>，撤回以服务器确认为准。</> : "已到计划时间，请核对撤回结果。"}
    </Notice>
    <Button type="button" variant="primary" disabled={cancelling} onClick={() => void undoNow()} wrap>
      {cancelling ? "正在撤回…" : remainingSec > 0 ? `撤回发送 (${remainingSec}s)` : "核对撤回结果"}
    </Button>
  </div>;
}
