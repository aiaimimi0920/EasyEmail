import { useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage, type Page } from "./api";
import type { ImapEndpoint, NormalAccount, NormalWrite } from "./normal-accounts";
import { openGoogleConsent } from "./google-oauth-return";

export function useNormalAccounts(view: "home" | "normal" | "compose" | null, authorizedId?: string) {
  const [page, setPage] = useState<Page<NormalAccount> | null>(null), [endpoints, setEndpoints] = useState<ImapEndpoint[] | null>(null);
  const [selected, setSelected] = useState<NormalAccount | null>(null), [newId, setNewId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [pending, setPending] = useState(false), [unconfirmed, setUnconfirmed] = useState(false);
  const operation = useRef<NormalWrite | null>(null), busy = useRef(false), generation = useRef(0);
  const consumedAuthorization = useRef<string | undefined>(undefined);
  const [directoryError, setDirectoryError] = useState(""), [reload, setReload] = useState(0);
  const [endpointError, setEndpointError] = useState("");
  useEffect(() => {
    if (!view || busy.current) return;
    const current = ++generation.current;
    setDirectoryError("");
    void api<Page<NormalAccount>>("/normal-accounts")
      .then(accounts => { if (current === generation.current) setPage(accounts); })
      .catch(failure => { if (current === generation.current) setDirectoryError(errorMessage(failure)); });
    if (view !== "compose") {
      setEndpointError("");
      void api<{ items: ImapEndpoint[] }>("/normal-accounts/endpoints")
        .then(servers => { if (current === generation.current) setEndpoints(servers.items); })
        .catch(failure => { if (current === generation.current) setEndpointError("接入方式读取失败：" + errorMessage(failure)); });
    }
    if (view === "normal" && authorizedId && consumedAuthorization.current !== authorizedId) {
      void api<{ account: NormalAccount }>(`/normal-accounts/${authorizedId}`)
        .then(authorized => {
          if (current !== generation.current || consumedAuthorization.current === authorizedId || busy.current || operation.current) return;
          consumedAuthorization.current = authorizedId; setSelected(authorized.account);
        }).catch(failure => { if (current === generation.current) setError(errorMessage(failure)); });
    }
    return () => { generation.current++; };
  }, [view, authorizedId, reload]);
  useEffect(() => () => { operation.current = null; }, []);
  async function refresh() {
    if (busy.current || operation.current) return;
    generation.current++; busy.current = true; setPending(true); setError(""); setDirectoryError(""); setEndpointError("");
    try {
      const [accounts, servers] = await Promise.allSettled([api<Page<NormalAccount>>("/normal-accounts"), api<{ items: ImapEndpoint[] }>("/normal-accounts/endpoints")]);
      if (accounts.status === "fulfilled") setPage(accounts.value); else setDirectoryError(errorMessage(accounts.reason));
      if (servers.status === "fulfilled") setEndpoints(servers.value.items); else setEndpointError("接入方式读取失败：" + errorMessage(servers.reason));
      if (selected) setSelected((await api<{ account: NormalAccount }>(`/normal-accounts/${selected.id}`)).account);
    } catch (failure) { setError(errorMessage(failure)); }
    finally { busy.current = false; setPending(false); }
  }
  const [connecting, setConnecting] = useState(false);
  async function write(next?: Omit<NormalWrite, "uncertain">, fromWizard = false) {
    if (busy.current || (operation.current && next)) return;
    if (next) { operation.current = { ...next, uncertain: false }; setConnecting(fromWizard); }
    const current = operation.current; if (!current) return;
    const owner = ++generation.current; busy.current = true; setPending(true); setError(""); setNotice("");
    try {
      const result = await api<{ account: NormalAccount; operation: { accountId: string; revision: number; deleted: boolean } }>(
        current.path, current.method, current.body, { "idempotency-key": current.key });
      // On replay, the latest account can be newer than the committed operation.
      if (!result?.account || current.path !== `/normal-accounts/${result.account.id}` || typeof result.account.deleted !== "boolean"
        || result.operation?.accountId !== result.account.id || result.operation.deleted !== (current.method === "DELETE")
        || !Number.isSafeInteger(result.operation.revision) || result.operation.revision - 1 !== current.body.expectedRevision
        || !Number.isSafeInteger(result.account.revision) || result.account.revision < result.operation.revision
        || (result.account.revision === result.operation.revision && result.account.deleted !== result.operation.deleted)) {
        throw new ApiError(502, "normal_account_storage_failed");
      }
      operation.current = null; setUnconfirmed(false);
      setSelected(result.account.deleted ? null : result.account); setNewId(crypto.randomUUID());
      setNotice(result.account.deleted ? "已移除平台账号与凭据，未操作服务器邮件" : "账号已保存");
      // Only the original wizard click may navigate. A recovered PUT leaves an explicit authorization button.
      if (fromWizard && next && owner === generation.current && result.account.authentication === "google-oauth2"
        && result.account.revision === 1 && !result.account.enabled && !result.account.credentialConfigured && !result.account.deleted) {
        try {
          const start = await api<{ authorizationUrl: string }>(current.path + "/oauth/google/start", "POST",
            { expectedRevision: result.account.revision }, { "idempotency-key": crypto.randomUUID() });
          if (owner === generation.current) openGoogleConsent(start.authorizationUrl);
        } catch (failure) { if (owner === generation.current) setError("地址已保存，请重新发起授权：" + errorMessage(failure)); }
      }
      try { setPage(await api<Page<NormalAccount>>("/normal-accounts")); }
      catch (failure) {
        setError("账号操作已完成，目录刷新失败：" + errorMessage(failure));
        setPage(old => {
          if (!old) return null;
          const rest = old.items.filter(row => row.id !== result.account.id);
          return { ...old, items: result.account.deleted ? rest : [result.account, ...rest] };
        });
      }
      return result.account;
    } catch (failure) {
      setError(errorMessage(failure));
      if (operation.current && !current.uncertain && failure instanceof ApiError && failure.status < 500 && ![408, 429].includes(failure.status)) {
        operation.current = null; setUnconfirmed(false);
      } else if (operation.current) { current.uncertain = true; setUnconfirmed(true); }
    } finally {
      if (!operation.current) setConnecting(false);
      busy.current = false; setPending(false);
    }
  }
  async function testConnection() {
    if (busy.current || operation.current || !selected) return;
    busy.current = true; setPending(true); setError(""); setNotice("");
    try {
      const result = await api<{ account: NormalAccount }>(`/normal-accounts/${selected.id}/test`, "POST", { expectedRevision: selected.revision });
      setSelected(result.account); setNotice("IMAP 认证与只读 INBOX 检查通过；本次检查未同步邮件");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { busy.current = false; setPending(false); }
  }
  async function more() {
    if (busy.current || operation.current || !page?.nextCursor) return;
    busy.current = true; setPending(true); setDirectoryError("");
    try { const next = await api<Page<NormalAccount>>(`/normal-accounts?cursor=${page.nextCursor}`); setPage({ ...next, items: [...page.items, ...next.items] }); }
    catch (failure) { setDirectoryError(errorMessage(failure)); }
    finally { busy.current = false; setPending(false); }
  }
  function choose(account: NormalAccount | null) {
    if (busy.current || operation.current) return false;
    setSelected(account); setNewId(crypto.randomUUID()); setError(""); setNotice("");
    if (authorizedId) consumedAuthorization.current = authorizedId;
    return true;
  }
  function replaceAccount(account: NormalAccount) {
    if (busy.current || operation.current) return;
    setSelected(account); setPage(previous => previous ? { ...previous, items: previous.items.map(row => row.id === account.id ? account : row) } : null);
  }
  return { page, endpoints, selected, newId, error: error || directoryError || endpointError, operationError: error,
    directoryError, endpointError, retryDirectory: () => setReload(n => n + 1),
    notice, pending, unconfirmed, refresh, write, more, testConnection, choose,
    replaceAccount, connecting,
    canChoose: () => !busy.current && !operation.current };
}
