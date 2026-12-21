import { extractOtpFromContent } from "../../base/src/domain/otp";

function stripHtml(value: string): string {
  return value
    .replace(/<(?:style|script|head)\b[^>]*>[\s\S]*?<\/(?:style|script|head)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'");
}

const PLACEHOLDER_NOISE_RE = /\[(?:image|cid|图片|图标|logo)\s*:[^\]]*\]/gi;

function cleanSnippet(textBody: string, htmlBody: string): string {
  const source = textBody.trim() ? textBody : htmlBody ? stripHtml(htmlBody) : "";
  const compact = source.replace(PLACEHOLDER_NOISE_RE, " ").replace(/\s+/g, " ").trim();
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
