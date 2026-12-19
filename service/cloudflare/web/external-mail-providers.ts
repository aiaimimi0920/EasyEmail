import {
  detectMailProviderPreset,
  listMailProviderPresets,
  type MailProviderPreset,
} from "../../base/src/domain/mail-provider-presets";
import { ApiError } from "./api";
import type { ImapEndpoint, NormalAccount } from "./normal-accounts";

export type ExternalProviderIconId =
  | "google"
  | "outlook"
  | "qq"
  | "netease"
  | "icloud"
  | "yahoo"
  | "fastmail"
  | "sina"
  | "sohu"
  | "aliyun"
  | "mail139"
  | "mail189"
  | "zoho"
  | "gmx"
  | "aol"
  | "mailcom"
  | "webde"
  | "infomaniak"
  | "mailbox_org"
  | "posteo"
  | "mailfence"
  | "runbox"
  | "aws_workmail"
  | "mailru"
  | "yandex"
  | "naver"
  | "tencent_exmail"
  | "feishu"
  | "mail263"
  | "agentmail"
  | "mailslurp"
  | "hostinger"
  | "migadu"
  | "purelymail"
  | "workbuddy"
  | "clawemail"
  | "muse"
  | "imap";

export type ExternalProviderProtocol = "standard" | "workbuddy" | "clawemail" | "muse";

export interface WorkBuddyAccountSummary {
  id: string;
  aliasId: string;
  emailAddress: string;
  displayName: string;
  domain: string;
  mailboxStatus: string;
  dailyQuota: { limit: number; remaining: number; reset: number; hasQuota: boolean };
  revision: number;
}

export interface ExternalMailProvider {
  id: string;
  icon: ExternalProviderIconId;
  protocol: ExternalProviderProtocol;
  kindLabel: string;
  title: string;
  subtitle: string;
  badge: string;
  featured?: boolean;
  endpoint: ImapEndpoint | null;
  fallbackEndpoint: ImapEndpoint | null;
  variantEndpoints: ImapEndpoint[];
  preset: MailProviderPreset | null;
  boundAccounts: NormalAccount[];
  workbuddyAccounts: WorkBuddyAccountSummary[];
}

const PRESETS = listMailProviderPresets(true);

const SHORT_PROVIDER_SUBTITLES: Record<string, string> = {
  outlook: "Outlook · Hotmail · Microsoft 365",
  qq: "@qq.com · @foxmail.com",
  netease: "@163.com · @126.com · @yeah.net",
  icloud: "@icloud.com · @me.com · @mac.com",
  yahoo: "@yahoo.com",
  fastmail: "@fastmail.com · @fastmail.fm",
  sina: "@sina.com · @sina.cn",
  sohu: "@sohu.com",
  aliyun_mail: "@aliyun.com",
  mail139: "@139.com",
  mail189: "@189.cn",
  zoho_mail: "@zohomail.com · .cn · .eu",
  gmx: "@gmx.com · @gmx.net · @gmx.de",
  aol: "@aol.com",
  mailcom: "@mail.com · @email.com · @usa.com",
  webde: "@web.de",
  infomaniak: "@ik.me · @etik.com · @ikmail.com",
  mailbox_org: "@mailbox.org",
  posteo: "@posteo.de · @posteo.net",
  mailfence: "@mailfence.com",
  runbox: "@runbox.com · @runbox.no",
  aws_workmail: "AWS WorkMail · us-east-1 / us-west-2 / eu-west-1",
  mailru: "@mail.ru · @bk.ru · @inbox.ru",
  yandex: "@yandex.com · @yandex.ru",
  naver: "@naver.com",
  agentmail: "@agentmail.to · @agentmail.cc · AI Agent 邮箱",
  mailslurp: "@mailslurp.biz · .mx · 可编程智能体邮箱",
  hostinger_agent: "Hostinger Agentic Mail · 自定义域名",
  migadu: "imap.migadu.com · 开发者 / Agent 自定义域名",
  purelymail: "@purelymail.com · 开发者 / Agent 多域名",
};

const EXTRA_HOST_PRESETS: Record<string, string> = {
  "imap.126.com": "netease",
  "imap.yeah.net": "netease",
  "imap.vip.163.com": "netease",
  "imap.vip.126.com": "netease",
  "imap.188.com": "netease",
  "imap.sina.cn": "sina",
  "imap.zoho.com.cn": "zoho_mail",
  "imap.zoho.eu": "zoho_mail",
  "imap.gmx.net": "gmx",
  "imap.qiye.163.com": "netease_exmail",
  "imap.larksuite.com": "feishu",
  "imappro.zoho.com": "zoho_exmail",
  "imappro.zoho.eu": "zoho_exmail",
  "imap.mail.us-west-2.awsapps.com": "aws_workmail",
  "imap.mail.eu-west-1.awsapps.com": "aws_workmail",
};

