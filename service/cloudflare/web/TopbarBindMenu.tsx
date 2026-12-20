import { Button, IconButton } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";

export function TopbarBindMenu({
  onOpenBindMail,
  onOpenBindAgent,
}: {
  onOpenBindMail: () => void;
  onOpenBindAgent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="topbar-pop-anchor">
      <IconButton
        type="button"
        variant="quiet"
        compact
        className="topbar-icon-btn"
        label="绑定外部邮箱或 Agent"
        title="绑定外部邮箱或 Agent"
        aria-expanded={open}
        aria-haspopup="menu"
        data-open={open ? "true" : "false"}
        onClick={() => setOpen(prev => !prev)}
      >
        <svg viewBox="0 0 24 24" width="14.5" height="14.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </IconButton>

      {open && (
        <div className="topbar-popover is-compact" role="menu" aria-label="绑定选项">
          <Button
            type="button"
            variant="quiet"
            compact
            role="menuitem"
            className="topbar-pop-item"
            onClick={() => { setOpen(false); onOpenBindMail(); }}
          >
            <span className="topbar-pop-left">
              <span className="nm-dot is-long" aria-hidden="true" />
              <span>绑定外部邮箱</span>
            </span>
          </Button>
          <Button
            type="button"
            variant="quiet"
            compact
            role="menuitem"
            className="topbar-pop-item"
            onClick={() => { setOpen(false); onOpenBindAgent(); }}
          >
            <span className="topbar-pop-left">
              <span className="nm-dot is-agent" aria-hidden="true" />
              <span>绑定外部 Agent</span>
            </span>
          </Button>
        </div>
      )}
    </div>
  );
}
