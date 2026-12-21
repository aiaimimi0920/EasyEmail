import { extractOtpFromContent } from "../../base/src/domain/otp";

const HTML_MARKUP_HINT_RE = /<(?:!doctype|html|head|body|table|tr|td|th|div|p|span|style|font|center|br|a|img)\b/i;

function stripHtml(value: string): string {
  return value
    .replace(/<(?:style|script|head)\b[^>]*>[\s\S]*?(?:<\/(?:style|script|head)>|$)/gi, " ")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/<\/?[a-z][a-z0-9:-]*(?:\s+[^>]*)?$/gi, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'");
}

const PLACEHOLDER_NOISE_RE = /\[(?:image|cid|图片|图标|logo)\s*:[^\]]*\]/gi;

function cleanSnippet(textBody: string, htmlBody: string): string {
  const fromText = textBody.trim()
    ? (HTML_MARKUP_HINT_RE.test(textBody) ? stripHtml(textBody) : textBody)
    : "";
  const compactText = fromText.replace(PLACEHOLDER_NOISE_RE, " ").replace(/\s+/g, " ").trim();
  const compact = compactText || (htmlBody ? stripHtml(htmlBody).replace(PLACEHOLDER_NOISE_RE, " ").replace(/\s+/g, " ").trim() : "");
  return compact.length > 140 ? `${compact.slice(0, 140)}…` : compact;
}

export function messagePreview(input: {
  sender: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): { snippet: string; otpCode: string | null } {
  const otp = extractOtpFromContent(input);
  return {
    snippet: cleanSnippet(input.textBody, input.htmlBody),
    otpCode: otp?.code ?? null,
  };
}