const HOST_SHORT_LABELS: Record<string, string> = {
  "imap.163.com": "163.com",
  "imap.126.com": "126.com",
  "imap.yeah.net": "yeah.net",
  "imap.vip.163.com": "vip.163",
  "imap.vip.126.com": "vip.126",
  "imap.188.com": "188.com",
  "imap.sina.com": "sina.com",
  "imap.sina.cn": "sina.cn",
  "imap.zoho.com": "国际区",
  "imap.zoho.com.cn": "中国区",
  "imap.zoho.eu": "欧洲区",
  "imap.gmx.com": "gmx.com",
  "imap.gmx.net": "gmx.net",
  "imaphz.qiye.163.com": "华东节点",
  "imap.qiye.163.com": "华北节点",
  "imap.feishu.cn": "飞书国内",
  "imap.larksuite.com": "Lark 国际",
  "imappro.zoho.com.cn": "中国区",
  "imappro.zoho.com": "国际区",
  "imappro.zoho.eu": "欧洲区",
  "imap.mail.us-east-1.awsapps.com": "美东节点",
  "imap.mail.us-west-2.awsapps.com": "美西节点",
  "imap.mail.eu-west-1.awsapps.com": "欧洲节点",
};

const DIRECT_ICON_MAP: Record<string, ExternalProviderIconId> = {
  gmail: "google",
  outlook: "outlook",
  qq: "qq",
  netease: "netease",
  netease_exmail: "netease",
  icloud: "icloud",
  yahoo: "yahoo",
  fastmail: "fastmail",
  sina: "sina",
  sohu: "sohu",
  aliyun_mail: "aliyun",
  aliyun_exmail: "aliyun",
  mail139: "mail139",
  mail189: "mail189",
  zoho_mail: "zoho",
  zoho_exmail: "zoho",
  gmx: "gmx",
  aol: "aol",
  mailcom: "mailcom",
  webde: "webde",
  infomaniak: "infomaniak",
  mailbox_org: "mailbox_org",
  posteo: "posteo",
  mailfence: "mailfence",
  runbox: "runbox",
  aws_workmail: "aws_workmail",
  mailru: "mailru",
  yandex: "yandex",
  naver: "naver",
  tencent_exmail: "tencent_exmail",
  feishu: "feishu",
  mail263: "mail263",
  agentmail: "agentmail",
  mailslurp: "mailslurp",
  hostinger_agent: "hostinger",
  migadu: "migadu",
  purelymail: "purelymail",
  workbuddy_agent: "workbuddy",
  clawemail_agent: "clawemail",
  muse_agent: "muse",
};

function iconForPreset(preset: MailProviderPreset | null): ExternalProviderIconId {
  if (!preset) return "imap";
  return DIRECT_ICON_MAP[preset.id] ?? "imap";
}

function matchPresetForEndpoint(endpoint: ImapEndpoint): MailProviderPreset | null {
  const security = endpoint.security ?? "tls";
  const exact = PRESETS.find(
    preset => preset.defaultImapHost === endpoint.hostname
      && preset.defaultImapPort === endpoint.port
      && preset.defaultImapSecurity === security,
  );
  if (exact) return exact;
  const aliasId = EXTRA_HOST_PRESETS[endpoint.hostname];
  return aliasId ? PRESETS.find(preset => preset.id === aliasId) ?? null : null;
}

const isGmailEndpoint = (endpoint: ImapEndpoint) =>
  endpoint.hostname === "imap.gmail.com" && endpoint.port === 993 && (endpoint.security ?? "tls") === "tls";

export function endpointShortLabel(endpoint: ImapEndpoint): string {
  return HOST_SHORT_LABELS[endpoint.hostname] ?? endpoint.label;
}

