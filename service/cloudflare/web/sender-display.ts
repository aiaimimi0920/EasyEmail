export interface ParsedSender {
  name: string;
  email: string;
}

export function parseSender(raw: string): ParsedSender {
  const trimmed = raw.trim();
  const angle = /^(.*?)<([^<>]+)>$/.exec(trimmed);
  if (angle) {
    const email = angle[2].trim();
    const label = angle[1].trim().replace(/^["']+|["']+$/g, "").trim();
    return { name: label || email, email: label ? email : "" };
  }
  return { name: trimmed || "未知发件人", email: "" };
}
