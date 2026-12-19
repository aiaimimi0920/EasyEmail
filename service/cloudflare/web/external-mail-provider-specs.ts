import {
  normalizeProviderAppSecret,
  type MailProviderPreset,
} from "../../base/src/domain/mail-provider-presets";
import type { ImapEndpoint } from "./normal-accounts";

export interface ExternalProviderPanelSpec {
  emailPlaceholder: string;
  secretLabel: string;
  secretPlaceholder: string;
  secretMaxLength: number;
  consoleUrl?: string;
  consoleLabel?: string;
  protocolTag?: string;
  showUsernameField: boolean;
  validateSecret(secret: string): string | null;
  normalizeSecret(rawSecret: string): string;
}

interface ProviderAdaptation {
  emailPlaceholder: string;
  secretLabel: string;
  secretPlaceholder: string;
  secretMaxLength?: number;
  consoleUrl?: string;
  consoleLabel?: string;
  protocolTag?: string;
  showUsernameField?: boolean;
  validateSecret?: (secret: string) => string | null;
}

const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

const ADAPTATIONS: Record<string, ProviderAdaptation> = {
  gmail: {
    emailPlaceholder: "you@gmail.com",
    secretLabel: "Google 应用专用密码",
    secretPlaceholder: "16 位应用专用密码（xxxx xxxx xxxx xxxx）",
    secretMaxLength: 32,
    consoleUrl: "https://myaccount.google.com/apppasswords",
    consoleLabel: "生成应用专用密码 ↗",
    validateSecret: secret => (/^[A-Za-z0-9]{16}$/.test(secret) ? null : "Google 应用专用密码须为 16 位字母或数字"),
  },
  qq: {
    emailPlaceholder: "123456@qq.com",
    secretLabel: "16 位授权码",
    secretPlaceholder: "16 位客户端授权码（非 QQ 密码）",
    secretMaxLength: 64,
    consoleUrl: "https://mail.qq.com",
    consoleLabel: "前往 QQ 邮箱开启 IMAP ↗",
    validateSecret: secret => (secret.length >= 8 ? null : "请填写 QQ 邮箱生成的客户端授权码"),
  },
  netease: {
    emailPlaceholder: "you@163.com",
    secretLabel: "客户端授权码",
    secretPlaceholder: "网易客户端授权密码（非登录密码）",
    secretMaxLength: 128,
    consoleUrl: "https://mail.163.com",
    consoleLabel: "前往网易邮箱获取授权码 ↗",
    protocolTag: "RFC 2971 ID",
  },
  outlook: {
    emailPlaceholder: "you@outlook.com",
    secretLabel: "应用密码",
    secretPlaceholder: "微软账户应用专用密码",
    consoleUrl: "https://account.microsoft.com/security",
    consoleLabel: "微软安全中心 ↗",
  },
  icloud: {
    emailPlaceholder: "you@icloud.com",
    secretLabel: "App 专用密码",
    secretPlaceholder: "xxxx-xxxx-xxxx-xxxx",
    secretMaxLength: 64,
    consoleUrl: "https://account.apple.com",
    consoleLabel: "生成 Apple App 专用密码 ↗",
  },
  yahoo: {
    emailPlaceholder: "you@yahoo.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Yahoo 16 位应用密码",
    secretMaxLength: 64,
    consoleUrl: "https://login.yahoo.com/account/security",
    consoleLabel: "Yahoo 安全设置 ↗",
  },
  fastmail: {
    emailPlaceholder: "you@fastmail.com",
    secretLabel: "App 专用密码",
    secretPlaceholder: "Fastmail IMAP 应用专用密码",
    consoleUrl: "https://app.fastmail.com/settings/security/tokens",
    consoleLabel: "生成 Fastmail 应用密码 ↗",
  },
  sina: {
    emailPlaceholder: "you@sina.com",
    secretLabel: "客户端授权码",
    secretPlaceholder: "新浪邮箱客户端授权码（非登录密码）",
    consoleUrl: "https://mail.sina.com.cn",
    consoleLabel: "前往新浪邮箱开启 IMAP ↗",
  },
  sohu: {
    emailPlaceholder: "you@sohu.com",
    secretLabel: "独立密码",
    secretPlaceholder: "搜狐邮箱 IMAP 独立密码",
    consoleUrl: "https://mail.sohu.com",
    consoleLabel: "前往搜狐邮箱开启 IMAP ↗",
  },
  aliyun_mail: {
    emailPlaceholder: "you@aliyun.com",
    secretLabel: "应用密码",
    secretPlaceholder: "阿里云邮箱三方客户端密码",
    consoleUrl: "https://mail.aliyun.com",
    consoleLabel: "前往阿里云邮箱设置 ↗",
  },
  mail139: {
    emailPlaceholder: "13800138000@139.com",
    secretLabel: "客户端授权码",
    secretPlaceholder: "139 邮箱客户端授权码",
    consoleUrl: "https://mail.10086.cn",
    consoleLabel: "前往 139 邮箱获取授权码 ↗",
  },
  mail189: {
    emailPlaceholder: "18900000000@189.cn",
    secretLabel: "客户端专用密码",
    secretPlaceholder: "189 邮箱客户端专用密码",
    consoleUrl: "https://mail.189.cn",
    consoleLabel: "前往 189 邮箱开启 IMAP ↗",
  },
  zoho_mail: {
    emailPlaceholder: "you@zohomail.com",
    secretLabel: "应用专用密码",
    secretPlaceholder: "Zoho 账户应用专用密码",
    consoleUrl: "https://accounts.zoho.com/home#security/app_password",
    consoleLabel: "生成 Zoho 应用密码 ↗",
  },
  gmx: {
    emailPlaceholder: "you@gmx.com",
    secretLabel: "应用专用密码",
    secretPlaceholder: "GMX IMAP 密码或应用专用密码",
    consoleUrl: "https://www.gmx.com",
    consoleLabel: "前往 GMX 开启 IMAP ↗",
  },
  aol: {
    emailPlaceholder: "you@aol.com",
    secretLabel: "16 位应用密码",
    secretPlaceholder: "AOL 16 位第三方应用密码",
    secretMaxLength: 64,
    consoleUrl: "https://login.aol.com/myaccount/security/app-password/",
    consoleLabel: "生成 AOL 应用密码 ↗",
  },
  mailcom: {
    emailPlaceholder: "you@mail.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Mail.com IMAP 客户端密码",
    consoleUrl: "https://www.mail.com",
    consoleLabel: "前往 Mail.com 开启 IMAP ↗",
  },
  webde: {
    emailPlaceholder: "you@web.de",
    secretLabel: "应用密码",
    secretPlaceholder: "WEB.DE IMAP 密码或应用专用密码",
    consoleUrl: "https://web.de",
    consoleLabel: "前往 WEB.DE 开启 IMAP ↗",
  },
  infomaniak: {
    emailPlaceholder: "you@ik.me",
    secretLabel: "应用专用密码",
    secretPlaceholder: "Infomaniak 邮件应用专用密码",
    consoleUrl: "https://manager.infomaniak.com",
    consoleLabel: "生成 Infomaniak 专用密码 ↗",
  },
  mailbox_org: {
    emailPlaceholder: "you@mailbox.org",
    secretLabel: "应用专用密码",
    secretPlaceholder: "Mailbox.org 密码或 Mail App Password",
    consoleUrl: "https://office.mailbox.org",
    consoleLabel: "前往 Mailbox.org 设置 ↗",
  },
  posteo: {
    emailPlaceholder: "you@posteo.de",
    secretLabel: "应用密码",
    secretPlaceholder: "Posteo 邮箱客户端密码",
    consoleUrl: "https://posteo.de",
    consoleLabel: "前往 Posteo 控制台 ↗",
  },
  mailfence: {
    emailPlaceholder: "you@mailfence.com",
    secretLabel: "应用专用密码",
    secretPlaceholder: "Mailfence IMAP 应用专用密码",
    consoleUrl: "https://mailfence.com",
    consoleLabel: "前往 Mailfence 安全设置 ↗",
  },
  runbox: {
    emailPlaceholder: "you@runbox.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Runbox 账户密码或 App Password",
    consoleUrl: "https://runbox.com",
    consoleLabel: "前往 Runbox 设置 ↗",
  },
  aws_workmail: {
    emailPlaceholder: "name@company.com",
    secretLabel: "企业邮箱密码",
    secretPlaceholder: "Amazon WorkMail 账号密码",
    showUsernameField: true,
  },
  agentmail: {
    emailPlaceholder: "agent@agentmail.to",
    secretLabel: "AgentMail API Key",
    secretPlaceholder: "填写 AgentMail Console 生成的 API Key",
    consoleUrl: "https://console.agentmail.to",
    consoleLabel: "获取 AgentMail API Key ↗",
    protocolTag: "Agent IMAP",
  },
  mailslurp: {
    emailPlaceholder: "inbox@mailslurp.biz",
    secretLabel: "IMAP 密码",
    secretPlaceholder: "SMTP_INBOX 的 imapPassword",
    consoleUrl: "https://app.mailslurp.com",
    consoleLabel: "前往 MailSlurp 控制台 ↗",
    protocolTag: "Agent IMAP",
    showUsernameField: true,
  },
  hostinger_agent: {
    emailPlaceholder: "agent@yourdomain.com",
    secretLabel: "邮箱密码",
    secretPlaceholder: "Hostinger Agent 邮箱密码",
    consoleUrl: "https://hpanel.hostinger.com",
    consoleLabel: "前往 Hostinger 控制台 ↗",
    protocolTag: "Agent IMAP",
    showUsernameField: true,
  },
  migadu: {
    emailPlaceholder: "agent@yourdomain.com",
    secretLabel: "邮箱密码",
    secretPlaceholder: "Migadu 邮箱专用密码",
    consoleUrl: "https://admin.migadu.com",
    consoleLabel: "前往 Migadu 控制台 ↗",
    showUsernameField: true,
  },
  purelymail: {
    emailPlaceholder: "agent@purelymail.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Purelymail 邮箱密码或 App Password",
    consoleUrl: "https://purelymail.com/manage",
    consoleLabel: "前往 Purelymail 控制台 ↗",
    showUsernameField: true,
  },
  mailru: {
    emailPlaceholder: "you@mail.ru",
    secretLabel: "外部应用密码",
    secretPlaceholder: "Mail.ru 外部应用专用密码",
    consoleUrl: "https://account.mail.ru/user/2-step-auth/passwords/",
    consoleLabel: "生成 Mail.ru 应用密码 ↗",
  },
  yandex: {
    emailPlaceholder: "you@yandex.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Yandex ID 邮件专用密码",
    consoleUrl: "https://id.yandex.com/security/app-passwords",
    consoleLabel: "Yandex 应用密码 ↗",
  },
  naver: {
    emailPlaceholder: "you@naver.com",
    secretLabel: "应用密码",
    secretPlaceholder: "Naver 邮箱 IMAP 密码或应用密码",
  },
  tencent_exmail: {
    emailPlaceholder: "name@company.com",
    secretLabel: "客户端专用密码",
    secretPlaceholder: "企业微信邮箱客户端专用密码",
    showUsernameField: true,
  },
  aliyun_exmail: {
    emailPlaceholder: "name@company.com",
    secretLabel: "三方安全密码",
    secretPlaceholder: "阿里云企业邮三方客户端安全密码",
    showUsernameField: true,
  },
  netease_exmail: {
    emailPlaceholder: "name@company.com",
    secretLabel: "客户端授权码",
    secretPlaceholder: "网易企业邮客户端授权密码",
    protocolTag: "RFC 2971 ID",
    showUsernameField: true,
  },
  feishu: {
    emailPlaceholder: "name@company.com",
    secretLabel: "第三方专用密码",
    secretPlaceholder: "飞书 / Lark 第三方客户端专用密码",
    showUsernameField: true,
  },
  mail263: {
    emailPlaceholder: "name@company.com",
    secretLabel: "客户端安全密码",
    secretPlaceholder: "263 企业邮客户端安全密码",
    showUsernameField: true,
  },
  zoho_exmail: {
    emailPlaceholder: "name@company.com",
    secretLabel: "应用专用密码",
    secretPlaceholder: "Zoho 账户应用专用密码",
    showUsernameField: true,
  },
};

