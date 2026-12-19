import type { ImapEndpoint } from "./normal-account-input";
import type { SmtpEndpoint } from "./smtp-config-input";

const imap = (id: string, label: string, hostname: string, authentication: "password" | "google-oauth2" = "password"): ImapEndpoint => ({
  id, label, hostname, port: 993, security: "tls", authentication,
});

const smtp = (
  id: string,
  label: string,
  hostname: string,
  port: 465 | 587 = 465,
  security: "tls" | "starttls" = port === 587 ? "starttls" : "tls",
  authentication: "password" | "google-oauth2" = "password",
): SmtpEndpoint => ({
  id, label, hostname, port, security, recipients: ["*"], authentication,
});

export const BUILTIN_IMAP_ENDPOINTS: readonly ImapEndpoint[] = [
  imap("builtin-gmail-oauth", "Gmail OAuth 2.0", "imap.gmail.com", "google-oauth2"),
  imap("builtin-gmail-pass", "Gmail App Password", "imap.gmail.com"),
  imap("builtin-outlook", "Outlook / Microsoft 365", "outlook.office365.com"),
  imap("builtin-icloud", "Apple iCloud", "imap.mail.me.com"),
  imap("builtin-yahoo", "Yahoo Mail", "imap.mail.yahoo.com"),
  imap("builtin-fastmail", "Fastmail", "imap.fastmail.com"),
  imap("builtin-mailcom", "Mail.com", "imap.mail.com"),
  imap("builtin-webde", "WEB.DE", "imap.web.de"),
  imap("builtin-infomaniak", "Infomaniak", "mail.infomaniak.com"),
  imap("builtin-mailbox-org", "Mailbox.org", "imap.mailbox.org"),
  imap("builtin-posteo", "Posteo", "posteo.de"),
  imap("builtin-mailfence", "Mailfence", "imap.mailfence.com"),
  imap("builtin-runbox", "Runbox", "mail.runbox.com"),
  imap("builtin-zoho", "Zoho Mail 国际区", "imap.zoho.com"),
  imap("builtin-zoho-cn", "Zoho Mail 中国区", "imap.zoho.com.cn"),
  imap("builtin-zoho-eu", "Zoho Mail 欧洲区", "imap.zoho.eu"),
  imap("builtin-gmx", "GMX Mail (com)", "imap.gmx.com"),
  imap("builtin-gmx-net", "GMX Mail (net/de)", "imap.gmx.net"),
  imap("builtin-aol", "AOL Mail", "imap.aol.com"),
  imap("builtin-mailru", "Mail.ru", "imap.mail.ru"),
  imap("builtin-yandex", "Yandex Mail", "imap.yandex.com"),
  imap("builtin-naver", "Naver Mail", "imap.naver.com"),
  imap("builtin-qq", "QQ 邮箱 / Foxmail", "imap.qq.com"),
  imap("builtin-netease-163", "网易 163", "imap.163.com"),
  imap("builtin-netease-126", "网易 126", "imap.126.com"),
  imap("builtin-netease-yeah", "网易 yeah.net", "imap.yeah.net"),
  imap("builtin-sina", "新浪邮箱 (sina.com)", "imap.sina.com"),
  imap("builtin-sina-cn", "新浪邮箱 (sina.cn)", "imap.sina.cn"),
  imap("builtin-sohu", "搜狐邮箱", "imap.sohu.com"),
  imap("builtin-aliyun", "阿里云邮箱", "imap.aliyun.com"),
  imap("builtin-mail139", "中国移动 139", "imap.139.com"),
  imap("builtin-mail189", "中国电信 189", "imap.189.cn"),
  imap("builtin-tencent-exmail", "腾讯企业邮", "imap.exmail.qq.com"),
  imap("builtin-aliyun-exmail", "阿里企业邮", "imap.qiye.aliyun.com"),
  imap("builtin-netease-exmail-hz", "网易企业邮华东", "imaphz.qiye.163.com"),
  imap("builtin-netease-exmail-bj", "网易企业邮华北", "imap.qiye.163.com"),
  imap("builtin-feishu", "飞书企业邮", "imap.feishu.cn"),
  imap("builtin-lark", "Lark 企业邮", "imap.larksuite.com"),
  imap("builtin-mail263", "263 企业邮", "imap.263.net"),
  imap("builtin-zoho-exmail-cn", "Zoho Workplace 中国区", "imappro.zoho.com.cn"),
  imap("builtin-zoho-exmail-com", "Zoho Workplace 国际区", "imappro.zoho.com"),
  imap("builtin-zoho-exmail-eu", "Zoho Workplace 欧洲区", "imappro.zoho.eu"),
  imap("builtin-aws-workmail-use1", "Amazon WorkMail 美东", "imap.mail.us-east-1.awsapps.com"),
  imap("builtin-aws-workmail-usw2", "Amazon WorkMail 美西", "imap.mail.us-west-2.awsapps.com"),
  imap("builtin-aws-workmail-euw1", "Amazon WorkMail 欧洲", "imap.mail.eu-west-1.awsapps.com"),
  imap("builtin-agentmail", "AgentMail", "imap.agentmail.to"),
  imap("builtin-mailslurp", "MailSlurp Agent Inbox", "mailslurpimap.click"),
  imap("builtin-hostinger-agent", "Hostinger Agentic Mail", "imap.hostinger.com"),
  imap("builtin-migadu", "Migadu", "imap.migadu.com"),
  imap("builtin-purelymail", "Purelymail", "imap.purelymail.com"),
];

