// Derive a local monogram only. Rendering an inbox never contacts an avatar service.
export function SenderMark({ name, unread = false }: { name: string; unread?: boolean }) {
  const initial = name.codePointAt(0) ?? 63;
  return (
    <span className="sender-mark" data-ink={initial % 3} aria-hidden="true">
      {String.fromCodePoint(initial).toUpperCase()}
      {unread && <span className="conv-unread-dot" />}
    </span>
  );
}
