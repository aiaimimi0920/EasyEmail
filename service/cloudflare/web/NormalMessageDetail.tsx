import { Button, Notice } from '@neuro/ui';
import { useEffect, useState } from "react";
import { api, errorMessage } from "./api";
import { normalMessagePath, type NormalMail, type NormalMailSummary } from "./normal-inbox";
import { NormalMessageContent, type FilingDisclosure } from "./NormalMessageContent";
import { useNormalOrganization } from "./NormalOrganization";
import { useNormalRemoteFlags } from "./NormalRemoteFlags";
import type { AgentDispatchPrefill } from "./agent-hub-model";

export function NormalMessageDetail({ accountId, id, serverFolderId, serverFolderName, filingControl, onForwardToAgent }:
  Pick<NormalMailSummary, "accountId" | "id" | "serverFolderId" | "serverFolderName"> & {
    filingControl?: FilingDisclosure;
    onForwardToAgent?: (prefill: AgentDispatchPrefill) => void;
  }) {
  const [message, setMessage] = useState<NormalMail | null>(null), [error, setError] = useState("");
  const [readAttempt, setReadAttempt] = useState(0);
  const action = useNormalOrganization(), remoteFlags = useNormalRemoteFlags();
  const path = normalMessagePath({ accountId, id, serverFolderId });
  useEffect(() => {
    setMessage(null); setError("");
    const controller = new AbortController();
    api<{ message: NormalMail }>(path, "GET", undefined, undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setMessage({ ...value.message, serverFolderId, serverFolderName }); })
      .catch(failure => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [path, serverFolderId, serverFolderName, action.revision, remoteFlags.revision, readAttempt]);
  return <article>{error && <>
    <Notice role="alert" tone="danger">{error}</Notice>
    <Button type="button" variant="quiet" onClick={() => setReadAttempt(value => value + 1)} wrap>重新读取邮件</Button>
  </>}{!message && !error && <Notice role="status" tone="info">读取邮件…</Notice>}
    {message && <NormalMessageContent message={message} reading filingControl={filingControl} onForwardToAgent={onForwardToAgent} />}</article>;
}