export function buildExternalProviders(
  endpoints: ImapEndpoint[] | null,
  accounts: NormalAccount[],
  workbuddyAccounts: WorkBuddyAccountSummary[] = [],
): ExternalMailProvider[] {
  const list = endpoints ?? [];
  const googleOAuth = list.find(ep => isGmailEndpoint(ep) && ep.authentication === "google-oauth2") ?? null;
  const gmailPassword = list.find(ep => isGmailEndpoint(ep) && ep.authentication !== "google-oauth2") ?? null;
  const gmailPreset = PRESETS.find(preset => preset.id === "gmail") ?? null;
  const googleEndpointIds = new Set([googleOAuth?.id, gmailPassword?.id].filter(Boolean));
  const googleBound = accounts.filter(
    account => account.authentication === "google-oauth2" || googleEndpointIds.has(account.endpointId),
  );

  const gmailSubtitle = endpoints === null
    ? "检测接入状态…"
    : googleOAuth
      ? "@gmail.com · Google OAuth 2.0"
      : gmailPassword
        ? "@gmail.com · 应用专用密码"
        : "暂未配置";

  const providers: ExternalMailProvider[] = [
    {
      id: "google-official",
      icon: "google",
      protocol: "standard",
      kindLabel: googleOAuth ? "OAuth" : gmailPassword ? "密码" : "未配置",
      title: "Gmail",
      subtitle: gmailSubtitle,
      badge: googleOAuth ? "OAuth 2.0" : gmailPassword ? "应用专用密码" : "暂未配置",
      featured: true,
      endpoint: googleOAuth ?? gmailPassword,
      fallbackEndpoint: googleOAuth ? gmailPassword : null,
      variantEndpoints: [googleOAuth, gmailPassword].filter((item): item is ImapEndpoint => item !== null),
      preset: gmailPreset,
      boundAccounts: googleBound,
      workbuddyAccounts: [],
    },
  ];

  const groupedByPreset = new Map<string, ExternalMailProvider>();
  for (const endpoint of list) {
    if (isGmailEndpoint(endpoint)) continue;
    const preset = matchPresetForEndpoint(endpoint);
    if (preset) {
      const existingGroup = groupedByPreset.get(preset.id);
      if (existingGroup) {
        existingGroup.variantEndpoints.push(endpoint);
        existingGroup.boundAccounts.push(...accounts.filter(account => account.endpointId === endpoint.id));
        continue;
      }
    }
    const passwordOnlyPreset = preset && preset.authKind === "oauth2" && endpoint.authentication !== "google-oauth2";
    const kindLabel = preset?.category === "agent"
      ? "智能体"
      : preset?.authKind === "auth_code"
        ? "授权码"
        : "密码";
    const entry: ExternalMailProvider = {
      id: preset ? `preset:${preset.id}` : `endpoint:${endpoint.id}`,
      icon: iconForPreset(preset),
      protocol: "standard",
      kindLabel,
      title: preset ? preset.name : endpoint.label,
      subtitle: (preset && SHORT_PROVIDER_SUBTITLES[preset.id]) || `${endpoint.hostname}:${endpoint.port}`,
      badge: passwordOnlyPreset ? "应用专用密码" : preset ? preset.badgeText : "IMAP 认证",
      endpoint,
      fallbackEndpoint: null,
      variantEndpoints: [endpoint],
      preset,
      boundAccounts: accounts.filter(account => account.endpointId === endpoint.id),
      workbuddyAccounts: [],
    };
    if (preset) groupedByPreset.set(preset.id, entry);
    providers.push(entry);
  }

  const workbuddyPreset = PRESETS.find(preset => preset.id === "workbuddy_agent") ?? null;
  const clawemailPreset = PRESETS.find(preset => preset.id === "clawemail_agent") ?? null;
  const musePreset = PRESETS.find(preset => preset.id === "muse_agent") ?? null;
  providers.push(
    {
      id: "agent:workbuddy",
      icon: "workbuddy",
      protocol: "workbuddy",
      kindLabel: "智能体",
      title: "腾讯 WorkBuddy / Agently Mail",
      subtitle: "@agent.qq.com · 浏览器轮询授权",
      badge: "智能体 · 浏览器授权",
      endpoint: null,
      fallbackEndpoint: null,
      variantEndpoints: [],
      preset: workbuddyPreset,
      boundAccounts: [],
      workbuddyAccounts,
    },
    {
      id: "agent:clawemail",
      icon: "clawemail",
      protocol: "clawemail",
      kindLabel: "智能体",
      title: "网易 ClawEmail (@claw.163.com)",
      subtitle: "@claw.163.com · Open API / mail-cli",
      badge: "Open API / CLI",
      endpoint: null,
      fallbackEndpoint: null,
      variantEndpoints: [],
      preset: clawemailPreset,
      boundAccounts: [],
      workbuddyAccounts: [],
    },
    {
      id: "agent:muse",
      icon: "muse",
      protocol: "muse",
      kindLabel: "智能体",
      title: "Meta Muse Mail (@muse.ai)",
      subtitle: "@muse.ai · Noise XX 本机只读",
      badge: "仅限桌面端",
      endpoint: null,
      fallbackEndpoint: null,
      variantEndpoints: [],
      preset: musePreset,
      boundAccounts: [],
      workbuddyAccounts: [],
    },
  );

  return providers;
}

