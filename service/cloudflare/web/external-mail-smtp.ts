import { useCallback, useEffect, useState } from "react";
import {
  detectMailProviderPreset,
  listMailProviderPresets,
  normalizeProviderAppSecret,
} from "../../base/src/domain/mail-provider-presets";
import { api } from "./api";
import type { NormalAccount } from "./normal-accounts";

export interface SmtpEndpointInfo {
  id: string;
  label: string;
  hostname: string;
  port: 465 | 587;
  security?: "tls" | "starttls";
  authentication?: "password" | "google-oauth2";
}

export interface SmtpConfigState {
  revision: number;
  accountRevision: number;
  endpointId: string;
  username: string;
  credentialConfigured: boolean;
  enabled: boolean;
  current: boolean;
}

const PRESETS = listMailProviderPresets(true);

export function isAccountSmtpReady(account: NormalAccount): boolean {
  return Boolean(
    !account.deleted
    && account.enabled
    && account.smtp?.enabled
    && account.smtp.current
    && account.smtp.credentialConfigured,
  );
}

export function compatibleSmtpEndpoints(
  isOAuth: boolean,
  endpoints: readonly SmtpEndpointInfo[],
): SmtpEndpointInfo[] {
  return endpoints.filter(ep => (ep.authentication === "google-oauth2") === isOAuth);
}

export function matchPairedSmtpEndpoint(
  endpoints: readonly SmtpEndpointInfo[],
  imapEndpointId: string,
  emailAddress: string,
  isOAuth: boolean,
  imapHostname?: string,
): SmtpEndpointInfo | null {
  const compatible = compatibleSmtpEndpoints(isOAuth, endpoints);
  if (!compatible.length) return null;
  const exact = compatible.find(ep => ep.id === imapEndpointId);
  if (exact) return exact;
  if (isOAuth) {
    return compatible.find(ep => ep.hostname === "smtp.gmail.com") ?? compatible[0] ?? null;
  }
  const cleanEmail = emailAddress.trim().toLowerCase();
  if (imapHostname === "imap.gmail.com" || cleanEmail.endsWith("@gmail.com") || cleanEmail.endsWith("@googlemail.com")) {
    const gmail = compatible.find(ep => ep.hostname === "smtp.gmail.com" && ep.port === 465);
    if (gmail) return gmail;
  }
  if (imapHostname) {
    const sameHost = compatible.find(ep => ep.hostname === imapHostname);
    if (sameHost) return sameHost;
    const byImapPreset = PRESETS.find(p => p.defaultImapHost === imapHostname);
    if (byImapPreset) {
      const hit = compatible.find(ep => ep.hostname === byImapPreset.defaultSmtpHost);
      if (hit) return hit;
    }
    const imapBase = imapHostname.replace(/^(?:imaps?|imappro|imaphz|mail)\./, "");
    if (imapBase !== imapHostname && imapBase.includes(".")) {
      const byBase = compatible.find(ep => {
        const smtpBase = ep.hostname.replace(/^(?:smtps?|smtppro|smtphz|mail)\./, "");
        return smtpBase !== ep.hostname && smtpBase === imapBase;
      });
      if (byBase) return byBase;
    }
  }
  if (cleanEmail.includes("@")) {
    const detected = detectMailProviderPreset(cleanEmail);
    if (detected) {
      const byEmail = compatible.find(ep => ep.hostname === detected.defaultSmtpHost);
      if (byEmail) return byEmail;
    }
  }
  return null;
}

export function matchSmtpEndpointForAccount(
  account: Pick<NormalAccount, "endpointId" | "emailAddress" | "authentication">,
  endpoints: readonly SmtpEndpointInfo[],
  imapHostname?: string,
): SmtpEndpointInfo | null {
  return matchPairedSmtpEndpoint(
    endpoints,
    account.endpointId,
    account.emailAddress,
    account.authentication === "google-oauth2",
    imapHostname,
  );
}

export async function enableAccountSmtp({
  userId,
  account,
  endpoint,
  password,
  reuseAccountCredential = false,
  idempotencyKey,
}: {
  userId?: string;
  account: Pick<NormalAccount, "id" | "revision" | "emailAddress" | "username" | "authentication" | "smtp">;
  endpoint: Pick<SmtpEndpointInfo, "id" | "hostname">;
  password?: string;
  reuseAccountCredential?: boolean;
  idempotencyKey?: string;
}): Promise<SmtpConfigState> {
  const headers: Record<string, string> = userId ? { "x-expected-user": userId } : {};
  let smtpRevision = account.smtp?.revision;
  if (smtpRevision === undefined) {
    const current = await api<{ smtp: SmtpConfigState }>(
      `/normal-accounts/${account.id}/smtp`,
      "GET",
      undefined,
      headers,
    );
    smtpRevision = current.smtp.revision;
  }
  const oauth = account.authentication === "google-oauth2";
  const isGmailPass = !oauth && endpoint.hostname === "smtp.gmail.com";
  const username = oauth || isGmailPass ? account.emailAddress : (account.username || account.emailAddress);
  const normalizedPassword = password?.trim()
    ? (isGmailPass ? normalizeProviderAppSecret("gmail", password.trim()) : password.trim())
    : undefined;
  const body: Record<string, unknown> = {
    expectedRevision: account.revision,
    smtpRevision,
    endpointId: endpoint.id,
    username,
    enabled: true,
    ...(normalizedPassword
      ? { password: normalizedPassword }
      : (!oauth && reuseAccountCredential ? { reuseAccountCredential: true } : {})),
  };
  const saved = await api<{ smtp: SmtpConfigState }>(
    `/normal-accounts/${account.id}/smtp`,
    "PUT",
    body,
    { ...headers, "idempotency-key": idempotencyKey ?? crypto.randomUUID() },
  );
  return saved.smtp;
}

export function useSmtpEndpoints(userId: string | undefined, active = true) {
  const [smtpEndpoints, setSmtpEndpoints] = useState<SmtpEndpointInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => setReloadTick(v => v + 1), []);

  useEffect(() => {
    if (!userId || !active) {
      if (!userId) setSmtpEndpoints([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    api<{ items: SmtpEndpointInfo[] }>(
      "/normal-accounts/smtp-endpoints",
      "GET",
      undefined,
      { "x-expected-user": userId },
      controller.signal,
    )
      .then(res => {
        if (!controller.signal.aborted) setSmtpEndpoints(res.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSmtpEndpoints([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [userId, active, reloadTick]);

  return { smtpEndpoints, loading, reload };
}
