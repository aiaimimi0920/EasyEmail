import { dateText } from './api';

export function SenderMark({ sender }: { sender: string }) {
  const first = sender.match(/[\p{L}\p{N}]/u)?.[0] ?? '@';
  return <span className="sender-mark" data-tint={first.codePointAt(0)! % 4} aria-hidden="true">{first.toUpperCase()}</span>;
}

export function MessageHeader({ subject, sender, recipient, receivedAt }: {
  subject: string; sender: string; recipient: string; receivedAt: number | null;
}) {
  return <header className="letter-header">
    <h3>{subject || '（无主题）'}</h3>
    <div className="letter-byline">
      <SenderMark sender={sender} />
      <div><strong><bdi>{sender}</bdi></strong><small>收件人：<bdi>{recipient}</bdi></small></div>
      <small>{dateText(receivedAt)}</small>
    </div>
  </header>;
}
