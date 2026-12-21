import { Button, Notice } from "@neuro/ui";
import { useEffect, useRef, useState } from "react";

export function OtpBanner({ code }: { code?: string | null }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    setCopied(false);
    setError("");
  }, [code]);

  if (!code) return null;

  async function copyCode() {
    if (!code) return;
    setError("");
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("复制失败，请手动选中验证码");
    }
  }

  return <>
    <div className="reader-otp-banner" role="region" aria-label="提取到的验证码">
      <div className="reader-otp-left">
        <span className="reader-otp-label">验证码</span>
        <code className="reader-otp-code" data-testid="reader-otp-code">{code}</code>
      </div>
      <Button type="button" variant="secondary" compact onClick={() => void copyCode()}>
        {copied ? "✓ 已复制" : "复制验证码"}
      </Button>
    </div>
    {error && <Notice role="alert" tone="danger">{error}</Notice>}
  </>;
}
