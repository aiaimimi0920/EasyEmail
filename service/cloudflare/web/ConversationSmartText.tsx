import { Button } from "@neuro/ui";
import { useMemo, type ReactNode } from "react";

const HREF_IN_HTML_RE = /\bhref\s*=\s*["'](https?:\/\/[^"'\s<>]+)["']/gi;
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"')]+/gi;
const FOOTER_LINE_RE = /^(?:--\s*$|copyright\s*©|©\s*20\d{2}|此通知会自动发送|此邮件由系统自动发送|unsubscribe\b)/i;

export function extractExternalLinks(text: string, html: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const cleaned = raw.replace(/[.,;:!?)]+$/, "").trim();
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    found.push(cleaned);
  };
  for (const m of html.matchAll(HREF_IN_HTML_RE)) {
    if (m[1]) push(m[1]);
    if (found.length >= 25) break;
  }
  if (found.length < 25) {
    for (const m of text.matchAll(URL_IN_TEXT_RE)) {
      if (m[0]) push(m[0]);
      if (found.length >= 25) break;
    }
  }
  return found;
}

function shortLinkLabel(rawUrl: string): { host: string; tail: string } {
  try {
    const parsed = new URL(rawUrl);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const segs = cleanPath.split("/").filter(Boolean);
    const lastSeg = segs.length > 0 ? `/${segs[segs.length - 1]!.slice(0, 22)}` : "";
    return { host: parsed.hostname, tail: lastSeg };
  } catch {
    return { host: rawUrl.slice(0, 32), tail: "" };
  }
}

function splitBodyAndFooter(raw: string): { mainLines: string[]; footerLines: string[] } {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let splitIdx = -1;
  for (let i = Math.max(1, lines.length - 6); i < lines.length; i++) {
    if (FOOTER_LINE_RE.test(lines[i]!.trim())) {
      splitIdx = i;
      break;
    }
  }
  if (splitIdx < 0) return { mainLines: lines, footerLines: [] };
  return {
    mainLines: lines.slice(0, splitIdx),
    footerLines: lines.slice(splitIdx).filter(l => l.trim().length > 0),
  };
}

function renderLineWithLinkChips(line: string, onInspectUrl: (url: string) => void): ReactNode[] {
  const parts: ReactNode[] = [];
  let cursor = 0;
  let keyIdx = 0;
  for (const match of line.matchAll(URL_IN_TEXT_RE)) {
    const raw = match[0]!;
    const idx = match.index ?? 0;
    const cleaned = raw.replace(/[.,;:!?)]+$/, "");
    const trailing = raw.slice(cleaned.length);
    if (idx > cursor) parts.push(line.slice(cursor, idx));
    const { host, tail } = shortLinkLabel(cleaned);
    parts.push(
      <Button
        key={`lk-${keyIdx++}`}
        type="button"
        variant="quiet"
        compact
        className="conv-link-chip"
        title={cleaned}
        onClick={() => onInspectUrl(cleaned)}
      >
        <span>{host}{tail}</span>
        <span aria-hidden="true">↗</span>
      </Button>,
    );
    if (trailing) parts.push(trailing);
    cursor = idx + raw.length;
  }
  if (cursor < line.length) parts.push(line.slice(cursor));
  return parts;
}

export function ConversationSmartText({
  text,
  onInspectUrl,
}: {
  text: string;
  onInspectUrl: (url: string) => void;
}) {
  const { mainLines, footerLines } = useMemo(() => splitBodyAndFooter(text), [text]);
  return (
    <div className="conv-smart-text" data-testid="mail-body">
      <div className="conv-smart-paragraphs">
        {mainLines.map((line, idx) =>
          line.trim() ? (
            <p key={idx}>{renderLineWithLinkChips(line, onInspectUrl)}</p>
          ) : (
            <div key={idx} className="conv-smart-gap" aria-hidden="true" />
          ),
        )}
      </div>
      {footerLines.length > 0 && (
        <footer className="conv-smart-footer">
          {footerLines.map((line, idx) => (
            <div key={idx}>{renderLineWithLinkChips(line, onInspectUrl)}</div>
          ))}
        </footer>
      )}
    </div>
  );
}
