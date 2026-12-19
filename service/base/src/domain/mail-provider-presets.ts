import {
  MAIL_PROVIDER_PRESETS,
  type MailProviderAuthKind,
  type MailProviderCategory,
  type MailProviderPreset,
  type MailTransportSecurityMode,
} from "./mail-provider-preset-data.js";

export type {
  MailProviderAuthKind,
  MailProviderCategory,
  MailProviderPreset,
  MailTransportSecurityMode,
};

export interface MailMxRecordInput {
  exchange: string;
  priority: number;
}

export type MailProbeStage = "dns" | "tls" | "imap" | "smtp";

export interface MailProbeStageReport {
  stage: MailProbeStage;
  label: string;
  ok: boolean;
  durationMs: number;
  detail: string;
  suggestion?: string;
}

export interface MailFourStageProbeReport {
  ok: boolean;
  summary: string;
  providerId?: string;
  discoveredFolders?: number;
  steps: MailProbeStageReport[];
}

export function listMailProviderPresets(includeLocalOnly = true): MailProviderPreset[] {
  return MAIL_PROVIDER_PRESETS
    .filter((preset) => includeLocalOnly || preset.id !== "muse_agent")
    .map((preset) => ({ ...preset }));
}

export function getMailProviderPresetById(id: string): MailProviderPreset | undefined {
  const normalized = id.trim().toLowerCase();
  const found = MAIL_PROVIDER_PRESETS.find((preset) => preset.id === normalized);
  return found ? { ...found } : undefined;
}

