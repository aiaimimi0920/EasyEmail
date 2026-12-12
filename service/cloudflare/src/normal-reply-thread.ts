import type { Header } from "postal-mime";
import { rfcMessageId } from "./mail-address";
import { parseThreadHeaders } from "./message-thread-input";

// Personal replies only. Do not broaden the evidence accepted by automated mail processing.
// RFC 5322 §3.6.4 permits CFWS around a msg-id, never inside the angle brackets.
function threadField(headers: Header[], name: string): string {
  const fields = headers.filter(header => header.key.toLowerCase() === name);
  if (fields.length !== 1 || fields[0].value.length > 8192) return "";
  const text = fields[0].value.replace(/\r?\n[ \t]+/g, " ");
  if (/[^\t\x20-\x7e]/.test(text)) return "";
  let depth = 0, result = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (depth && char === "\\") { i++; continue; }
    if (char === "(") {
      if (++depth > 16) return "";
      if (depth === 1) result += " "; // Never concatenate fragments across a comment.
    } else if (depth) {
      if (char === ")") depth--;
    } else {
      result += char;
    }
  }
  if (depth || /<\.|\.\.|\.@|@\.|\.>/.test(result)) return "";
  return result.trim();
}

export function normalReplyThread(headers: Header[]) {
  const own = rfcMessageId(threadField(headers, "message-id"));
  if (!own) return { inReplyTo: null, references: [] };
  const thread = parseThreadHeaders({ version: 1,
    references: threadField(headers, "references"), inReplyTo: threadField(headers, "in-reply-to") });
  const chain = thread?.references ?? [], parents = thread?.inReplyTo ?? [];
  const ancestors = new Set(chain.length ? chain : parents.length === 1 ? parents : []);
  // Preserve the original ID on the wire, but compare domains like parseThreadHeaders.
  ancestors.delete(own.replace(/@[^>]+>$/, domain => domain.toLowerCase()));
  return { inReplyTo: own, references: [...ancestors, own] };
}
