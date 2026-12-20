import { IconButton } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { dateText } from "./api";
import { parseSender } from "./sender-display";

export function SenderMark({ sender }: { sender: string }) {
  const { name } = parseSender(sender);
  const first = name.match(/[\p{L}\p{N}]/u)?.[0] ?? "@";
  return <span className="sender-mark" data-tint={first.codePointAt(0)! % 4} aria-hidden="true">{first.toUpperCase()}</span>;
}

export function MessageHeader({ subject, sender, recipient, receivedAt }: {
  subject: string; sender: string; recipient: string; receivedAt: number | null;
}) {
  const { name, email } = parseSender(sender);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  async function copyRecipient() {
    if (!recipient) return;
    try {
      await navigator.clipboard.writeText(recipient);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1300);
    } catch {
      // Ignore clipboard denial silently.
    }
  }

  return <header className="letter-header">
    <h3>{subject || "（无主题）"}</h3>
    <div className="letter-byline">
      <SenderMark sender={sender} />
      <div className="letter-byline-meta">
        <div className="letter-sender-line">
          <strong><bdi>{name}</bdi></strong>
          {email && <small className="letter-sender-email"><bdi>&lt;{email}&gt;</bdi></small>}
        </div>
        <div className="letter-recipient-line">
          <small>收件人：<bdi>{recipient}</bdi></small>
          {recipient && (
            <IconButton
              type="button"
              variant="quiet"
              compact
              className={`inbox-micro-btn${copied ? " is-ok" : ""}`}
              label={`复制收件人 ${recipient}`}
              title={copied ? "已复制" : "复制收件地址"}
              onClick={() => void copyRecipient()}
            >
              {copied
                ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12" /></svg>
                : <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>}
            </IconButton>
          )}
        </div>
      </div>
      <small className="letter-date">{dateText(receivedAt)}</small>
    </div>
  </header>;
}
