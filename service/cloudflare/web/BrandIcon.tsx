export function BrandIcon({ size = 22 }: { size?: number }) {
  return (
    <span className="brand-icon" aria-hidden="true">
      <svg viewBox="0 0 28 28" width={size} height={size} fill="none">
        <rect x="1" y="3.5" width="26" height="21" rx="5" fill="var(--n-success)" />
        <path d="M2 22.5 14 13l12 9.5q-1 2-4 2H6q-3 0-4-2Z" fill="var(--n-on-primary)" opacity=".2" />
        <path d="M4.5 8.5 14 16l9.5-7.5" stroke="var(--n-on-primary)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
