import { IconButton } from "@neuro/ui";
import { useEffect } from "react";

export type ComposeDockMode = "docked" | "expanded" | "minimized";

export interface ComposeDockMeta {
  title: string;
  pill?: { text: string; tone?: "saved" | "dirty" | "info" } | null;
}

export function ComposeDockHeader({
  open,
  mode,
  meta,
  onModeChange,
  onClose,
}: {
  open: boolean;
  mode: ComposeDockMode;
  meta: ComposeDockMeta;
  onModeChange(mode: ComposeDockMode): void;
  onClose(): void;
}) {
  useEffect(() => {
    if (!open || mode !== "expanded") return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onModeChange("docked");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, mode, onModeChange]);

  const minimized = mode === "minimized";
  const expanded = mode === "expanded";

  return (
    <header className="compose-dock-head">
      <div
        className="compose-dock-title-wrap"
        onClick={minimized ? () => onModeChange("docked") : undefined}
      >
        <span className="compose-dock-title" title={meta.title}>{meta.title || "新邮件"}</span>
        {meta.pill && (
          <span className={`compose-dock-pill tone-${meta.pill.tone ?? "info"}`}>{meta.pill.text}</span>
        )}
      </div>
      <div className="compose-dock-win-acts">
        <IconButton
          type="button"
          variant="quiet"
          compact
          className="compose-win-btn"
          label={minimized ? "还原写信窗口" : "最小化写信窗口"}
          title={minimized ? "还原" : "最小化"}
          onClick={() => onModeChange(minimized ? "docked" : "minimized")}
        >
          {minimized
            ? <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M5 15l7-7 7 7" /></svg>
            : <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>}
        </IconButton>
        <IconButton
          type="button"
          variant="quiet"
          compact
          className="compose-win-btn compose-dock-expand-btn"
          label={expanded ? "还原停靠写信" : "展开专注写信"}
          title={expanded ? "还原停靠" : "展开"}
          onClick={() => onModeChange(expanded ? "docked" : "expanded")}
        >
          {expanded
            ? <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" /></svg>
            : <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>}
        </IconButton>
        <IconButton
          type="button"
          variant="quiet"
          compact
          className="compose-win-btn"
          label="关闭写信窗口"
          title="关闭"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </IconButton>
      </div>
    </header>
  );
}
