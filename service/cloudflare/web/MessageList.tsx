import { Button, Checkbox, Icon } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";
import { SenderMark } from "./MessageHeader";
import { dateText } from "./api";
import type { UnifiedMessageSummary } from "./normal-inbox";
import { canOrganizeMessage, messageSelectionKey } from "./mixed-organization-plan";
import { parseSender } from "./sender-display";

const messageState = (item: UnifiedMessageSummary) => item.sourceKind === "normal" ? item.platformState : item;

function shortTime(value: number | null) {
  if (value === null) return dateText(value);
  const d = new Date(value * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("zh-CN", { year: d.getFullYear() === now.getFullYear() ? undefined : "numeric", month: "numeric", day: "numeric" });
}

export function MessageList<T extends UnifiedMessageSummary>({ items, pending, onOpen, selection, onSelect, selectionKey, selectedKey, singleSource }: {
  singleSource?: boolean;
  items: T[]; pending: boolean; onOpen: (message: T) => void;
  selection?: string[]; onSelect?: (id: string, checked: boolean) => void;
  selectionKey?: (message: T) => string; selectedKey?: string;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  async function copyOtp(rowKey: string, code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(rowKey);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopiedKey(null), 1300);
    } catch {
      // Ignore clipboard denial silently.
    }
  }

  return <>
    <ul className="message-list" data-single-source={singleSource} data-selecting={selection && selection.length > 0 ? "true" : "false"}>
      {items.map(item => {
        const rowKey = messageSelectionKey(item);
        const id = selectionKey ? selectionKey(item) : item.id;
        const state = messageState(item);
        const sender = parseSender(item.sender);
        const subject = item.subject || "（无主题）";
        const status = (item.sourceKind === "normal" ? "普通邮箱 · 平台" : "") + (state.isRead ? "已读" : "未读")
          + (state.starred ? " · 星标" : "") + (state.archived ? " · 已归档" : "")
          + (item.sourceKind === "normal" && item.platformState.trashedAt !== null ? " · 回收站" : "");
        const showSource = Boolean(item.mailboxAddress && !singleSource);
        const hasLine3 = Boolean(item.snippet || showSource);

        return <li key={rowKey} data-unread={!state.isRead}>
          {onSelect && canOrganizeMessage(item) && (selectionKey || item.sourceKind !== "normal") && (
            <Checkbox
              aria-label={`选择邮件 ${subject}`}
              checked={selection?.includes(id) ?? false}
              disabled={pending || (!selection?.includes(id) && (selection?.length ?? 0) >= 50)}
              onChange={event => onSelect(id, event.target.checked)}
            />
          )}
          <div className="message-card-wrap">
            <Button
              className="message-open"
              aria-label={subject}
              aria-description={`${item.sender} · ${dateText(item.receivedAt)} · ${status}`}
              aria-pressed={selectedKey === rowKey}
              disabled={pending}
              onClick={() => onOpen(item)}
              variant="quiet"
              wrap
            >
              <span className="message-unread-dot" aria-hidden="true" />
              <SenderMark sender={item.sender} />
              <span className="message-summary">
                <span className="message-from">
                  <bdi title={item.sender}>{sender.name}</bdi>
                  {state.starred && <Icon name="star" />}
                  <time title={dateText(item.receivedAt)}>{shortTime(item.receivedAt)}</time>
                </span>
                <bdi className="message-subject" title={subject}>{subject}</bdi>
                {hasLine3 && (
                  <span className="message-preview-line">
                    {item.snippet && <small className="message-snippet"><bdi>{item.snippet}</bdi></small>}
                    {item.mailboxAddress && (
                      <small className={singleSource ? "n-sr-only" : "message-source"} title={item.mailboxAddress}>
                        {item.mailboxDisplayName && item.mailboxDisplayName !== item.mailboxAddress && `${item.mailboxDisplayName} · `}
                        {item.mailboxAddress}
                        {item.sourceKind === "normal" && item.serverFolderId && ` · ${item.serverFolderName || "服务器文件夹"}`}
                      </small>
                    )}
                  </span>
                )}
                {!hasLine3 && item.mailboxAddress && (
                  <small className={singleSource ? "n-sr-only" : "message-source"} title={item.mailboxAddress}>
                    {item.mailboxDisplayName && item.mailboxDisplayName !== item.mailboxAddress && `${item.mailboxDisplayName} · `}
                    {item.mailboxAddress}
                    {item.sourceKind === "normal" && item.serverFolderId && ` · ${item.serverFolderName || "服务器文件夹"}`}
                  </small>
                )}
                <small className={state.archived || (item.sourceKind === "normal" && item.platformState.trashedAt !== null) ? "message-state" : "n-sr-only"}>{status}</small>
              </span>
            </Button>
            {item.otpCode && (
              <Button
                type="button"
                variant="quiet"
                compact
                className={`message-otp-pill${copiedKey === rowKey ? " is-copied" : ""}`}
                aria-label={`复制验证码 ${item.otpCode}`}
                title="点击复制验证码"
                onClick={() => void copyOtp(rowKey, item.otpCode!)}
              >
                {copiedKey === rowKey ? "已复制" : item.otpCode}
              </Button>
            )}
          </div>
        </li>;
      })}
    </ul>
    {items.length === 0 && <p>暂无匹配的缓存邮件</p>}
  </>;
}
