import { Button, IconButton } from "@neuro/ui";
import type { SendMode } from "./SendSchedule";

function modeTagText(mode: SendMode, scheduleTime: string): string {
  if (mode === "undo-5s") return "5s 撤回";
  if (mode === "undo-10s") return "10s 撤回";
  if (mode === "undo-20s") return "20s 撤回";
  if (mode === "queued") return "后台排队";
  if (mode === "scheduled") {
    const t = scheduleTime.includes("T") ? scheduleTime.slice(11, 16) : "";
    return t ? `定时 ${t}` : "定时发送";
  }
  return "";
}

export function ComposeActionBar({
  sendLabel,
  sendAriaLabel,
  sendDisabled,
  mode,
  scheduleTime,
  scheduleOpen,
  onToggleSchedule,
  attachOpen,
  attachCount,
  onToggleAttach,
  aiOpen,
  onToggleAi,
  formatOpen,
  onToggleFormat,
  saveDisabled,
  saveAriaLabel,
  onSave,
  newDisabled,
  newAriaLabel,
  onNew,
  showNew = true,
  toolsDisabled = false,
}: {
  sendLabel: string;
  sendAriaLabel?: string;
  sendDisabled: boolean;
  mode: SendMode;
  scheduleTime: string;
  scheduleOpen: boolean;
  onToggleSchedule(): void;
  attachOpen: boolean;
  attachCount: number;
  onToggleAttach(): void;
  aiOpen: boolean;
  onToggleAi(): void;
  formatOpen: boolean;
  onToggleFormat(): void;
  saveDisabled: boolean;
  saveAriaLabel?: string;
  onSave(): void;
  newDisabled: boolean;
  newAriaLabel?: string;
  onNew(): void;
  showNew?: boolean;
  toolsDisabled?: boolean;
}) {
  const tag = modeTagText(mode, scheduleTime);
  return (
    <footer className="compose-bar">
      <div className="compose-bar-left">
        <div className="compose-send-split">
          <Button
            type="submit"
            variant="primary"
            compact
            disabled={sendDisabled}
            aria-label={sendAriaLabel}
            className="compose-send-main"
          >
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>
            {sendLabel}
          </Button>
          <IconButton
            type="button"
            variant="primary"
            compact
            disabled={toolsDisabled}
            aria-expanded={scheduleOpen}
            className="compose-send-caret"
            label="发送安排"
            title="定时 / 排队 / 撤回缓冲"
            onClick={onToggleSchedule}
          >
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </IconButton>
        </div>

        {tag && <span className="compose-mode-tag">{tag}</span>}

        <div className="compose-bar-tools">
          <Button
            type="button"
            variant="quiet"
            compact
            className="inbox-icon-btn"
            aria-label="发送附件"
            aria-pressed={attachOpen || attachCount > 0}
            title="附件"
            onClick={onToggleAttach}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
            {attachCount > 0 && <span className="inbox-filter-badge">{attachCount}</span>}
          </Button>
          <IconButton
            type="button"
            variant="quiet"
            compact
            className="inbox-icon-btn"
            aria-pressed={aiOpen}
            label="AI 润色"
            title="AI 润色"
            onClick={onToggleAi}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 3c1 6 2 7 8 8-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-8z" /></svg>
          </IconButton>
          <IconButton
            type="button"
            variant="quiet"
            compact
            className="inbox-icon-btn"
            aria-pressed={formatOpen}
            label="排版与预览"
            title="排版与预览"
            onClick={onToggleFormat}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7V4h16v3M9 20h6M12 4v16" /></svg>
          </IconButton>
        </div>
      </div>

      <div className="compose-bar-right">
        <Button
          type="button"
          variant="quiet"
          compact
          disabled={saveDisabled}
          aria-label={saveAriaLabel ?? "保存云端草稿"}
          className="compose-save-btn"
          onClick={onSave}
        >
          存草稿
        </Button>
        {showNew && (
          <IconButton
            type="button"
            variant="quiet"
            compact
            disabled={newDisabled}
            className="inbox-icon-btn inbox-icon-danger"
            label={newAriaLabel ?? "新建另一封邮件"}
            title="新建 / 清空"
            onClick={onNew}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
          </IconButton>
        )}
      </div>
    </footer>
  );
}
