import { Button, Notice } from "@neuro/ui";
import {
  TRANSLATION_LANGUAGES,
  type CachedSummaryPayload,
  type TranslationLangCode,
} from "./mail-ai-cache";

export function ConversationReaderSplitPane({
  mode,
  targetLang,
  pending,
  error,
  summary,
  hasHtmlTranslated,
  translatedSrcDoc,
  translatedPlain,
  iframeHeight,
  onIframeLoad,
  onClose,
  onRetry,
}: {
  mode: "ai" | "translate";
  targetLang: TranslationLangCode;
  pending: boolean;
  error: string;
  summary: CachedSummaryPayload | null;
  hasHtmlTranslated: boolean;
  translatedSrcDoc: string | null;
  translatedPlain: string;
  iframeHeight: number;
  onIframeLoad: (iframe: HTMLIFrameElement | null) => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const langLabel = TRANSLATION_LANGUAGES.find(item => item.code === targetLang)?.label ?? targetLang;
  const title = mode === "ai" ? "✦ AI 摘要" : `译文 · ${langLabel}`;

  return (
    <aside className="conv-split-secondary" role="region" aria-label={mode === "ai" ? "AI 邮件摘要" : "邮件译文"}>
      <div className="conv-split-head">
        <span className="conv-split-title">{title}</span>
        <Button
          type="button"
          variant="quiet"
          compact
          className="conv-split-close"
          aria-label="关闭分屏"
          title="关闭"
          onClick={onClose}
        >
          ✕
        </Button>
      </div>

      <div className="conv-split-body">
        {error && (
          <div className="conv-drawer-stack">
            <Notice role="alert" tone="danger">{error}</Notice>
            <div>
              <Button type="button" variant="secondary" compact onClick={onRetry}>
                重试
              </Button>
            </div>
          </div>
        )}

        {pending && !error && (
          <div className="conv-split-pending" role="status">
            {mode === "ai" ? "正在生成摘要…" : `正在翻译为${langLabel}…`}
          </div>
        )}

        {!pending && !error && mode === "ai" && summary && (
          <div className="conv-ai-summary-view">
            <h3 className="conv-ai-summary-title">{summary.summaryTitle}</h3>
            <p className="conv-ai-summary-text">{summary.summary}</p>
            {summary.deadlines.length > 0 && (
              <ul className="conv-ai-deadlines">
                {summary.deadlines.map((item, idx) => (
                  <li key={`${item.label}:${idx}`}>
                    {item.urgent ? "[紧急] " : ""}
                    {item.label}
                    {item.timeText ? `（${item.timeText}）` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!pending && !error && mode === "translate" && (
          hasHtmlTranslated && translatedSrcDoc !== null ? (
            <iframe
              title="邮件译文正文"
              data-testid="mail-translated-body"
              className="mail-html conv-mail-iframe"
              style={{ height: `${iframeHeight}px` }}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={translatedSrcDoc}
              onLoad={e => onIframeLoad(e.currentTarget)}
            />
          ) : (
            <pre className="conv-plain-pre" data-testid="mail-translated-body">
              {translatedPlain}
            </pre>
          )
        )}
      </div>
    </aside>
  );
}
