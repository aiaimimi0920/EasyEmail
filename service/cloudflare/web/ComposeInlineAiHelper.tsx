import { Button, Checkbox, Disclosure, Notice } from '@neuro/ui';
import { useLayoutEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import { useMailTransfer } from "./useMailTransfer";
import type { ComposeDraft } from "./cloud-drafts";

export function ComposeInlineAiHelper({
  draft,
  disabled,
  onApplyPolished,
}: {
  draft: ComposeDraft;
  disabled?: boolean;
  onApplyPolished: (nextText: string) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  // The immutable draft is the owner, not the payload. Two drafts may have the same body.
  const { text } = draft;
  const active = useRef<AbortController | null>(null);
  const authorize = useMailTransfer([draft, disabled, consent]);
  useLayoutEffect(() => {
    setConsent(false);
    setPending(false);
    setPreview("");
    setError("");
    return () => { active.current?.abort(); active.current = null; };
  }, [draft, disabled]);

  async function polishDraft() {
    if (disabled || active.current || !consent) return;
    if (!text.trim()) {
      setError("请先输入草稿正文后再使用 AI 润色");
      return;
    }
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setPreview("");
    setError("");
    try {
      const decision = await authorize("analysis", "当前草稿正文");
      if (!decision || request.signal.aborted) return;
      const resp = await api<{ result: { kind: "polish"; polishedText: string } }>(
        "/ai/analyze",
        "POST",
        {
          task: "polish",
          text,
          ...decision,
        },
        undefined, request.signal,
      );
      if (request.signal.aborted) return;
      const suggestion = resp.result.polishedText;
      if (suggestion.length > 6000) { setError("建议超过正文长度限制，原稿未更改。"); return; }
      setPreview(suggestion);
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (active.current === request) { active.current = null; setPending(false); }
    }
  }

  const masked = /\[REDACTED_[A-Z_]+\]/.test(preview);
  return (
    <Disclosure title="AI 润色">
      <p>仅生成建议，应用前可预览，不会自动发送邮件。</p>
      <Checkbox
        checked={consent}
        disabled={disabled || pending}
        onChange={(e) => setConsent(e.target.checked)}
        label="确认将当前草稿脱敏后发送至已配置的 BYOK 模型润色"
      />
      <div className="row">
        <Button
          type="button"
          variant="quiet"
          disabled={disabled || pending || !consent || !text.trim()}
          onClick={() => void polishDraft()}
          wrap
        >
          {pending ? "润色中…" : "生成润色建议"}
        </Button>
        {preview && !masked && (
          <Button
            type="button"
            variant="primary"
            disabled={disabled || pending}
            onClick={() => {
              onApplyPolished(preview);
              setPreview("");
            }}
            wrap
          >
            应用润色文本到草稿
          </Button>
        )}
      </div>
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {masked && <Notice role="status" tone="info">建议含脱敏标记，仅供参考。请在原稿中手动修改，以免丢失地址或号码。</Notice>}
      {preview && <pre aria-label="AI 润色预览">{preview}</pre>}
    </Disclosure>
  );
}