function hasHostSuffix(host: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function customizePresetByDomain(preset: MailProviderPreset, domain: string): MailProviderPreset {
  if (preset.id === "netease") {
    if (domain === "126.com" || domain === "vip.126.com" || domain === "188.com" || domain === "vip.163.com") {
      return { ...preset, defaultImapHost: `imap.${domain}`, defaultSmtpHost: `smtp.${domain}` };
    }
    if (domain === "yeah.net") {
      return { ...preset, defaultImapHost: "imap.yeah.net", defaultSmtpHost: "smtp.yeah.net" };
    }
  }
  if (preset.id === "sina" && domain === "sina.cn") {
    return { ...preset, defaultImapHost: "imap.sina.cn", defaultSmtpHost: "smtp.sina.cn" };
  }
  if (preset.id === "gmx" && (domain === "gmx.net" || domain === "gmx.de")) {
    return { ...preset, defaultImapHost: "imap.gmx.net", defaultSmtpHost: "mail.gmx.net" };
  }
  if (preset.id === "zoho_mail") {
    if (domain === "zohomail.cn") return { ...preset, defaultImapHost: "imap.zoho.com.cn", defaultSmtpHost: "smtp.zoho.com.cn" };
    if (domain === "zohomail.eu") return { ...preset, defaultImapHost: "imap.zoho.eu", defaultSmtpHost: "smtp.zoho.eu" };
  }
  if (preset.id === "feishu" && domain === "larksuite.com") {
    return { ...preset, defaultImapHost: "imap.larksuite.com", defaultSmtpHost: "smtp.larksuite.com" };
  }
  if (preset.id === "zoho_exmail") {
    if (domain === "zoho.com") return { ...preset, defaultImapHost: "imappro.zoho.com", defaultSmtpHost: "smtppro.zoho.com" };
    if (domain === "zoho.eu") return { ...preset, defaultImapHost: "imappro.zoho.eu", defaultSmtpHost: "smtppro.zoho.eu" };
  }
  return { ...preset };
}

export function matchProviderPresetByMxHost(rawExchange: string): MailProviderPreset | undefined {
  const mx = rawExchange.trim().toLowerCase().replace(/\.+$/, "");
  if (!mx) return undefined;
  const withVia = (id: string, overrides?: Partial<MailProviderPreset>): MailProviderPreset | undefined => {
    const base = getMailProviderPresetById(id);
    return base ? { ...base, ...overrides, detectedVia: mx } : undefined;
  };
  if (hasHostSuffix(mx, ["exmail.qq.com", "mxbiz1.qq.com", "mxbiz2.qq.com"])) return withVia("tencent_exmail");
  if (hasHostSuffix(mx, ["qiye.aliyun.com", "mxhichina.com"])) return withVia("aliyun_exmail");
  if (hasHostSuffix(mx, ["mxmail.netease.com", "qiye.163.com"])) {
    const north = !mx.includes("hzmx");
    return withVia("netease_exmail", north
      ? { defaultImapHost: "imap.qiye.163.com", defaultSmtpHost: "smtp.qiye.163.com" }
      : undefined);
  }
  if (hasHostSuffix(mx, ["feishu.cn"])) return withVia("feishu");
  if (hasHostSuffix(mx, ["larksuite.com"])) {
    return withVia("feishu", { defaultImapHost: "imap.larksuite.com", defaultSmtpHost: "smtp.larksuite.com" });
  }
  if (hasHostSuffix(mx, ["263xmail.com", "263.net"])) return withVia("mail263");
  if (hasHostSuffix(mx, ["zoho.com.cn"])) return withVia("zoho_exmail");
  if (hasHostSuffix(mx, ["zoho.eu"])) {
    return withVia("zoho_exmail", { defaultImapHost: "imappro.zoho.eu", defaultSmtpHost: "smtppro.zoho.eu" });
  }
  if (hasHostSuffix(mx, ["zoho.com"])) {
    return withVia("zoho_exmail", { defaultImapHost: "imappro.zoho.com", defaultSmtpHost: "smtppro.zoho.com" });
  }
  if (hasHostSuffix(mx, ["messagingengine.com", "fastmail.com"])) return withVia("fastmail");
  if (hasHostSuffix(mx, ["mail.protection.outlook.com"])) return withVia("outlook");
  if (hasHostSuffix(mx, ["google.com", "googlemail.com"])) return withVia("gmail");
  if (hasHostSuffix(mx, ["mail.ru"])) return withVia("mailru");
  if (hasHostSuffix(mx, ["infomaniak.ch", "infomaniak.com"])) return withVia("infomaniak");
  if (hasHostSuffix(mx, ["mailbox.org"])) return withVia("mailbox_org");
  if (hasHostSuffix(mx, ["posteo.de"])) return withVia("posteo");
  if (hasHostSuffix(mx, ["mailfence.com"])) return withVia("mailfence");
  if (hasHostSuffix(mx, ["runbox.com"])) return withVia("runbox");
  if (hasHostSuffix(mx, ["agentmail.to", "agentmail.cc"])) return withVia("agentmail");
  if (hasHostSuffix(mx, ["mailslurp.com", "mailslurp.mx", "mailslurp.biz"])) return withVia("mailslurp");
  if (hasHostSuffix(mx, ["hostinger.com"])) return withVia("hostinger_agent");
  if (hasHostSuffix(mx, ["migadu.com"])) return withVia("migadu");
  if (hasHostSuffix(mx, ["purelymail.com"])) return withVia("purelymail");
  if (hasHostSuffix(mx, ["awsapps.com", "amazonaws.com"])) {
    const region = mx.includes("us-west-2") ? "us-west-2" : mx.includes("eu-west-1") ? "eu-west-1" : "us-east-1";
    return withVia("aws_workmail", {
      defaultImapHost: `imap.mail.${region}.awsapps.com`,
      defaultSmtpHost: `smtp.mail.${region}.awsapps.com`,
    });
  }
  return undefined;
}

export function detectMailProviderPreset(
  emailOrDomain: string,
  mxRecords: readonly MailMxRecordInput[] = [],
): MailProviderPreset | undefined {
  const cleaned = emailOrDomain.trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf("@");
  const domain = (atIndex >= 0 ? cleaned.slice(atIndex + 1) : cleaned).replace(/\.+$/, "");
  if (domain) {
    for (const preset of MAIL_PROVIDER_PRESETS) {
      if (preset.id === "muse_agent") continue;
      if (preset.domains.includes(domain)) {
        return { ...customizePresetByDomain(preset, domain), detectedVia: `domain:${domain}` };
      }
    }
  }
  const sortedMx = [...mxRecords]
    .filter((entry) => entry && typeof entry.exchange === "string" && entry.exchange.trim() !== "")
    .sort((left, right) => left.priority - right.priority);
  for (const record of sortedMx) {
    const matched = matchProviderPresetByMxHost(record.exchange);
    if (matched) return matched;
  }
  return undefined;
}

export function shouldSendRfc2971ImapId(imapHost: string, advertisedCapabilities: readonly string[] = []): boolean {
  const host = imapHost.trim().toLowerCase();
  if (advertisedCapabilities.some((cap) => cap.trim().toUpperCase() === "ID")) return true;
  return hasHostSuffix(host, ["163.com", "126.com", "yeah.net", "188.com", "netease.com"]);
}

export function buildRfc2971ImapIdCommandArgs(clientName = "EasyEmail", version = "1.0.0"): string {
  const safe = (value: string) => value.replace(/["\\\r\n\x00]/g, "").slice(0, 64) || "EasyEmail";
  return `("name" "${safe(clientName)}" "version" "${safe(version)}" "vendor" "${safe(clientName)} Client" "support-email" "support@easyemail.local")`;
}

export function normalizeProviderAppSecret(providerIdOrEmail: string, rawSecret: string): string {
  const preset = getMailProviderPresetById(providerIdOrEmail) ?? detectMailProviderPreset(providerIdOrEmail);
  if (!preset || !preset.stripSecretWhitespace) return rawSecret;
  const compact = rawSecret.replace(/\s+/g, "");
  return /^[A-Za-z0-9]{16}$/.test(compact) ? compact : rawSecret;
}

export function buildMailProbeAdvice(stage: MailProbeStage, providerId?: string): string {
  const id = providerId?.trim().toLowerCase() ?? "";
  if (stage === "dns") {
    return "无法连接服务器主机或端口：请核对主机名拼写、防火墙策略及端口（IMAP SSL 为 993 / STARTTLS 为 143；SMTP SSL 为 465 / STARTTLS 为 587）。";
  }
  if (stage === "tls") {
    return "TLS 安全握手未通过：请确认端口与加密方式匹配（993/465 对应直接 TLS，143/587 对应 STARTTLS），且服务器证书有效。";
  }
  if (stage === "smtp") {
    return "收件通道可用但发件 SMTP 认证失败：请检查发件主机端口（465 TLS 或 587 STARTTLS）及网页端是否已启用 SMTP 发信权限。";
  }
  if (id === "qq" || id === "netease" || id === "netease_exmail" || id === "sina" || id === "sohu" || id === "mail139" || id === "mail189") {
    return "IMAP 认证被拒绝：请确认已在邮箱网页端开启 IMAP/SMTP 服务，并填写客户端授权码/专用密码而非网页登录密码。";
  }
  if (id === "icloud") {
    return "IMAP 认证被拒绝：Apple iCloud 必须使用 account.apple.com 生成的 xxxx-xxxx-xxxx-xxxx 应用专用密码。";
  }
  if (id === "gmail") {
    return "IMAP 认证被拒绝：请使用 Google OAuth 授权，或填写两步验证下生成的 16 位应用专用密码。";
  }
  if (id === "agentmail") {
    return "IMAP 认证被拒绝：请使用完整 @agentmail.to / @agentmail.cc 地址作为用户名，密码栏填写 AgentMail Console 生成的 API Key。";
  }
  if (id === "mailslurp") {
    return "IMAP 认证被拒绝：请确认已创建 SMTP_INBOX 类型邮箱，并在登录账号与密码栏分别填入 MailSlurp 分配的 imapUsername 与 imapPassword。";
  }
  if (id === "fastmail" || id === "zoho_mail" || id === "gmx" || id === "aol" || id === "mailru"
    || id === "mailcom" || id === "webde" || id === "infomaniak" || id === "mailbox_org"
    || id === "posteo" || id === "mailfence" || id === "runbox" || id === "aws_workmail"
    || id === "hostinger_agent" || id === "migadu" || id === "purelymail") {
    return "IMAP 认证被拒绝：请确认已在服务商安全设置中启用 IMAP 访问并填写应用专用密码。";
  }
  return "IMAP 认证未通过：请核对完整邮箱用户名与应用专用密码/授权码，并确认服务端已开启 IMAP 访问。";
}
