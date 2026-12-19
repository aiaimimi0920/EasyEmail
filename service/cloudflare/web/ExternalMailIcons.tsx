import { useId, type ReactNode } from "react";
import type { ExternalProviderIconId } from "./external-mail-providers";

function Svg({ size, children }: { size: number; children: ReactNode }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true" className="provider-auth-svg">
    {children}
  </svg>;
}

function GmailIcon({ size }: { size: number }) {
  return <Svg size={size}>
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#FFFFFF" />
    <path d="M5.2 17.5V9.5L8.2 11.7V17.5H6.1A.9.9 0 0 1 5.2 16.6Z" fill="#4285F4" />
    <path d="M18.8 17.5V9.5L15.8 11.7V17.5H17.9A.9.9 0 0 0 18.8 16.6Z" fill="#34A853" />
    <path d="M15.8 11.7V7.4L18.1 5.7A1.1 1.1 0 0 1 19.8 6.6V9.5L15.8 11.7Z" fill="#FBBC05" />
    <path d="M8.2 11.7V7.4L12 10.3L15.8 7.4V11.7L12 14.6L8.2 11.7Z" fill="#EA4335" />
    <path d="M4.2 6.6A1.1 1.1 0 0 1 5.9 5.7L8.2 7.4V11.7L4.2 9.5V6.6Z" fill="#C5221F" />
  </Svg>;
}

function ICloudIcon({ size }: { size: number }) {
  const gradId = useId();
  return <Svg size={size}>
    <defs>
      <linearGradient id={gradId} x1="4" y1="5" x2="20" y2="19" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#60C5FF" />
        <stop offset="100%" stopColor="#0A84FF" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#EFF6FF" />
    <path d="M7.6 16.8H16.6A3.4 3.4 0 0 0 17 10.1A4.5 4.5 0 0 0 8.3 8.9A3.5 3.5 0 0 0 7.6 16.8Z" fill={`url(#${gradId})`} />
  </Svg>;
}

function AgentMailIcon({ size }: { size: number }) {
  const gradId = useId();
  return <Svg size={size}>
    <defs>
      <linearGradient id={gradId} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#6366F1" />
        <stop offset="100%" stopColor="#14B8A6" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#0F172A" />
    <rect x="4.8" y="7.2" width="14.4" height="10.4" rx="2.1" stroke={`url(#${gradId})`} strokeWidth="1.7" />
    <path d="M5.8 8.6L12 13L18.2 8.6" stroke={`url(#${gradId})`} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M17.8 4.2L18.4 5.8L20 6.4L18.4 7L17.8 8.6L17.2 7L15.6 6.4L17.2 5.8Z" fill="#2DD4BF" />
  </Svg>;
}

function WorkBuddyIcon({ size }: { size: number }) {
  const gradId = useId();
  return <Svg size={size}>
    <defs>
      <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0052D9" />
        <stop offset="100%" stopColor="#00A4FF" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="20" height="20" rx="5" fill={`url(#${gradId})`} />
    <rect x="5" y="7.4" width="14" height="9.6" rx="3" fill="#FFFFFF" />
    <circle cx="9.6" cy="12" r="1.35" fill="#0052D9" />
    <circle cx="14.4" cy="12" r="1.35" fill="#00A4FF" />
    <path d="M10.2 14.8Q12 16 13.8 14.8" stroke="#0052D9" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M12 4.8V7.2" stroke="#BAE6FD" strokeWidth="1.6" strokeLinecap="round" />
  </Svg>;
}

function MuseMailIcon({ size }: { size: number }) {
  const gradId = useId();
  return <Svg size={size}>
    <defs>
      <linearGradient id={gradId} x1="4" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FF5E7E" />
        <stop offset="52%" stopColor="#8B5CF6" />
        <stop offset="100%" stopColor="#06B6D4" />
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="20" height="20" rx="5" fill="#131126" />
    <path
      d="M5.4 16.5C5.6 10.6 7.4 7.5 8.8 7.5C10.2 7.5 10.4 14.4 11.7 14.4C13 14.4 13.5 7.7 15.1 7.7C16.6 7.7 17.6 12.2 18.6 16.4"
      stroke={`url(#${gradId})`}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M18.2 4.5L18.7 5.8L20 6.3L18.7 6.8L18.2 8.1L17.7 6.8L16.4 6.3L17.7 5.8Z" fill="#FDE047" />
  </Svg>;
}

