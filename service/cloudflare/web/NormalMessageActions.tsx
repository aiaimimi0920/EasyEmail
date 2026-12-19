import { useConfirmation } from "./Confirmation";
import { Button } from '@neuro/ui';
import type { NormalMailSummary } from "./normal-inbox";
import { useNormalOrganization } from "./NormalOrganization";

export function NormalMessageActions({ message, disabled = false }: { message: NormalMailSummary; disabled?: boolean }) {
  const action = useNormalOrganization(), state = message.platformState, locked = disabled || action.locked;
  const submit = (patch: Parameters<typeof action.submit>[2]) => action.submit(message.accountId, [message.id], patch, message.serverFolderId);
  const confirm = useConfirmation([message, locked]);
  return <section aria-label="普通邮件整理"><div className="row platform-actions letter-icon-actions">
    <Button disabled={locked} onClick={() => void submit({ isRead: !state.isRead })} variant="quiet" compact className="inbox-icon-btn"
      aria-label={state.isRead ? "标为未读" : "标为已读"} title={state.isRead ? "标为未读" : "标为已读"}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16v12H4zM4 7l8 6 8-6" /></svg>
    </Button>
    <Button disabled={locked} onClick={() => void submit({ starred: !state.starred })} variant="quiet" compact className="inbox-icon-btn"
      aria-label={state.starred ? "取消星标" : "加星标"} title={state.starred ? "取消星标" : "加星标"} aria-pressed={state.starred}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" /></svg>
    </Button>
    <Button disabled={locked} onClick={() => void submit({ archived: !state.archived })} variant="quiet" compact className="inbox-icon-btn"
      aria-label={state.archived ? "移回收件箱" : "归档"} title={state.archived ? "移回收件箱" : "归档"}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18v4H3zM5 10v10h14V10M10 14h4" /></svg>
    </Button>
    <Button variant="quiet" compact className={`inbox-icon-btn${state.trashedAt === null ? " inbox-icon-danger" : ""}`} disabled={locked}
      aria-label={state.trashedAt === null ? "移到平台回收站" : "恢复平台邮件"} title={state.trashedAt === null ? "移到回收站" : "恢复邮件"}
      onClick={async () => {
        if (state.trashedAt !== null || (await confirm("移到平台回收站？不会删除服务器上的邮件。"))) {
          void submit({ trashed: state.trashedAt === null });
        }
      }}>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={state.trashedAt === null ? "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" : "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"} /></svg>
    </Button>
  </div></section>;
}
