import { Button } from "@neuro/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  extractTranslatableTextSegments,
  groupSegmentsIntoBatches,
  type MailTranslationState,
} from "../../base/src/domain/mail-dom-translation";
import { evaluateMailPhishingSecurity, inspectExternalLinkSafety } from "../../base/src/domain/mail-phishing-evaluator";
import { buildSandboxedReaderDocument } from "../../base/src/domain/mail-safe-html-engine";
import { api, errorMessage } from "./api";
import { ConversationReaderSplitPane } from "./ConversationReaderSplitPane";
import { ConversationSmartText } from "./ConversationSmartText";
import {
  buildSummaryCacheKey,
  buildTranslationCacheKey,
  getSummaryFromMemory,
  getTranslationFromMemory,
  lookupServerAiCache,
  setSummaryInMemory,
  setTranslationInMemory,
  TRANSLATION_LANGUAGES,
  type CachedSummaryPayload,
  type CachedTranslationPayload,
  type TranslationLangCode,
} from "./mail-ai-cache";
import { createMailHtmlSource, readInertPlainText, translatedFidelityHtml, translatedPlainText } from "./mail-body-rendering";
import { MailSecurityBanner } from "./MailSecurityBanner";
import { useMailTransfer } from "./useMailTransfer";

export function ConversationMailReader({
  messageKey,
  subject,
  text,
  html,
  sender,
  replyAddress,
  attachmentFilenames,
}: {
  messageKey: string;
  subject?: string;
  text: string;
  html: string;
  sender?: string;
  replyAddress?: string | null;
  attachmentFilenames?: readonly string[];
}) {
  const hasHtml = Boolean(html.trim());
  const [viewMode, setViewMode] = useState<"clean" | "plain">("clean");
  const [splitMode, setSplitMode] = useState<"ai" | "translate" | null>(null);
  const [targetLang, setTargetLang] = useState<TranslationLangCode>("zh-CN");
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const [splitPending, setSplitPending] = useState(false);
  const [splitError, setSplitError] = useState("");
  const [summary, setSummary] = useState<CachedSummaryPayload | null>(null);
  const [translatedSegments, setTranslatedSegments] = useState<Record<string, string> | null>(null);

  const [trustedDomains, setTrustedDomains] = useState<string[]>([]);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [origFrameHeight, setOrigFrameHeight] = useState(520);
  const [transFrameHeight, setTransFrameHeight] = useState(520);

  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const activeTaskAbort = useRef<AbortController | null>(null);

  const securityAssessment = useMemo(
    () => evaluateMailPhishingSecurity({
      senderHeader: sender,
      replyToAddresses: replyAddress ? [replyAddress] : [],
      htmlBody: html,
      attachmentFilenames,
    }),
    [sender, replyAddress, html, attachmentFilenames],
  );

  const authorize = useMailTransfer([messageKey, subject, text, html, securityAssessment.level]);

  useEffect(() => {
    activeTaskAbort.current?.abort();
    activeTaskAbort.current = null;
    setSplitMode(null);
    setLangMenuOpen(false);
    setSplitPending(false);
    setSplitError("");
    setSummary(getSummaryFromMemory(buildSummaryCacheKey(messageKey)));
    setTranslatedSegments(getTranslationFromMemory(buildTranslationCacheKey(messageKey, targetLang))?.segmentsMap ?? null);
    setPendingHref(null);
    return () => {
      activeTaskAbort.current?.abort();
      activeTaskAbort.current = null;
    };
  }, [messageKey]);

  useEffect(() => {
    if (!langMenuOpen) return;
    function onDocMouseDown(event: MouseEvent) {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target as Node)) {
        setLangMenuOpen(false);
      }
    }
    function onDocKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setLangMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  }, [langMenuOpen]);

  const plainText = useMemo(
    () => (text.trim() ? text : hasHtml ? readInertPlainText(html) : ""),
    [text, html, hasHtml],
  );
  // Default-load normal remote images in HTML mail while continuing to strip 1x1 tracking pixels.
  const source = useMemo(() => createMailHtmlSource(html), [html]);
  const sanitized = useMemo(
    () => (viewMode === "clean" && hasHtml ? source.forFidelity(true) : null),
    [viewMode, hasHtml, source],
  );

  const htmlSrcDoc = useMemo(() => {
    if (!sanitized) return null;
    return buildSandboxedReaderDocument({
      html: sanitized.purified,
      css: sanitized.css,
      schemeMode: "adaptive-dark",
      allowRemoteImages: true,
    });
  }, [sanitized]);

  const translationState = useMemo<MailTranslationState | null>(
    () => (translatedSegments ? { mode: "translated", targetLang, segments: translatedSegments } : null),
    [translatedSegments, targetLang],
  );

  const translatedSrcDoc = useMemo(() => {
    if (!sanitized || !translationState) return null;
    return buildSandboxedReaderDocument({
      html: translatedFidelityHtml(sanitized.purified, translationState),
      css: sanitized.css,
      schemeMode: "adaptive-dark",
      allowRemoteImages: true,
    });
  }, [sanitized, translationState]);

  const displayPlain = plainText || "（无正文）";
  const displayTranslatedPlain = useMemo(
    () => translatedPlainText(plainText, translationState) || "（无译文）",
    [plainText, translationState],
  );

  const measureIframeHeight = useCallback(
    (iframe: HTMLIFrameElement | null, setter: (next: number) => void) => {
      if (!iframe) return;
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        const h = Math.max(doc.documentElement?.scrollHeight ?? 0, doc.body?.scrollHeight ?? 0);
        if (h > 120) setter(Math.min(Math.max(h + 24, 320), 6400));
      } catch {
        // Cross-origin isolated sandbox fallback keeps default comfortable height.
      }
    },
    [],
  );

  const pendingCheck = pendingHref ? inspectExternalLinkSafety(pendingHref, trustedDomains) : null;

  function closeSplitPane() {
    activeTaskAbort.current?.abort();
    activeTaskAbort.current = null;
    setSplitMode(null);
    setSplitPending(false);
    setSplitError("");
    setLangMenuOpen(false);
  }

  async function openAiSummarySplit() {
    activeTaskAbort.current?.abort();
    setLangMenuOpen(false);
    setSplitMode("ai");
    setSplitError("");

    const cacheKey = buildSummaryCacheKey(messageKey);
    const memHit = getSummaryFromMemory(cacheKey);
    if (memHit) {
      setSummary(memHit);
      setSplitPending(false);
      return;
    }

    const req = new AbortController();
    activeTaskAbort.current = req;
    setSplitPending(true);
    try {
      const serverHit = await lookupServerAiCache<CachedSummaryPayload & { kind?: string }>(cacheKey, req.signal);
      if (req.signal.aborted) return;
      if (serverHit && typeof serverHit.summaryTitle === "string") {
        const cleanHit: CachedSummaryPayload = {
          summaryTitle: serverHit.summaryTitle,
          summary: serverHit.summary ?? "",
          deadlines: Array.isArray(serverHit.deadlines) ? serverHit.deadlines : [],
        };
        setSummaryInMemory(cacheKey, cleanHit);
        setSummary(cleanHit);
        return;
      }

      const decision = await authorize("analysis", "邮件正文和按设置包含的主题");
      if (!decision || req.signal.aborted || activeTaskAbort.current !== req) {
        if (!decision && !req.signal.aborted) setSplitMode(null);
        return;
      }

      const resp = await api<{
        result: { kind: "summary" } & CachedSummaryPayload;
      }>(
        "/ai/analyze",
        "POST",
        {
          task: "summary",
          cacheKey,
          subject,
          text,
          html,
          securityLevel: securityAssessment.level,
          ...decision,
        },
        undefined,
        req.signal,
      );
      if (req.signal.aborted) return;
      const nextSummary: CachedSummaryPayload = {
        summaryTitle: resp.result.summaryTitle,
        summary: resp.result.summary,
        deadlines: resp.result.deadlines ?? [],
      };
      setSummaryInMemory(cacheKey, nextSummary);
      setSummary(nextSummary);
    } catch (failure) {
      if (!req.signal.aborted) setSplitError(errorMessage(failure));
    } finally {
      if (activeTaskAbort.current === req) {
        activeTaskAbort.current = null;
        setSplitPending(false);
      }
    }
  }

  async function selectLanguageAndTranslate(lang: TranslationLangCode) {
    activeTaskAbort.current?.abort();
    setLangMenuOpen(false);
    setTargetLang(lang);
    setSplitMode("translate");
    setSplitError("");

    const cacheKey = buildTranslationCacheKey(messageKey, lang);
    const memHit = getTranslationFromMemory(cacheKey);
    if (memHit) {
      setTranslatedSegments(memHit.segmentsMap);
      setSplitPending(false);
      return;
    }

    const req = new AbortController();
    activeTaskAbort.current = req;
    setSplitPending(true);
    try {
      const rawSegments = extractTranslatableTextSegments({
        textBody: text,
        htmlBody: source.forTranslation() || undefined,
      });
      if (rawSegments.length === 0) {
        setSplitError("当前邮件无可见文本段落可供翻译");
        return;
      }

      const serverHit = await lookupServerAiCache<CachedTranslationPayload>(cacheKey, req.signal);
      if (req.signal.aborted) return;
      if (serverHit?.segmentsMap && rawSegments.every(seg => typeof serverHit.segmentsMap[seg] === "string")) {
        setTranslationInMemory(cacheKey, serverHit);
        setTranslatedSegments(serverHit.segmentsMap);
        return;
      }

      const decision = await authorize("translation", "本封邮件的可见正文片段");
      if (!decision || req.signal.aborted || activeTaskAbort.current !== req) {
        if (!decision && !req.signal.aborted) setSplitMode(null);
        return;
      }

      const batches = groupSegmentsIntoBatches(rawSegments);
      const nextMap: Record<string, string> = Object.create(null);
      let sourceLanguage = "auto";
      for (const batch of batches) {
        const resp = await api<{ sourceLanguage: string; translations: string[] }>(
          "/ai/translate",
          "POST",
          {
            sourceLang: "auto",
            cacheKey,
            ...decision,
            targetLang: lang,
            segments: batch,
            securityLevel: securityAssessment.level,
          },
          undefined,
          req.signal,
        );
        if (req.signal.aborted) return;
        sourceLanguage = resp.sourceLanguage || sourceLanguage;
        batch.forEach((src, idx) => {
          const val = resp.translations[idx]?.trim();
          if (val) nextMap[src] = val;
        });
      }
      setTranslationInMemory(cacheKey, { sourceLanguage, segmentsMap: nextMap });
      setTranslatedSegments(nextMap);
    } catch (failure) {
      if (!req.signal.aborted) setSplitError(errorMessage(failure));
    } finally {
      if (activeTaskAbort.current === req) {
        activeTaskAbort.current = null;
        setSplitPending(false);
      }
    }
  }

  const activeLangLabel = TRANSLATION_LANGUAGES.find(l => l.code === targetLang)?.label ?? "简体中文";
  const originalContent = viewMode === "plain" ? (
    <pre className="conv-plain-pre" data-testid="mail-body">{displayPlain}</pre>
  ) : htmlSrcDoc !== null ? (
    <iframe
      title="安全邮件正文"
      data-testid="mail-body"
      className="mail-html conv-mail-iframe"
      style={{ height: `${origFrameHeight}px` }}
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={htmlSrcDoc}
      onLoad={e => measureIframeHeight(e.currentTarget, setOrigFrameHeight)}
    />
  ) : (
    <ConversationSmartText text={displayPlain} onInspectUrl={url => setPendingHref(url)} />
  );

  return (
    <section className="conv-reader-surface" aria-label="邮件正文">
      <MailSecurityBanner verdict={securityAssessment} />

      <div className="conv-aux-bar" role="toolbar" aria-label="阅读辅助">
        <div className="conv-aux-left">
          <Button
            type="button"
            variant="quiet"
            compact
            className="conv-aux-btn"
            aria-pressed={splitMode === "ai"}
            onClick={() => (splitMode === "ai" ? closeSplitPane() : void openAiSummarySplit())}
          >
            ✦ AI 摘要
          </Button>

          <div className="conv-lang-anchor" ref={langMenuRef}>
            <Button
              type="button"
              variant="quiet"
              compact
              className="conv-aux-btn"
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              aria-pressed={splitMode === "translate"}
              onClick={() => setLangMenuOpen(v => !v)}
            >
              <span>{splitMode === "translate" ? `翻译 · ${activeLangLabel}` : "翻译"}</span>
              <span aria-hidden="true">▾</span>
            </Button>

            {langMenuOpen && (
              <div className="conv-lang-popover" role="menu" aria-label="选择翻译语言">
                {TRANSLATION_LANGUAGES.map(item => {
                  const cached = Boolean(getTranslationFromMemory(buildTranslationCacheKey(messageKey, item.code)));
                  const selected = splitMode === "translate" && targetLang === item.code;
                  return (
                    <Button
                      key={item.code}
                      type="button"
                      variant="quiet"
                      compact
                      role="menuitem"
                      className={`conv-lang-option${selected ? " is-selected" : ""}`}
                      onClick={() => void selectLanguageAndTranslate(item.code)}
                    >
                      <span>{item.label}</span>
                      {cached && <span className="conv-lang-cached">已缓存</span>}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="reader-mode-bar" role="group" aria-label="正文视图">
          <Button type="button" variant="quiet" compact aria-pressed={viewMode === "clean"} onClick={() => setViewMode("clean")}>
            阅读视图
          </Button>
          <Button type="button" variant="quiet" compact aria-pressed={viewMode === "plain"} onClick={() => setViewMode("plain")}>
            纯文本
          </Button>
        </div>
      </div>

      {pendingCheck && pendingCheck.safeHref && (
        <div className="conv-link-confirm" role="region" aria-label="确认打开外部链接">
          <div className="conv-link-confirm-meta">
            <span>
              目标域名：<strong>{pendingCheck.hostname}</strong>
              {pendingCheck.isPunycode ? "（疑似同形异义仿冒域名）" : ""}
            </span>
            <code>{pendingCheck.safeHref.slice(0, 160)}</code>
          </div>
          <div className="conv-drawer-controls">
            <Button
              type="button"
              variant="primary"
              compact
              onClick={() => {
                const verified = inspectExternalLinkSafety(pendingCheck.safeHref!, trustedDomains);
                if (verified.safeHref && (verified.scheme === "https" || verified.scheme === "http")) {
                  window.open(verified.safeHref, "_blank", "noopener,noreferrer");
                }
                setPendingHref(null);
              }}
            >
              确认打开
            </Button>
            {!pendingCheck.isPunycode && pendingCheck.scheme === "https" && pendingCheck.registrableDomain && (
              <Button
                type="button"
                variant="secondary"
                compact
                onClick={() => {
                  setTrustedDomains(prev => prev.includes(pendingCheck.registrableDomain) ? prev : [...prev, pendingCheck.registrableDomain]);
                }}
              >
                {`信任 ${pendingCheck.registrableDomain}`}
              </Button>
            )}
            <Button type="button" variant="quiet" compact onClick={() => setPendingHref(null)}>取消</Button>
          </div>
        </div>
      )}

      {splitMode === null ? (
        originalContent
      ) : (
        <div className="conv-split-stage" data-split-mode={splitMode}>
          <div className="conv-split-primary" role="region" aria-label="邮件原文">
            <div className="conv-split-head">
              <span className="conv-split-title is-muted">原文</span>
            </div>
            <div className="conv-split-body">{originalContent}</div>
          </div>

          <ConversationReaderSplitPane
            mode={splitMode}
            targetLang={targetLang}
            pending={splitPending}
            error={splitError}
            summary={summary}
            hasHtmlTranslated={viewMode === "clean" && hasHtml}
            translatedSrcDoc={translatedSrcDoc}
            translatedPlain={displayTranslatedPlain}
            iframeHeight={transFrameHeight}
            onIframeLoad={el => measureIframeHeight(el, setTransFrameHeight)}
            onClose={closeSplitPane}
            onRetry={() => (splitMode === "ai" ? void openAiSummarySplit() : void selectLanguageAndTranslate(targetLang))}
          />
        </div>
      )}
    </section>
  );
}
