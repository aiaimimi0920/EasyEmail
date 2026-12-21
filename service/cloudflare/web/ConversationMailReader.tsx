import { Button, Checkbox, Notice, Select } from "@neuro/ui";
import { useEffect, useMemo, useState } from "react";
import { evaluateMailPrivacyGuard } from "../../base/src/domain/mail-ai-privacy-guard";
import type { MailTranslationState } from "../../base/src/domain/mail-dom-translation";
import { evaluateMailPhishingSecurity, inspectExternalLinkSafety } from "../../base/src/domain/mail-phishing-evaluator";
import type { MailReaderThemeMode } from "../../base/src/domain/mail-safe-css-engine";
import { buildSandboxedReaderDocument } from "../../base/src/domain/mail-safe-html-engine";
import { api, errorMessage } from "./api";
import { ConversationSmartText, extractExternalLinks } from "./ConversationSmartText";
import { createMailHtmlSource, readInertPlainText, translatedFidelityHtml, translatedPlainText } from "./mail-body-rendering";
import { MailSecurityBanner } from "./MailSecurityBanner";
import { MailTranslationBar } from "./MailTranslationBar";
import { useMailTransfer } from "./useMailTransfer";

interface SummaryData {
  summaryTitle: string;
  summary: string;
  deadlines: Array<{ label: string; timeText: string; urgent: boolean }>;
}

interface DraftData {
  draftReply: string;
  draftTag: string;
}

