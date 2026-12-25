// The same folded envelope appears at sign-in, during setup and in the empty reader.
export function MailArtwork() {
  return <svg className="mail-art" viewBox="0 0 320 158" fill="none" aria-hidden="true">
    <path d="M6 119c49 6 85-26 66-44-16-16-40 21 2 29 58 11 101-54 169-54 33 0 33 31 12 28-26-4-12-46 42-54"
      stroke="var(--n-muted)" strokeOpacity=".6" strokeDasharray="4 6" strokeLinecap="round" strokeWidth="1.5" />
    <circle cx="6" cy="119" r="4" fill="var(--n-info)" />
    <path d="m286 17 22 5-17 14 1-10Z" fill="var(--n-signal)" />
    <g transform="rotate(-9 160 80)" strokeLinejoin="round">
      <path d="m99 66 56-43q6-5 12 0l56 43v68H99Z" fill="var(--n-success)" />
      <path d="m101 67 55-40q5-4 10 0l55 40-60 46Z" fill="var(--n-on-primary)" opacity=".74" />
      <g transform="rotate(15 160 75)">
        <rect x="114" y="23" width="93" height="90" rx="6" fill="var(--n-text)" />
        <rect x="126" y="34" width="14" height="14" rx="4" fill="var(--n-success)" />
        <path d="m129 40 4 3 4-3" stroke="var(--n-on-primary)" strokeWidth="1.5" />
        <path d="M148 41h28m-48 18h64m-64 10h52m-52 10h30" stroke="var(--n-muted)" strokeWidth="4" strokeLinecap="round" />
      </g>
      <path d="m99 66 62 43 62-43v65q0 7-7 7H106q-7 0-7-7Z" fill="var(--n-success)" />
      <path d="m99 66 62 43-60 27q-2-2-2-5Z" fill="var(--n-on-primary)" opacity=".15" />
      <path d="m100 135 55-35q6-4 12 0l55 35q-2 3-6 3H106q-4 0-6-3Z" fill="color-mix(in srgb, var(--n-success) 72%, var(--n-on-primary))" />
    </g>
    <g stroke="var(--n-info)" strokeWidth="2" strokeLinecap="round">
      <path d="M83 31v12m-6-6h12m161 73v9m-4.5-4.5h9" />
      <circle cx="269" cy="84" r="3" /><circle cx="65" cy="136" r="2" />
    </g>
  </svg>;
}
