import { Button } from '@neuro/ui';
import { MailArtwork } from './MailArtwork';
import { useEffect, useRef, type ReactNode } from 'react';

export function MessageWorkspace({ selected, onBack, list, children, tools, active = true, listFirst = false, hasItems = false, readingKey }: {
  listFirst?: boolean; hasItems?: boolean; readingKey?: string | null;
  selected: boolean; onBack: () => void; list: ReactNode; children: ReactNode; tools?: ReactNode; active?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const readingRef = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const wasSelected = useRef(false), restoreFocus = useRef(false);
  useEffect(() => {
    if (!readingKey || !active) return;
    readingRef.current?.scrollTo(0, 0);
    listRef.current?.querySelector('.message-open[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [readingKey, active]);
  useEffect(() => {
    if (active && selected) {
      if (!wasSelected.current && (listFirst || window.matchMedia('(max-width: 700px)').matches)) {
        readingRef.current?.focus({ preventScroll: true });
        if (window.matchMedia('(max-width: 700px)').matches) readingRef.current?.scrollIntoView({ block: 'start' });
      }
    } else if (active && restoreFocus.current) {
      previous.current?.focus(); restoreFocus.current = false;
    }
    wasSelected.current = selected;
  }, [active, selected, listFirst]);
  return <div className="message-workspace" data-open={selected} data-tools={!!tools} data-list-first={listFirst} data-has-items={hasItems}>
    <div ref={listRef} className="message-list-pane" data-testid="message-list-pane">{list}</div>
    <div ref={readingRef} className="message-reading-pane" hidden={listFirst && !selected && !hasItems} data-testid="message-reading-pane" tabIndex={-1}>
      <div className="reader-content">
        {selected ? <><Button className="reader-back" aria-label="返回邮件列表" onClick={() => {
          previous.current = listRef.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ?? null;
          restoreFocus.current = true; onBack();
        }} variant="quiet" compact wrap><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m6-6-6 6 6 6" /></svg>返回</Button>{children}</>
          : <div className="reader-empty">
            <MailArtwork />
            <h3>选择一封邮件</h3></div>}
      </div>
      {tools}
    </div>
  </div>;
}