export function ConversationMailReader({
  subject,
  text,
  html,
  sender,
  replyAddress,
  attachmentFilenames,
  onInsertReplyDraft,
  onNotice,
}: {
  subject?: string;
  text: string;
  html: string;
  sender?: string;
  replyAddress?: string | null;
  attachmentFilenames?: readonly string[];
  onInsertReplyDraft?: (draft: string) => void;
  onNotice?: (msg: string) => void;
}) {
  const hasHtml = Boolean(html.trim());
  const [viewMode, setViewMode] = useState<"clean" | "plain">("clean");
  const [schemeMode, setSchemeMode] = useState<MailReaderThemeMode>("adaptive-dark");
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<"ai" | "translate" | "links" | null>(null);
  const [translation, setTranslation] = useState<MailTranslationState | null>(null);
  const [trustedDomains, setTrustedDomains] = useState<string[]>([]);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const [consentChecked, setConsentChecked] = useState(false);
  const [tone, setTone] = useState<"formal" | "friendly">("formal");
  const [aiPending, setAiPending] = useState(false);
  const [aiError, setAiError] = useState("");
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [draft, setDraft] = useState<DraftData | null>(null);

  const securityAssessment = useMemo(
    () => evaluateMailPhishingSecurity({
      senderHeader: sender,
      replyToAddresses: replyAddress ? [replyAddress] : [],
      htmlBody: html,
      attachmentFilenames,
    }),
    [sender, replyAddress, html, attachmentFilenames],
  );

  const localGuard = useMemo(
    () => evaluateMailPrivacyGuard(
      {
        enabled: true,
        includeSubject: true,
        requireExplicitConsent: false,
        provider: "openai",
        endpointUrl: "https://api.openai.com/v1",
      },
      {
        subject,
        textBody: text,
        htmlBody: html,
        phishingLevel: securityAssessment.level,
        consentConfirmed: true,
      },
    ),
    [subject, text, html, securityAssessment.level],
  );

  const authorize = useMailTransfer([subject, text, html, tone, securityAssessment.level, consentChecked]);

  useEffect(() => {
    setSummary(null);
    setDraft(null);
    setAiError("");
    setConsentChecked(false);
    setActiveDrawer(null);
    setPendingHref(null);
    setTranslation(null);
  }, [subject, text, html]);

  const plainText = useMemo(() => (text.trim() ? text : hasHtml ? readInertPlainText(html) : ""), [text, html, hasHtml]);
  const source = useMemo(() => createMailHtmlSource(html), [html]);
  const sanitized = useMemo(
    () => (viewMode === "clean" && hasHtml ? source.forFidelity(allowRemoteImages) : null),
    [viewMode, hasHtml, source, allowRemoteImages],
  );
  const links = useMemo(() => extractExternalLinks(text, html), [text, html]);
  const pendingCheck = pendingHref ? inspectExternalLinkSafety(pendingHref, trustedDomains) : null;
  const displayPlain = useMemo(
    () => translatedPlainText(plainText, translation) || "（无正文）",
    [plainText, translation],
  );

  const htmlSrcDoc = useMemo(() => {
    if (!sanitized) return null;
    return buildSandboxedReaderDocument({
      html: translatedFidelityHtml(sanitized.purified, translation),
      css: sanitized.css,
      schemeMode,
      allowRemoteImages,
    });
  }, [sanitized, translation, schemeMode, allowRemoteImages]);

  async function runAiTask(task: "summary" | "draft") {
    if (aiPending || !consentChecked || !localGuard.allowed) return;
    setAiPending(true);
    setAiError("");
    try {
      const decision = await authorize("analysis", "邮件正文和按设置包含的主题");
      if (!decision) return;
      const resp = await api<{
        result: ({ kind: "summary" } & SummaryData) | ({ kind: "draft" } & DraftData);
      }>("/ai/analyze", "POST", {
        task,
        subject,
        text,
        html,
        securityLevel: securityAssessment.level,
        tone,
        ...decision,
      });
      if (resp.result.kind === "summary") setSummary(resp.result);
      else setDraft(resp.result);
    } catch (failure) {
      setAiError(errorMessage(failure));
    } finally {
      setAiPending(false);
    }
  }

  function toggleDrawer(target: "ai" | "translate" | "links") {
    setActiveDrawer(prev => (prev === target ? null : target));
    if (target !== "links") setPendingHref(null);
  }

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
            aria-pressed={activeDrawer === "ai"}
            onClick={() => toggleDrawer("ai")}
          >
            {!localGuard.allowed ? "🔒 AI 摘要" : "✦ AI 摘要"}
          </Button>
          <Button
            type="button"
            variant="quiet"
            compact
            className="conv-aux-btn"
            aria-pressed={activeDrawer === "translate" || Boolean(translation)}
            onClick={() => toggleDrawer("translate")}
          >
            {translation ? "译文 ✓" : "翻译"}
          </Button>
          {links.length > 0 && (
            <Button
              type="button"
              variant="quiet"
              compact
              className="conv-aux-btn"
              aria-pressed={activeDrawer === "links"}
              onClick={() => toggleDrawer("links")}
            >
              {`外链 ${links.length}`}
            </Button>
          )}
          {viewMode === "clean" && sanitized?.hasRemoteImages && (
            <Button
              type="button"
              variant="quiet"
              compact
              className="conv-aux-btn"
              aria-pressed={allowRemoteImages}
              onClick={() => setAllowRemoteImages(v => !v)}
            >
              {allowRemoteImages ? "屏蔽远程图" : `加载图片 (${sanitized.remoteImageCount})`}
            </Button>
          )}
          {viewMode === "clean" && hasHtml && (
            <Button
              type="button"
              variant="quiet"
              compact
              className="conv-aux-btn"
              aria-pressed={schemeMode === "paper-light"}
              onClick={() => setSchemeMode(m => (m === "adaptive-dark" ? "paper-light" : "adaptive-dark"))}
            >
              {schemeMode === "paper-light" ? "深色底" : "纸张浅底"}
            </Button>
          )}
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

      {activeDrawer === "ai" && (
        <div className="conv-aux-drawer" role="region" aria-label="AI 摘要与草稿">
          {!localGuard.allowed ? (
            <div className="conv-drawer-inline">
              <span className="conv-drawer-warn">{localGuard.reason}</span>
              <Button type="button" variant="quiet" compact onClick={() => setActiveDrawer(null)}>收起</Button>
            </div>
          ) : (
            <div className="conv-drawer-stack">
              <div className="conv-drawer-inline">
                <Checkbox
                  checked={consentChecked}
                  disabled={aiPending}
                  onChange={e => setConsentChecked(e.target.checked)}
                  label={`允许将脱敏正文（约 ${localGuard.preview.charCount} 字）发送至已配置的 BYOK 模型`}
                />
                <Button type="button" variant="quiet" compact onClick={() => setActiveDrawer(null)}>收起</Button>
              </div>
              <div className="conv-drawer-controls">
                <Button type="button" variant="secondary" compact disabled={aiPending || !consentChecked} onClick={() => void runAiTask("summary")}>
                  {aiPending ? "生成中…" : "生成摘要"}
                </Button>
                <Select compact aria-label="回复语气" value={tone} disabled={aiPending} onChange={e => setTone(e.target.value as "formal" | "friendly")}>
                  <option value="formal">正式语气</option>
                  <option value="friendly">友好语气</option>
                </Select>
                <Button type="button" variant="secondary" compact disabled={aiPending || !consentChecked} onClick={() => void runAiTask("draft")}>
                  起草回复
                </Button>
              </div>
              {aiError && <Notice role="alert" tone="danger">{aiError}</Notice>}
              {summary && (
                <div className="conv-ai-result" role="region" aria-label="AI 邮件摘要结果">
                  <strong>{summary.summaryTitle}</strong>
                  <p>{summary.summary}</p>
                  {summary.deadlines.length > 0 && (
                    <ul>
                      {summary.deadlines.map((d, i) => (
                        <li key={`${d.label}:${i}`}>{d.urgent ? "[紧急] " : ""}{d.label}{d.timeText ? `（${d.timeText}）` : ""}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {draft && (
                <div className="conv-ai-result" role="region" aria-label="AI 回复草稿结果">
                  <div className="conv-drawer-inline">
                    <strong>{`建议草稿（${draft.draftTag}）`}</strong>
                    <div className="conv-drawer-controls">
                      {onInsertReplyDraft && (
                        <Button type="button" variant="secondary" compact onClick={() => onInsertReplyDraft(draft.draftReply)}>
                          填入回复框
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="quiet"
                        compact
                        onClick={() => { void navigator.clipboard.writeText(draft.draftReply).then(() => onNotice?.("已复制草稿")).catch(() => {}); }}
                      >
                        复制
                      </Button>
                    </div>
                  </div>
                  <pre className="conv-ai-draft-pre">{draft.draftReply}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeDrawer === "translate" && (
        <div className="conv-aux-drawer" role="region" aria-label="邮件翻译">
          <div className="conv-drawer-inline">
            <MailTranslationBar
              text={text}
              getPurifiedHtml={source.forTranslation}
              securityLevel={securityAssessment.level}
              onTranslatedChange={setTranslation}
            />
            <Button type="button" variant="quiet" compact onClick={() => setActiveDrawer(null)}>收起</Button>
          </div>
        </div>
      )}

      {activeDrawer === "links" && links.length > 0 && (
        <div className="conv-aux-drawer" role="region" aria-label="外部链接核验">
          <div className="conv-drawer-stack">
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
            <div className="conv-drawer-inline">
              <span className="conv-drawer-muted">{`外部链接（${links.length}）`}</span>
              <Button type="button" variant="quiet" compact onClick={() => { setActiveDrawer(null); setPendingHref(null); }}>收起</Button>
            </div>
            <ul className="conv-link-list">
              {links.map(rawUrl => {
                const check = inspectExternalLinkSafety(rawUrl, trustedDomains);
                if (!check.safeHref) return null;
                return (
                  <li key={rawUrl} className="conv-link-item">
                    <code>{check.hostname}{check.safeHref.slice(check.safeHref.indexOf(check.hostname) + check.hostname.length, check.safeHref.indexOf(check.hostname) + check.hostname.length + 44)}</code>
                    {check.requiresConfirmation ? (
                      <Button type="button" variant="secondary" compact onClick={() => setPendingHref(check.safeHref)}>核验打开</Button>
                    ) : (
                      <Button type="button" variant="secondary" compact onClick={() => window.open(check.safeHref!, "_blank", "noopener,noreferrer")}>
                        直接打开
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {viewMode === "plain" ? (
        <pre className="conv-plain-pre" data-testid="mail-body">{displayPlain}</pre>
      ) : htmlSrcDoc !== null ? (
        <iframe
          title="安全邮件正文"
          data-testid="mail-body"
          className={`mail-html conv-mail-iframe${schemeMode === "paper-light" ? " is-paper" : ""}`}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={htmlSrcDoc}
        />
      ) : (
        <ConversationSmartText
          text={displayPlain}
          onInspectUrl={url => { setActiveDrawer("links"); setPendingHref(url); }}
        />
      )}
    </section>
  );
}
