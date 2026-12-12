import type { Env } from "./contracts";
import type { GoogleAccount, GoogleTarget } from "./google-oauth-target";
import { HttpError } from "./http";
import { imapEndpoint, imapEndpoints, legacyGmail } from "./normal-account-input";

// A migration is an explicit OAuth start on an existing Gmail mailbox, never a PUT of a new credential.
export async function googleDestination(env: Env, account: GoogleAccount, target: GoogleTarget) {
  const current = await imapEndpoint(env, account.endpoint_id);
  if (current.hash !== account.endpoint_hash || account.username !== account.email_address)
    throw new HttpError(409, "google_oauth_account_mismatch");
  if (account.authentication === "google-oauth2" && current.authentication === "google-oauth2") return current;
  if (target.scope === "normal" && account.authentication === "password" && legacyGmail(current) && current.port === 993) {
    const next = imapEndpoints(env).find(row => row.authentication === "google-oauth2");
    if (next) return imapEndpoint(env, next.id);
  }
  throw new HttpError(409, "google_oauth_account_mismatch");
}
