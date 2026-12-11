import { Button } from '@neuro/ui';
import { useEffect, useRef, type ReactNode } from 'react';

export function MessageWorkspace({ selected, onBack, list, children, tools, active = true }: {
  selected: boolean; onBack: () => void; list: ReactNode; children: ReactNode; tools?: ReactNode; active?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const readingRef = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const wasSelected = useRef(false), restoreFocus = useRef(false);
  useEffect(() => {
    if (active && selected) {
      if (!wasSelected.current && window.matchMedia('(max-width: 700px)').matches) readingRef.current?.focus();
    } else if (active && restoreFocus.current) {
      previous.current?.focus(); restoreFocus.current = false;
    }
    wasSelected.current = selected;
  }, [active, selected]);
  return <div className="message-workspace" data-open={selected} data-tools={!!tools}>
    <div ref={listRef} className="message-list-pane" data-testid="message-list-pane">{list}</div>
    <div ref={readingRef} className="message-reading-pane" data-testid="message-reading-pane" tabIndex={-1}>
      <div className="reader-content">
        {selected ? <><Button className="reader-back" onClick={() => {
          previous.current = listRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? null;
          restoreFocus.current = true; onBack();
        }} variant="quiet" wrap>返回邮件列表</Button>{children}</>
          : <div className="reader-empty">
            <svg viewBox="0 0 80 64" aria-hidden="true">
              <rect x="20" y="8" width="52" height="36" rx="5" transform="rotate(10 46 26)" />
              <rect x="9" y="18" width="54" height="38" rx="5" fill="var(--n-panel)" />
              <path d="m10 21 22 17q4 3 8 0l22-17M11 54l17-18m33 18L44 36" />
              <circle cx="61" cy="19" r="6" fill="var(--n-signal)" stroke="var(--n-panel)" />
            </svg>
            <h3>选择一封邮件</h3><p>在列表中打开邮件</p></div>}
      </div>
      {tools}
    </div>
  </div>;
}