export function ExternalProviderIcon({ icon, size = 24 }: { icon: ExternalProviderIconId; size?: number }) {
  switch (icon) {
    case "google":
      return <GmailIcon size={size} />;
    case "icloud":
      return <ICloudIcon size={size} />;
    case "agentmail":
      return <AgentMailIcon size={size} />;
    case "workbuddy":
      return <WorkBuddyIcon size={size} />;
    case "muse":
      return <MuseMailIcon size={size} />;
    case "mailslurp":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#4F46E5" />
        <path d="M13.6 5.4L7.2 13.1H11.6L10.4 18.6L16.8 10.9H12.4L13.6 5.4Z" fill="#FFFFFF" />
      </Svg>;
    case "hostinger":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#673DE6" />
        <path d="M7.2 5.8H10.2V10.4L13.8 12.2V5.8H16.8V18.2H13.8V14.1L10.2 12.3V18.2H7.2V5.8Z" fill="#FFFFFF" />
      </Svg>;
    case "migadu":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#EA580C" />
        <path d="M5.6 17V7.4L12 12.6L18.4 7.4V17H15.8V11.8L12 14.9L8.2 11.8V17H5.6Z" fill="#FFFFFF" />
      </Svg>;
    case "purelymail":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#2563EB" />
        <rect x="5.2" y="7" width="13.6" height="10" rx="2" stroke="#FFFFFF" strokeWidth="1.8" />
        <path d="M6.4 8.5L12 12.8L17.6 8.5" stroke="#93C5FD" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case "clawemail":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#E11D48" />
        <path d="M6.5 9.2C5.3 7.2 6.6 5.4 8.7 5.8C8.3 7.1 8.8 8.3 9.7 9" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M17.5 9.2C18.7 7.2 17.4 5.4 15.3 5.8C15.7 7.1 15.2 8.3 14.3 9" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="6.5" y="9" width="11" height="8.8" rx="3.2" fill="#FFFFFF" />
        <path d="M8.5 11.8L12 14.2L15.5 11.8" stroke="#E11D48" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case "outlook":
      return <Svg size={size}>
        <rect x="7" y="4" width="14" height="16" rx="2.5" fill="#0364B8" />
        <path d="M7 10.5L14 14.5L21 10.5V17.5A2.5 2.5 0 0 1 18.5 20H9.5A2.5 2.5 0 0 1 7 17.5V10.5Z" fill="#28A8EA" />
        <path d="M7 11L14 15L21 11V17.5A2.5 2.5 0 0 1 18.5 20H9.5Z" fill="#0078D4" />
        <rect x="2" y="6.5" width="11" height="11" rx="2" fill="#14447D" />
        <circle cx="7.5" cy="12" r="3" stroke="#FFFFFF" strokeWidth="1.9" />
      </Svg>;
    case "qq":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#E0F2FE" />
        <ellipse cx="12" cy="13.2" rx="5.2" ry="5.8" fill="#18181B" />
        <circle cx="12" cy="8.5" r="3.9" fill="#18181B" />
        <ellipse cx="12" cy="14.2" rx="3.3" ry="3.8" fill="#FFFFFF" />
        <circle cx="10.6" cy="8.1" r="0.85" fill="#FFFFFF" />
        <circle cx="13.4" cy="8.1" r="0.85" fill="#FFFFFF" />
        <path d="M10.1 9.9Q12 11.4 13.9 9.9Q12 9.2 10.1 9.9Z" fill="#FFB300" />
        <path d="M7.6 11.3Q12 13 16.4 11.3L16 12.8Q12 14.3 8 12.8Z" fill="#E53935" />
        <path d="M14.2 12.2L15.6 15.1L13.7 15.4L12.8 12.7Z" fill="#E53935" />
        <ellipse cx="9.6" cy="18.9" rx="1.8" ry="0.9" fill="#FFB300" />
        <ellipse cx="14.4" cy="18.9" rx="1.8" ry="0.9" fill="#FFB300" />
      </Svg>;
    case "netease":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#D92B2B" />
        <rect x="5.5" y="7" width="13" height="10" rx="1.8" stroke="#FFFFFF" strokeWidth="1.7" />
        <path d="M6.5 8.2L12 12.6L17.5 8.2" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.5 14.8H14.5" stroke="#FECACA" strokeWidth="1.5" strokeLinecap="round" />
      </Svg>;
    case "yahoo":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#6001D2" />
        <path d="M6.5 8L10 13.6L13.5 8M10 13.6V17.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M16.5 7.5L15.7 13.3" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="15.5" cy="16.4" r="1.2" fill="#FFFFFF" />
      </Svg>;
    case "fastmail":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1E3A8A" />
        <path d="M5 7.5H19V16.5H5V7.5Z" fill="#2563EB" />
        <path d="M5 7.5L12 13L19 7.5H5Z" fill="#F59E0B" />
        <path d="M5 16.5L10.5 11.8L12 13L19 7.5V16.5H5Z" fill="#60A5FA" fillOpacity="0.45" />
      </Svg>;
    case "sina":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FFFFFF" />
        <path d="M14.3 6.2A4.8 4.8 0 0 1 18.8 10.6" stroke="#F59E0B" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M14.3 8.5A2.5 2.5 0 0 1 16.6 10.8" stroke="#F59E0B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M5.2 14.2C5.2 11.3 8.4 9.5 11.8 9.8C13.6 10 15.2 11.3 15.2 13.1C15.2 15.7 12.6 17.8 9.4 17.8C6.9 17.8 5.2 16.3 5.2 14.2Z" fill="#E6162D" />
        <ellipse cx="9.8" cy="14" rx="2.9" ry="2.2" fill="#FFFFFF" />
        <circle cx="9.3" cy="14.2" r="1.35" fill="#18181B" />
        <circle cx="8.8" cy="13.7" r="0.45" fill="#FFFFFF" />
      </Svg>;
    case "sohu":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FF9900" />
        <path d="M6.2 6.5L9.5 10H14.5L17.8 6.5L17.2 13.5L12 18L6.8 13.5Z" fill="#FFFFFF" />
        <path d="M8.5 12.2L10.3 12.8M15.5 12.2L13.7 12.8" stroke="#18181B" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="12" cy="15.2" r="1.2" fill="#E6162D" />
      </Svg>;
    case "aliyun":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FF6A00" />
        <path d="M8.6 8.2H6.4A1.4 1.4 0 0 0 5 9.6V14.4A1.4 1.4 0 0 0 6.4 15.8H8.6" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M15.4 8.2H17.6A1.4 1.4 0 0 1 19 9.6V14.4A1.4 1.4 0 0 1 17.6 15.8H15.4" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M9.6 12H14.4" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      </Svg>;
    case "mail139":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0085D0" />
        <path d="M4.5 9.5C7.5 6.2 13.5 6.2 19.5 9.5" stroke="#8FC31F" strokeWidth="2" strokeLinecap="round" />
        <text x="12" y="16.5" textAnchor="middle" fill="#FFFFFF" fontSize="8.2" fontWeight="800" fontFamily="sans-serif">139</text>
      </Svg>;
    case "mail189":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0066B3" />
        <path d="M5.5 10.5C6.8 6.8 11.8 6 15 8.6" stroke="#FF6600" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M18.5 9.8C17.2 6.8 12.2 6.2 9.5 8.8" stroke="#38BDF8" strokeWidth="1.9" strokeLinecap="round" />
        <text x="12" y="17" textAnchor="middle" fill="#FFFFFF" fontSize="8.2" fontWeight="800" fontFamily="sans-serif">189</text>
      </Svg>;
    case "zoho":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FFFFFF" />
        <rect x="4" y="6.8" width="5.2" height="6.2" rx="1.2" transform="rotate(-10 4 6.8)" fill="#E42527" />
        <rect x="7.8" y="9.8" width="5.2" height="6.2" rx="1.2" transform="rotate(8 7.8 9.8)" fill="#089949" />
        <rect x="11.4" y="6.8" width="5.2" height="6.2" rx="1.2" transform="rotate(-8 11.4 6.8)" fill="#226DB4" />
        <rect x="15.2" y="9.6" width="5.2" height="6.2" rx="1.2" transform="rotate(10 15.2 9.6)" fill="#F9B21D" />
      </Svg>;
    case "gmx":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1C449B" />
        <text x="12" y="14.9" textAnchor="middle" fill="#FFFFFF" fontSize="7.6" fontWeight="800" fontFamily="sans-serif">GMX</text>
      </Svg>;
    case "aol":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#111827" stroke="#334155" strokeWidth="1" />
        <text x="10.8" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="8.2" fontWeight="800" fontFamily="sans-serif">Aol</text>
        <circle cx="18.3" cy="14.2" r="1.25" fill="#00B0F0" />
      </Svg>;
    case "mailcom":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#004B87" />
        <circle cx="12" cy="12" r="3" stroke="#FFFFFF" strokeWidth="1.9" />
        <path d="M15 9.2V13.2A1.8 1.8 0 0 0 18.2 14.3A6.5 6.5 0 1 0 15.6 17.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
      </Svg>;
    case "webde":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#FFD000" />
        <path d="M2 7A5 5 0 0 1 7 2H17A5 5 0 0 1 22 7V9H2V7Z" fill="#1C449B" />
        <text x="12" y="17.2" textAnchor="middle" fill="#1C449B" fontSize="7.6" fontWeight="900" fontFamily="sans-serif">WEB</text>
      </Svg>;
    case "infomaniak":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0098FF" />
        <text x="12" y="15.8" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="800" fontFamily="sans-serif">ik</text>
      </Svg>;
    case "mailbox_org":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#76B82A" />
        <rect x="5" y="7" width="14" height="10" rx="2" fill="#FFFFFF" />
        <path d="M6.2 8.5L12 13L17.8 8.5" stroke="#76B82A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case "posteo":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#5BA829" />
        <path d="M7.5 17.5V6.5H13.2A3.6 3.6 0 0 1 13.2 13.7H10.2V17.5H7.5Z" fill="#FFFFFF" />
        <circle cx="15.8" cy="15.8" r="1.6" fill="#18181B" />
      </Svg>;
    case "mailfence":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#0072CE" />
        <path d="M12 5L18 7.5V12.2C18 15.8 15.4 18.2 12 19.3C8.6 18.2 6 15.8 6 12.2V7.5L12 5Z" fill="#FFFFFF" />
        <path d="M8.4 10.2L12 12.8L15.6 10.2" stroke="#0072CE" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
    case "runbox":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1E3A8A" />
        <path d="M5.5 8.5L12 5.2L18.5 8.5V15.5L12 18.8L5.5 15.5V8.5Z" fill="#3B82F6" />
        <path d="M5.5 8.5L12 12L18.5 8.5" stroke="#F97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 12V18.8" stroke="#FFFFFF" strokeWidth="1.5" />
      </Svg>;
    case "aws_workmail":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#232F3E" />
        <rect x="5.5" y="6.2" width="13" height="8.6" rx="1.6" stroke="#FFFFFF" strokeWidth="1.6" />
        <path d="M6.4 7.4L12 11.4L17.6 7.4" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6.2 17.1Q12 20.1 17.8 17.1" stroke="#FF9900" strokeWidth="1.9" strokeLinecap="round" />
      </Svg>;
    case "mailru":
      return <Svg size={size}>
        <circle cx="12" cy="12" r="10" fill="#005FF9" />
        <circle cx="12" cy="12" r="3" stroke="#FFFFFF" strokeWidth="1.9" />
        <path d="M15 9.2V13.2A1.8 1.8 0 0 0 18.2 14.3A6.5 6.5 0 1 0 15.6 17.5" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="17.8" cy="6.6" r="1.7" fill="#FF9E00" />
      </Svg>;
    case "yandex":
      return <Svg size={size}>
        <circle cx="12" cy="12" r="10" fill="#FC3F1D" />
        <path d="M14.2 17.5V6.6H11.6C9.5 6.6 8.3 7.8 8.3 9.7C8.3 11.4 9.2 12.4 10.9 13.1L8 17.5H10.5L13 13.5H12.1V17.5H14.2Z" fill="#FFFFFF" />
      </Svg>;
    case "naver":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#03C75A" />
        <path d="M7.5 17V7H10.3L13.7 12.2V7H16.5V17H13.7L10.3 11.8V17H7.5Z" fill="#FFFFFF" />
      </Svg>;
    case "tencent_exmail":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#1A73E8" />
        <path d="M5.5 8.5L12 13L18.5 8.5" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16.8" cy="15.8" r="3" fill="#07C160" stroke="#1A73E8" strokeWidth="1.2" />
      </Svg>;
    case "feishu":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#EFF6FF" />
        <path d="M5.5 8.2L15.8 5.2L12.4 12.6L5.5 8.2Z" fill="#00D6B9" />
        <path d="M12.4 12.6L18.6 9.8L16.2 18.2L12.4 12.6Z" fill="#3370FF" />
        <path d="M5.5 8.2L12.4 12.6L16.2 18.2L8.4 16.4L5.5 8.2Z" fill="#1456F0" fillOpacity="0.85" />
      </Svg>;
    case "mail263":
      return <Svg size={size}>
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#005BAC" />
        <text x="12" y="15" textAnchor="middle" fill="#FFFFFF" fontSize="8.2" fontWeight="800" fontFamily="sans-serif">263</text>
      </Svg>;
    default:
      return <Svg size={size}>
        <rect x="2.5" y="4.5" width="19" height="15" rx="3" fill="#06B6D4" fillOpacity="0.16" stroke="#94A3B8" strokeWidth="1.7" />
        <path d="M4.5 7.5L12 13L19.5 7.5" stroke="#06B6D4" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </Svg>;
  }
}
