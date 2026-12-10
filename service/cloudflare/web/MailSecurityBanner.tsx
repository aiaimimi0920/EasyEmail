import { Notice } from '@neuro/ui';
import type { MailSecurityEvaluationResult } from "../../base/src/domain/mail-phishing-evaluator";

export function MailSecurityBanner({ verdict }: { verdict: MailSecurityEvaluationResult }) {
  if (verdict.level === "safe") return null;

  const authBadges = [
    verdict.spf !== "none" ? `SPF=${verdict.spf}` : "",
    verdict.dkim !== "none" ? `DKIM=${verdict.dkim}` : "",
    verdict.dmarc !== "none" ? `DMARC=${verdict.dmarc}` : "",
  ].filter(Boolean).join(" · ");

  return <Notice role={verdict.level === "danger" ? "alert" : "status"} tone={verdict.level === "danger" ? "danger" : "info"}>
    <strong>{verdict.title}</strong>
    {authBadges ? ` (${authBadges})` : ""}：{verdict.reasons.join("；")}
  </Notice>;
}
