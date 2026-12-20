import { Button, Dialog, Notice } from "@neuro/ui";
import { useEffect, useState } from "react";
import { api, errorMessage, type Page } from "./api";
import { ExternalMailBindDialog } from "./ExternalMailBindDialog";
import { buildExternalProviders, type WorkBuddyAccountSummary } from "./external-mail-providers";
import type { SmtpEndpointInfo } from "./external-mail-smtp";
import type { ImapEndpoint, NormalAccount } from "./normal-accounts";

export function QuickExternalMailBind({
  open,
  userId,
  leaving,
  onClose,
  onChanged,
}: {
  open: boolean;
  userId: string;
  leaving: boolean;
  onClose: () => void;
  onChanged: (message: string, account?: NormalAccount) => void;
}) {
  const [accounts, setAccounts] = useState<NormalAccount[]>([]);
  const [endpoints, setEndpoints] = useState<ImapEndpoint[] | null>(null);
  const [smtpEndpoints, setSmtpEndpoints] = useState<SmtpEndpointInfo[]>([]);
  const [workbuddyAccounts, setWorkbuddyAccounts] = useState<WorkBuddyAccountSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open || leaving) return;
    const controller = new AbortController();
    const headers = { "x-expected-user": userId };
    setLoading(true);
    setError("");
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    Promise.allSettled([
      api<Page<NormalAccount>>("/normal-accounts?limit=100&includeSmtp=1", "GET", undefined, headers, signal),
      api<{ items: ImapEndpoint[] }>("/normal-accounts/endpoints", "GET", undefined, headers, signal),
      api<{ items: SmtpEndpointInfo[] }>("/normal-accounts/smtp-endpoints", "GET", undefined, headers, signal),
      api<{ items: WorkBuddyAccountSummary[] }>("/workbuddy/accounts", "GET", undefined, headers, signal),
    ]).then(([accountsRes, endpointsRes, smtpRes, workbuddyRes]) => {
      if (controller.signal.aborted) return;
      if (accountsRes.status === "fulfilled") setAccounts(accountsRes.value.items);
      if (endpointsRes.status === "fulfilled") setEndpoints(endpointsRes.value.items);
      else setError(`读取外部邮箱服务商失败：${errorMessage(endpointsRes.reason)}`);
      if (smtpRes.status === "fulfilled") setSmtpEndpoints(smtpRes.value.items);
      else setSmtpEndpoints([]);
      if (workbuddyRes.status === "fulfilled") setWorkbuddyAccounts(workbuddyRes.value.items);
      else setWorkbuddyAccounts([]);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [open, userId, leaving, attempt]);

  if (!open) return null;

  if (loading && !endpoints) {
    return (
      <Dialog title="绑定外部邮箱" closeLabel="关闭" open onOpenChange={next => { if (!next) onClose(); }}>
        <Notice role="status" tone="info">加载外部邮箱服务商…</Notice>
      </Dialog>
    );
  }

  if (error && !endpoints) {
    return (
      <Dialog title="绑定外部邮箱" closeLabel="关闭" open onOpenChange={next => { if (!next) onClose(); }}>
        <div className="gw-key-dialog-body">
          <Notice role="alert" tone="danger">{error}</Notice>
          <footer className="gw-modal-footer">
            <Button type="button" variant="secondary" compact onClick={onClose}>关闭</Button>
            <Button type="button" variant="primary" compact onClick={() => setAttempt(v => v + 1)}>重试</Button>
          </footer>
        </div>
      </Dialog>
    );
  }

  const providers = buildExternalProviders(endpoints, accounts, workbuddyAccounts);
  const firstAvailableId = providers.find(item => item.endpoint || item.protocol === "workbuddy")?.id ?? providers[0]!.id;

  return (
    <ExternalMailBindDialog
      providers={providers}
      initialProviderId={firstAvailableId}
      accounts={accounts}
      smtpEndpoints={smtpEndpoints}
      userId={userId}
      leaving={leaving}
      onClose={onClose}
      onBound={(account, msg) => onChanged(msg, account)}
      onWorkBuddyBound={(_, msg) => onChanged(msg)}
    />
  );
}
