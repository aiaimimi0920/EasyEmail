import { HttpError, MAX_REQUEST_BYTES } from "../src/http";
import { MAX_SEND_RECIPIENTS, parseRecipients } from "../src/outgoing-recipients";

// Check the exact JSON going on the wire, including escaping, identity, draft
// revisions, attachment references and scheduling. Never decide retry safety here.
export function composeIssue(body: Record<string, unknown>, draft: boolean): string {
  const excess = new TextEncoder().encode(JSON.stringify(body)).byteLength - MAX_REQUEST_BYTES;
  if (excess > 0) return `${draft ? "草稿" : "邮件"}超过 8 KiB 上限 ${excess} 字节。请缩短正文或精简收件地址，当前内容仍可编辑。`;
  try {
    parseRecipients(body, draft);
  } catch (failure) {
    if (!(failure instanceof HttpError)) throw failure;
    return `请检查收件、抄送和密送地址。多个地址用英文逗号分隔，合计不超过 ${MAX_SEND_RECIPIENTS} 个。`;
  }
  const { subject, text } = body;
  if (typeof subject !== "string" || subject.length > 200 || /[\x00-\x1f\x7f]/.test(subject) || (!draft && !subject.trim())) {
    return "请检查主题，发送时不能只有空格，最多 200 个字符。";
  }
  if (typeof text !== "string" || text.length > 6000 || text.includes("\0") || (!draft && !text.trim())) {
    return "请检查正文，发送时不能只有空格，最多 6000 个字符。";
  }
  if ([subject, text].some(value => new TextDecoder().decode(new TextEncoder().encode(value)) !== value)) {
    return "主题或正文中有不完整的字符，请检查后再提交。";
  }
  return "";
}