export function resolveProviderEndpoint(
  provider: ExternalMailProvider,
  email: string,
  preferredEndpointId: string | null,
  usePassword: boolean,
): ImapEndpoint | null {
  if (provider.protocol !== "standard") return null;
  if (provider.id === "google-official") {
    return usePassword && provider.fallbackEndpoint ? provider.fallbackEndpoint : provider.endpoint;
  }
  if (preferredEndpointId) {
    const manual = provider.variantEndpoints.find(ep => ep.id === preferredEndpointId);
    if (manual) return manual;
  }
  if (provider.variantEndpoints.length > 1 && email.includes("@")) {
    const detected = detectMailProviderPreset(email);
    if (detected && detected.id === provider.preset?.id) {
      const byHost = provider.variantEndpoints.find(ep => ep.hostname === detected.defaultImapHost);
      if (byHost) return byHost;
    }
  }
  return provider.endpoint;
}

export function suggestProviderForEmail(
  email: string,
  providers: readonly ExternalMailProvider[],
  currentProviderId: string,
): ExternalMailProvider | null {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed.includes("@")) return null;
  const detected = detectMailProviderPreset(trimmed);
  if (!detected) return null;
  const matched = providers.find(
    item => (item.endpoint || item.protocol === "workbuddy") && item.preset?.id === detected.id,
  ) ?? null;
  if (!matched || matched.id === currentProviderId) return null;
  return matched;
}

export function providerIconForAccount(
  account: NormalAccount,
  endpoints: ImapEndpoint[] | null,
): ExternalProviderIconId {
  if (account.authentication === "google-oauth2") return "google";
  const matched = endpoints?.find(ep => ep.id === account.endpointId);
  if (matched) {
    if (isGmailEndpoint(matched)) return "google";
    return iconForPreset(matchPresetForEndpoint(matched));
  }
  const domain = account.emailAddress.split("@")[1]?.toLowerCase() ?? "";
  const byDomain = PRESETS.find(preset => preset.domains.includes(domain)) ?? null;
  return iconForPreset(byDomain);
}

export function providerIdForAccount(
  account: NormalAccount,
  providers: readonly ExternalMailProvider[],
): string {
  const byBound = providers.find(provider => provider.boundAccounts.some(row => row.id === account.id));
  if (byBound) return byBound.id;
  const byEndpoint = providers.find(
    provider => provider.endpoint?.id === account.endpointId
      || provider.fallbackEndpoint?.id === account.endpointId
      || provider.variantEndpoints.some(ep => ep.id === account.endpointId),
  );
  return byEndpoint?.id ?? providers[0]?.id ?? "google-official";
}

export function verifyNormalAccountWriteReceipt(
  result: { account?: NormalAccount; operation?: { accountId: string; revision: number; deleted: boolean } } | null | undefined,
  accountId: string,
  expectedRevision: number,
): NormalAccount {
  if (
    !result?.account
    || result.account.id !== accountId
    || typeof result.account.deleted !== "boolean"
    || result.operation?.accountId !== result.account.id
    || result.operation.deleted !== false
    || !Number.isSafeInteger(result.operation.revision)
    || result.operation.revision - 1 !== expectedRevision
    || !Number.isSafeInteger(result.account.revision)
    || result.account.revision < result.operation.revision
    || (result.account.revision === result.operation.revision && result.account.deleted !== result.operation.deleted)
  ) {
    throw new ApiError(502, "normal_account_storage_failed");
  }
  return result.account;
}

export function verifyNormalAccountDeleteReceipt(
  result: { account?: NormalAccount; operation?: { accountId: string; revision: number; deleted: boolean } } | null | undefined,
  accountId: string,
  expectedRevision: number,
): void {
  if (
    !result?.account
    || result.account.id !== accountId
    || result.account.deleted !== true
    || result.operation?.accountId !== accountId
    || result.operation.deleted !== true
    || !Number.isSafeInteger(result.operation.revision)
    || result.operation.revision - 1 !== expectedRevision
  ) {
    throw new ApiError(502, "normal_account_storage_failed");
  }
}
