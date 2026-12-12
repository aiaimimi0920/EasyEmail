import type { Env } from "./contracts";
import { HttpError } from "./http";
import { tokenHash } from "./security";
import { googleClient } from "./google-mail-client";
import { imapEndpoints } from "./normal-account-input";

export const GOOGLE_AUTHORIZATION = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
export const GOOGLE_PROFILE = "https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress";
export const GOOGLE_SCOPE = "https://mail.google.com/";
export async function googleConfig(env: Env) {
  const { clientId, clientSecret, revision } = await googleClient(env);
  let origin: URL;
  try { origin = new URL(env.APP_ORIGIN); } catch { throw new HttpError(503, "google_oauth_unavailable"); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.origin !== env.APP_ORIGIN || (origin.protocol !== "https:" && !(local && origin.protocol === "http:"))
    || typeof clientId !== "string" || !/^[a-zA-Z0-9._-]{1,256}\.apps\.googleusercontent\.com$/.test(clientId)
    || typeof clientSecret !== "string" || !/^[\x21-\x7e]{1,256}$/.test(clientSecret)) throw new HttpError(503, "google_oauth_unavailable");
  const redirectUri = origin.origin + "/oauth/google/callback";
  // Pre-v2 attempts/grants may include profile scopes. Never silently reuse those for Gmail-only access.
  return { clientId, clientSecret, redirectUri, revision,
    hash: await tokenHash(JSON.stringify(["google-oauth-v2", GOOGLE_SCOPE, clientId, clientSecret, redirectUri, revision])) };
}
export type GoogleConfig = Awaited<ReturnType<typeof googleConfig>>;
export async function connectableEndpoints(env: Env) {
  const rows = imapEndpoints(env);
  if (!rows.some(row => row.authentication === "google-oauth2")) return rows;
  try { await googleConfig(env); }
  catch (error) {
    if (!(error instanceof HttpError) || error.code !== "google_oauth_unavailable") throw error;
    return rows.filter(row => row.authentication !== "google-oauth2");
  }
  return rows;
}
export const base64url = (value: Uint8Array) => btoa(Array.from(value, byte => String.fromCharCode(byte)).join(""))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const randomOAuthValue = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const googleChallenge = async (verifier: string) => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
export async function googleAuthorizationUrl(config: GoogleConfig, state: string, verifier: string, email: string) {
  const url = new URL(GOOGLE_AUTHORIZATION);
  url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.redirectUri, response_type: "code",
    scope: GOOGLE_SCOPE, include_granted_scopes: "false", access_type: "offline", prompt: "consent", state, login_hint: email,
    code_challenge_method: "S256", code_challenge: await googleChallenge(verifier) }).toString();
  return url.href;
}
