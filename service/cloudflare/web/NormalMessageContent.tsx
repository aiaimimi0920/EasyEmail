import { MessageHeader } from './MessageHeader';
import { OtpBanner } from "./OtpBanner";
import { Button, Disclosure } from '@neuro/ui';
import { useEffect, useState } from 'react';
import { normalMessagePath, type NormalMail } from "./normal-inbox";
import type { AgentDispatchPrefill } from "./agent-hub-model";
import { NormalCachedMessage } from "./NormalCachedMessage";
import { NormalMessageActions } from "./NormalMessageActions";
import { MessageLabels } from "./MessageLabels";
import { MessageFolder } from "./MessageFolder";
import { useNormalOrganization } from "./NormalOrganization";
import type { TaxonomyController } from "./labels-api";
import { NormalReplyButton } from "./NormalReply";
import { NormalRemoteFlagActions } from "./NormalRemoteFlagActions";
import { NormalRemoteMutationActions } from "./NormalRemoteMutationActions";
import { useNormalMutationRecord } from "./useNormalMutationRecord";

export type FilingDisclosure = { open: boolean; onOpenChange: (open: boolean) => void };
export function NormalMessageContent({ message, disabled = false, reading = false, filingControl, onForwardToAgent }: {
  message: NormalMail; disabled?: boolean; reading?: boolean; filingControl?: FilingDisclosure;
  onForwardToAgent?: (prefill: AgentDispatchPrefill) => void;
}) {
  const path = normalMessagePath(message);
  const mutation = useNormalMutationRecord(message);
  const [serverOpen, setServerOpen] = useState(false);
  useEffect(() => {
    if (mutation.error || mutation.operation) setServerOpen(true);
  }, [mutation.error, mutation.operation]);
  const action = useNormalOrganization(), controller: TaxonomyController = { locked: disabled || action.locked, revision: action.revision,
    submit: (ids, patch) => action.submit(message.accountId, ids, patch, message.serverFolderId) };
  const server = <>
    <small>UID {message.uid}{message.serverFolderId ? ` · ${message.serverFolderName || "服务器文件夹"}` : ""}</small>
    <NormalRemoteFlagActions key={`${path}:remote`} message={message} disabled={disabled || mutation.locked} onRecord={setServerOpen} />
    <NormalRemoteMutationActions key={`${path}:${message.epochId}:${message.accountRevision}:mutation`} message={message} record={mutation} disabled={disabled} />
  </>;
  const filing = <>
    <MessageLabels key={`labels:${path}`} path={path} id={message.id} controller={controller} />
    <MessageFolder key={`folder:${path}`} path={path} id={message.id} controller={controller} />
  </>;
  return <section aria-label="普通邮件详情"><MessageHeader {...message} />
    <div className="letter-actions row">
      <div className="letter-primary-actions">
        <NormalReplyButton accountId={message.accountId} messageId={message.id} serverFolderId={message.serverFolderId}
          disabled={disabled || message.platformState.trashedAt !== null} />
        {onForwardToAgent && (
          <Button
            type="button"
            variant="secondary"
            compact
            wrap
            disabled={disabled}
            onClick={() => {
              const body = message.textBody?.trim()
                || message.htmlBody?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
                || "";
              onForwardToAgent({
                subject: `转交处理：${message.subject || "邮件"}`,
                text: `请处理以下来信并回复结果：\n\n发件人：${message.sender}\n主题：${message.subject || "（无主题）"}\n\n${body}`.slice(0, 5800),
              });
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8V4H8M4 10h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM9 15h.01M15 15h.01" /></svg>
            转给 Agent
          </Button>
        )}
      </div>
      <NormalMessageActions message={message} disabled={disabled} />
    </div>
    <OtpBanner code={message.otpCode} />
    <NormalCachedMessage path={path} message={message} />
    {reading ? <>
      <Disclosure title="标签与文件夹" {...filingControl}>{filing}</Disclosure>
      <Disclosure title="服务器操作" open={serverOpen} onOpenChange={setServerOpen}>{server}</Disclosure>
    </> : <>{filing}{server}</>}
  </section>;
}
