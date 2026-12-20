import { Button, Notice, Select } from '@neuro/ui';
import { useEffect, useRef, useState } from "react";
import {
  extractTranslatableTextSegments,
  groupSegmentsIntoBatches,
  type MailTranslationDisplayMode,
  type MailTranslationState,
} from "../../base/src/domain/mail-dom-translation";
import { api, errorMessage } from "./api";
import { useMailTransfer } from "./useMailTransfer";

export function MailTranslationBar({
  text,
  getPurifiedHtml,
  securityLevel,
  onTranslatedChange,
}: {
  text: string;
  getPurifiedHtml: () => string;
  securityLevel?: "safe" | "warning" | "danger";
  onTranslatedChange: (next: MailTranslationState | null) => void;
}) {
  const [targetLang, setTargetLang] = useState("zh-CN");
  const [mode, setMode] = useState<MailTranslationDisplayMode>("original");
  const [segmentsMap, setSegmentsMap] = useState<Record<string, string> | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const authorize = useMailTransfer([text, getPurifiedHtml, securityLevel, targetLang]);

  useEffect(() => {
    setMode("original");
    setSegmentsMap(null);
    setError("");
    setPending(false);
    onTranslatedChange(null);
    return () => { active.current?.abort(); active.current = null; };
  }, [text, getPurifiedHtml, securityLevel, onTranslatedChange]);

  function display(nextMode: MailTranslationDisplayMode, segments: Record<string, string> | null) {
    setMode(nextMode);
    onTranslatedChange(segments && nextMode !== "original" ? { mode: nextMode, targetLang, segments } : null);
  }

  async function runTranslate(desiredMode: MailTranslationDisplayMode) {
    if (active.current) return;
    if (desiredMode === "original" || segmentsMap) {
      display(desiredMode, segmentsMap);
      return;
    }
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setError("");
    try {
      const rawSegments = extractTranslatableTextSegments({
        textBody: text,
        htmlBody: getPurifiedHtml() || undefined,
      });
      if (rawSegments.length === 0) {
        setError("当前邮件无可见文本段落可供翻译");
        return;
      }
      const batches = groupSegmentsIntoBatches(rawSegments);
      const decision = await authorize("translation", "本封邮件的可见正文片段分批");
      if (!decision || request.signal.aborted || active.current !== request) return;
      const nextMap: Record<string, string> = Object.create(null);
      for (const batch of batches) {
        const resp = await api<{ sourceLanguage: string; translations: string[] }>(
          "/ai/translate",
          "POST",
          {
            sourceLang: "auto",
            ...decision,
            targetLang,
            segments: batch,
            securityLevel,
          },
          undefined, request.signal,
        );
        if (request.signal.aborted) return;
        batch.forEach((src, idx) => {
          const translated = resp.translations[idx]?.trim();
          if (translated) nextMap[src] = translated;
        });
      }
      setSegmentsMap(nextMap);
      display(desiredMode, nextMap);
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (active.current === request) { active.current = null; setPending(false); }
    }
  }

  return (
    <div className="row mail-translation-bar" role="region" aria-label="保真段落翻译">
      <Select
        aria-label="翻译目标语言"
        value={targetLang}
        disabled={pending}
        onChange={(e) => {
          setTargetLang(e.target.value);
          setSegmentsMap(null);
          setMode("original");
          onTranslatedChange(null);
        }}
      >
        <option value="zh-CN">译为简体中文</option>
        <option value="en">译为 English</option>
        <option value="ja">译为日本語</option>
        <option value="ko">译为한국어</option>
      </Select>
      <Button
        type="button"
        variant="quiet"
        disabled={pending}
        aria-pressed={mode === "original"}
        onClick={() => void runTranslate("original")}
        wrap
      >
        原文
      </Button>
      <Button
        type="button"
        variant="quiet"
        disabled={pending}
        aria-pressed={mode === "translated"}
        onClick={() => void runTranslate("translated")}
        wrap
      >
        {pending ? "翻译中…" : "译文"}
      </Button>
      <Button
        type="button"
        variant="quiet"
        disabled={pending}
        aria-pressed={mode === "bilingual"}
        onClick={() => void runTranslate("bilingual")}
        wrap
      >
        双语对照
      </Button>
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
    </div>
  );
}
