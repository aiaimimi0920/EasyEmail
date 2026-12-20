import { MessageHeader } from './MessageHeader';
import { OtpBanner } from "./OtpBanner";
import { Disclosure } from '@neuro/ui';
import { useEffect, useState } from 'react';
import { normalMessagePath, type NormalMail } from "./normal-inbox";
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
export function NormalMessageContent({ message, disabled = false, reading = false, filingControl }: {
  message: NormalMail; disabled?: boolean; reading?: boolean; filingControl?: FilingDisclosure;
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
      <NormalReplyButton accountId={message.accountId} messageId={message.id} serverFolderId={message.serverFolderId}
        disabled={disabled || message.platformState.trashedAt !== null} />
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
