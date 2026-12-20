export function BrandIcon({ size = 22 }: { size?: number }) {
  return (
    <span className="brand-icon" aria-hidden="true">
      <svg viewBox="0 0 28 28" width={size} height={size} fill="none">
        <rect x="2" y="4.5" width="24" height="19" rx="5" fill="var(--n-signal)" />
        <path
          d="M5.5 8.5 14 15.2 22.5 8.5"
          stroke="var(--n-on-primary, #0a0d08)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6.5 19.5 10.6 14.8M21.5 19.5 17.4 14.8"
          stroke="var(--n-on-primary, #0a0d08)"
          strokeOpacity="0.48"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