export function validateExternalEmail(rawEmail: string): string | null {
  const value = rawEmail.trim().toLowerCase();
  if (!value) return "请填写外部邮箱地址";
  if (value.length > 254 || CONTROL_CHARS.test(value) || !VALID_EMAIL.test(value)) {
    return "邮箱地址格式不正确";
  }
  return null;
}

export function getProviderPanelSpec(
  preset: MailProviderPreset | null,
  endpoint: ImapEndpoint | null,
): ExternalProviderPanelSpec {
  const presetId = preset?.id ?? "";
  const adapted = ADAPTATIONS[presetId];
  const isCustomOrEnterprise = !preset || preset.category === "enterprise" || preset.category === "custom";
  const secretLabel = adapted?.secretLabel
    ?? (preset?.authKind === "auth_code" ? "客户端授权码" : preset ? "应用专用密码" : "IMAP 密码");
  const secretPlaceholder = adapted?.secretPlaceholder
    ?? (preset?.authKind === "auth_code" ? "客户端授权码（非登录密码）" : "应用专用密码或客户端密码");

  return {
    emailPlaceholder: adapted?.emailPlaceholder ?? "you@example.com",
    secretLabel,
    secretPlaceholder,
    secretMaxLength: adapted?.secretMaxLength ?? 1024,
    consoleUrl: adapted?.consoleUrl,
    consoleLabel: adapted?.consoleLabel,
    protocolTag: adapted?.protocolTag ?? (preset?.requiresImapId ? "RFC 2971 ID" : undefined),
    showUsernameField: adapted?.showUsernameField ?? isCustomOrEnterprise,
    normalizeSecret(rawSecret: string): string {
      const trimmed = rawSecret.trim();
      if (!trimmed) return "";
      const lookup = presetId || endpoint?.hostname || "";
      return lookup ? normalizeProviderAppSecret(lookup, trimmed) : trimmed;
    },
    validateSecret(secret: string): string | null {
      if (!secret) return `请填写${secretLabel}`;
      if (secret.length > 1024 || CONTROL_CHARS.test(secret)) return "凭据包含不支持的字符或长度超限";
      return adapted?.validateSecret ? adapted.validateSecret(secret) : null;
    },
  };
}
