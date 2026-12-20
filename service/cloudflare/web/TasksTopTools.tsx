import { Button, IconButton, Input } from "@neuro/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentService } from "./agent-services-api";
import type { BoardTask } from "./board-tasks-api";
import { TopbarBindMenu } from "./TopbarBindMenu";

export function TasksTopTools({
  agentFilter,
  onAgentFilterChange,
  query,
  onQueryChange,
  agents,
  tasks,
  onOpenBindMail,
  onOpenBindAgent,
  onRefresh,
}: {
  agentFilter: string;
  onAgentFilterChange: (agentId: string) => void;
  query: string;
  onQueryChange: (value: string) => void;
  agents: readonly AgentService[];
  tasks: readonly BoardTask[];
  onOpenBindMail: () => void;
  onOpenBindAgent: () => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  const activeAgents = useMemo(
    () => agents.filter(a => a.status === "active" && a.trustLevel !== "blocked"),
    [agents],
  );
  const selectedAgent = useMemo(
    () => (agentFilter === "all" ? null : activeAgents.find(a => a.id === agentFilter) ?? null),
    [agentFilter, activeAgents],
  );

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointerDown(event: PointerEvent) {
      if (popRef.current && !popRef.current.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <>
      <div ref={popRef} className="topbar-pop-anchor">
        <Button
          type="button"
          variant="quiet"
          compact
          className="topbar-switcher-btn"
          aria-label="筛选 Agent"
          aria-expanded={open}
          aria-haspopup="listbox"
          data-open={open ? "true" : "false"}
          title={selectedAgent ? selectedAgent.displayName : "全部 Agent"}
          onClick={() => setOpen(prev => !prev)}
        >
          {selectedAgent && <span className="nm-dot is-agent" aria-hidden="true" />}
          <span className="topbar-switcher-label">{selectedAgent ? selectedAgent.displayName : "全部 Agent"}</span>
          <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </Button>

        {open && (
          <div className="topbar-popover" role="listbox" aria-label="Agent 筛选">
            <Button
              type="button"
              variant="quiet"
              compact
              className="topbar-pop-item"
              aria-pressed={agentFilter === "all"}
              onClick={() => { onAgentFilterChange("all"); setOpen(false); }}
            >
              <span className="topbar-pop-left">
                <span className="topbar-pop-addr">全部 Agent</span>
              </span>
              <span className="topbar-pop-cnt">{tasks.length}</span>
            </Button>
            {activeAgents.length > 0 && <div className="topbar-pop-sep" />}
            {activeAgents.map(ag => (
              <Button
                key={ag.id}
                type="button"
                variant="quiet"
                compact
                className="topbar-pop-item"
                aria-pressed={agentFilter === ag.id}
                onClick={() => { onAgentFilterChange(ag.id); setOpen(false); }}
              >
                <span className="topbar-pop-left">
                  <span className="nm-dot is-agent" aria-hidden="true" />
                  <span className="topbar-pop-addr" title={ag.emailAddress}>{ag.displayName}</span>
                </span>
                <span className="topbar-pop-cnt">{tasks.filter(t => t.agentServiceId === ag.id).length}</span>
              </Button>
            ))}
          </div>
        )}
      </div>

      <div className="topbar-search-wrap">
        <svg className="topbar-search-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <Input
          type="search"
          aria-label="搜索任务"
          className="topbar-search-input"
          placeholder="搜索任务…"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
        />
      </div>

      <TopbarBindMenu onOpenBindMail={onOpenBindMail} onOpenBindAgent={onOpenBindAgent} />

      <IconButton
        type="button"
        variant="quiet"
        compact
        className="topbar-icon-btn"
        label="刷新任务"
        title="刷新"
        onClick={onRefresh}
      >
        <svg viewBox="0 0 24 24" width="13.5" height="13.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-15-3m-1 5a8 8 0 0 0 15 3" />
        </svg>
      </IconButton>
    </>
  );
}