export const BUILTIN_SMTP_ENDPOINTS: readonly SmtpEndpoint[] = [
  smtp("builtin-gmail-oauth", "Gmail OAuth SMTP", "smtp.gmail.com", 465, "tls", "google-oauth2"),
  smtp("builtin-gmail-pass", "Gmail App Password SMTP", "smtp.gmail.com"),
  smtp("builtin-outlook", "Outlook SMTP", "smtp.office365.com", 587, "starttls"),
  smtp("builtin-icloud", "Apple iCloud SMTP", "smtp.mail.me.com", 587, "starttls"),
  smtp("builtin-yahoo", "Yahoo Mail SMTP", "smtp.mail.yahoo.com"),
  smtp("builtin-fastmail", "Fastmail SMTP", "smtp.fastmail.com"),
  smtp("builtin-mailcom", "Mail.com SMTP", "smtp.mail.com"),
  smtp("builtin-webde", "WEB.DE SMTP", "smtp.web.de", 587, "starttls"),
  smtp("builtin-infomaniak", "Infomaniak SMTP", "mail.infomaniak.com"),
  smtp("builtin-mailbox-org", "Mailbox.org SMTP", "smtp.mailbox.org"),
  smtp("builtin-posteo", "Posteo SMTP", "posteo.de"),
  smtp("builtin-mailfence", "Mailfence SMTP", "smtp.mailfence.com"),
  smtp("builtin-runbox", "Runbox SMTP", "mail.runbox.com"),
  smtp("builtin-zoho", "Zoho Mail 国际区 SMTP", "smtp.zoho.com"),
  smtp("builtin-zoho-cn", "Zoho Mail 中国区 SMTP", "smtp.zoho.com.cn"),
  smtp("builtin-zoho-eu", "Zoho Mail 欧洲区 SMTP", "smtp.zoho.eu"),
  smtp("builtin-gmx", "GMX Mail (com) SMTP", "mail.gmx.com", 587, "starttls"),
  smtp("builtin-gmx-net", "GMX Mail (net/de) SMTP", "mail.gmx.net", 587, "starttls"),
  smtp("builtin-aol", "AOL Mail SMTP", "smtp.aol.com"),
  smtp("builtin-mailru", "Mail.ru SMTP", "smtp.mail.ru"),
  smtp("builtin-yandex", "Yandex Mail SMTP", "smtp.yandex.com"),
  smtp("builtin-naver", "Naver Mail SMTP", "smtp.naver.com"),
  smtp("builtin-qq", "QQ 邮箱 SMTP", "smtp.qq.com"),
  smtp("builtin-netease-163", "网易 163 SMTP", "smtp.163.com"),
  smtp("builtin-netease-126", "网易 126 SMTP", "smtp.126.com"),
  smtp("builtin-netease-yeah", "网易 yeah.net SMTP", "smtp.yeah.net"),
  smtp("builtin-sina", "新浪邮箱 (sina.com) SMTP", "smtp.sina.com"),
  smtp("builtin-sina-cn", "新浪邮箱 (sina.cn) SMTP", "smtp.sina.cn"),
  smtp("builtin-sohu", "搜狐邮箱 SMTP", "smtp.sohu.com"),
  smtp("builtin-aliyun", "阿里云邮箱 SMTP", "smtp.aliyun.com"),
  smtp("builtin-mail139", "中国移动 139 SMTP", "smtp.139.com"),
  smtp("builtin-mail189", "中国电信 189 SMTP", "smtp.189.cn"),
  smtp("builtin-tencent-exmail", "腾讯企业邮 SMTP", "smtp.exmail.qq.com"),
  smtp("builtin-aliyun-exmail", "阿里企业邮 SMTP", "smtp.qiye.aliyun.com"),
  smtp("builtin-netease-exmail-hz", "网易企业邮华东 SMTP", "smtphz.qiye.163.com"),
  smtp("builtin-netease-exmail-bj", "网易企业邮华北 SMTP", "smtp.qiye.163.com"),
  smtp("builtin-feishu", "飞书企业邮 SMTP", "smtp.feishu.cn"),
  smtp("builtin-lark", "Lark 企业邮 SMTP", "smtp.larksuite.com"),
  smtp("builtin-mail263", "263 企业邮 SMTP", "smtp.263.net"),
  smtp("builtin-zoho-exmail-cn", "Zoho Workplace 中国区 SMTP", "smtppro.zoho.com.cn"),
  smtp("builtin-zoho-exmail-com", "Zoho Workplace 国际区 SMTP", "smtppro.zoho.com"),
  smtp("builtin-zoho-exmail-eu", "Zoho Workplace 欧洲区 SMTP", "smtppro.zoho.eu"),
  smtp("builtin-aws-workmail-use1", "Amazon WorkMail 美东 SMTP", "smtp.mail.us-east-1.awsapps.com"),
  smtp("builtin-aws-workmail-usw2", "Amazon WorkMail 美西 SMTP", "smtp.mail.us-west-2.awsapps.com"),
  smtp("builtin-aws-workmail-euw1", "Amazon WorkMail 欧洲 SMTP", "smtp.mail.eu-west-1.awsapps.com"),
  smtp("builtin-agentmail", "AgentMail SMTP", "smtp.agentmail.to"),
  smtp("builtin-mailslurp", "MailSlurp SMTP", "mailslurp.mx"),
  smtp("builtin-hostinger-agent", "Hostinger Agentic SMTP", "smtp.hostinger.com"),
  smtp("builtin-migadu", "Migadu SMTP", "smtp.migadu.com"),
  smtp("builtin-purelymail", "Purelymail SMTP", "smtp.purelymail.com"),
];

export function mergeBuiltinEndpoints<T extends { id: string; hostname: string; port: number; authentication?: string }>(
  configured: readonly T[],
  builtins: readonly T[],
  limit = 64,
): T[] {
  const result: T[] = [...configured];
  const usedIds = new Set(configured.map(row => row.id));
  const usedKeys = new Set(configured.map(row => `${row.hostname}:${row.port}:${row.authentication ?? "password"}`));
  for (const row of builtins) {
    if (result.length >= limit) break;
    const key = `${row.hostname}:${row.port}:${row.authentication ?? "password"}`;
    if (usedIds.has(row.id) || usedKeys.has(key)) continue;
    usedIds.add(row.id);
    usedKeys.add(key);
    result.push(row);
  }
  return result;
}
