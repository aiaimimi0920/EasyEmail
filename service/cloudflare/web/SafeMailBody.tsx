import { Button, Disclosure, Notice } from '@neuro/ui';
import { useMemo, useState } from "react";
import { buildSandboxedReaderDocument } from "../../base/src/domain/mail-safe-html-engine";
import type { MailTranslationState } from "../../base/src/domain/mail-dom-translation";
import { evaluateMailPhishingSecurity } from "../../base/src/domain/mail-phishing-evaluator";
import type { MailReaderThemeMode } from "../../base/src/domain/mail-safe-css-engine";
import { MailSecurityBanner } from "./MailSecurityBanner";
import { ExternalLinkGuard } from "./ExternalLinkGuard";
import { MailTranslationBar } from "./MailTranslationBar";
import { MailAiAssistantPanel } from "./MailAiAssistantPanel";
import { createMailHtmlSource, inertReaderDocument, readInertPlainText, translatedFidelityHtml, translatedPlainText } from "./mail-body-rendering";

export function SafeMailBody({
  subject,
  text,
  html,
  sender,
  replyAddress,
  authenticationResults,
  attachmentFilenames,
}: {
  subject?: string;
  text: string;
  html: string;
  sender?: string;
  replyAddress?: string | null;
  authenticationResults?: string;
  attachmentFilenames?: readonly string[];
}) {
  const [viewMode, setViewMode] = useState<"text" | "inert" | "fidelity">("text");
  const [schemeMode, setSchemeMode] = useState<MailReaderThemeMode>("adaptive-dark");
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [translation, setTranslation] = useState<MailTranslationState | null>(null);
  const plainText = useMemo(() => text.trim() ? text : html ? readInertPlainText(html) : "", [text, html]);
  const source = useMemo(() => createMailHtmlSource(html), [html]);
  const sanitized = useMemo(() => viewMode === "fidelity" ? source.forFidelity(allowRemoteImages) : null,
    [viewMode, source, allowRemoteImages]);

  const securityAssessment = useMemo(
    () =>
      evaluateMailPhishingSecurity({
        senderHeader: sender,
        replyToAddresses: replyAddress ? [replyAddress] : [],
        authenticationResultsHeader: authenticationResults,
        htmlBody: html,
        attachmentFilenames,
      }),
    [sender, replyAddress, authenticationResults, html, attachmentFilenames],
  );

  const body = useMemo(() => {
    if (viewMode === "inert" && html) return { srcDoc: inertReaderDocument(html, translation) };
    if (!sanitized) return { text: translatedPlainText(plainText, translation) || "（无正文）" };
    return { srcDoc: buildSandboxedReaderDocument({
      html: translatedFidelityHtml(sanitized.purified, translation),
      css: sanitized.css,
      schemeMode,
      allowRemoteImages,
    }) };
  }, [viewMode, html, plainText, sanitized, translation, schemeMode, allowRemoteImages]);

  return <section aria-label="邮件正文">
    <MailSecurityBanner verdict={securityAssessment} />
    <div className="letter-tools">
    <MailAiAssistantPanel subject={subject} text={text} html={html} securityLevel={securityAssessment.level} />
    {html && <div className="row reader-mode-bar">
      <Button type="button" aria-pressed={viewMode === "text"} onClick={() => setViewMode("text")} variant="quiet" compact wrap>纯文本</Button>
      <Button type="button" aria-pressed={viewMode === "inert"} onClick={() => setViewMode("inert")} variant="quiet" compact wrap>安全 HTML</Button>
      <Button type="button" aria-pressed={viewMode === "fidelity"} onClick={() => setViewMode("fidelity")} variant="quiet" compact wrap>保真排版</Button>
      {viewMode === "fidelity" && <>
        <Button type="button" aria-pressed={schemeMode === "adaptive-dark"} onClick={() => setSchemeMode("adaptive-dark")} variant="quiet" compact wrap>自适应深色</Button>
        <Button type="button" aria-pressed={schemeMode === "paper-light"} onClick={() => setSchemeMode("paper-light")} variant="quiet" compact wrap>柔和纸张浅底</Button>
      </>}
    </div>}
    </div>
    {viewMode === "fidelity" && sanitized && (sanitized.hasRemoteImages || sanitized.trackingPixelCount > 0) && (
      <div className="row" role="region" aria-label="远程图片与追踪防护">
        <Notice role="status" tone="info">
          {allowRemoteImages
            ? `已单封放行 ${sanitized.remoteImageCount} 项远程图片资源（仍已自动剥离 ${sanitized.trackingPixelCount} 个追踪像素）`
            : `隐私保护：已默认拦截 ${sanitized.remoteImageCount} 项远程图片资源${sanitized.trackingPixelCount > 0 ? `及 ${sanitized.trackingPixelCount} 个疑似追踪像素` : ""}`}
        </Notice>
        {sanitized.hasRemoteImages && (
          <Button type="button" variant="quiet" onClick={() => setAllowRemoteImages((v) => !v)} wrap>
            {allowRemoteImages ? "重新屏蔽远程图片" : "加载此邮件远程图片"}
          </Button>
        )}
      </div>
    )}
    {body.srcDoc !== undefined
      ? <iframe title="安全邮件正文" className="mail-html" sandbox="" referrerPolicy="no-referrer" srcDoc={body.srcDoc} />
      : <pre data-testid="mail-body">{body.text}</pre>}
    <Disclosure title={translation ? '翻译邮件 · 正在显示译文' : '翻译邮件'}>
      <MailTranslationBar text={text} getPurifiedHtml={source.forTranslation} securityLevel={securityAssessment.level} onTranslatedChange={setTranslation} />
    </Disclosure>
    <ExternalLinkGuard text={text} html={html} />
  </section>;
}
