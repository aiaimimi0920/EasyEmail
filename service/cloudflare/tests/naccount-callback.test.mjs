import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { test } from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const config = {
  mode: "naccount", issuer: "https://issuer.example.invalid", clientId: "synthetic-client",
  redirectUri: "http://127.0.0.1:8787/auth/callback",
};
const key = `naccount.transaction.${config.clientId}`;
const transaction = {
  ...config, state: "synthetic-state-0123456789", verifier: "v".repeat(64), createdAt: Date.now(),
};
const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../web/naccount-auth.ts", import.meta.url))],
  bundle: true, write: false, format: "iife", globalName: "Auth", platform: "browser",
});

function client(search = "", stored = transaction, currentId = "synthetic-owner") {
  const storage = new Map(stored ? [[key, JSON.stringify(stored)]] : []);
  const requests = [], redirects = [], cleaned = [];
  const context = vm.createContext({
    URL, URLSearchParams, Headers, AbortController, AbortSignal, TextEncoder, crypto: webcrypto, btoa,
    sessionStorage: {
      getItem: name => storage.get(name) ?? null,
      setItem: (name, value) => storage.set(name, value), removeItem: name => storage.delete(name),
    },
    window: {
      location: { pathname: search ? "/auth/callback" : "/", search, assign: url => redirects.push(url) },
      history: { state: null, replaceState: (_state, _title, url) => cleaned.push(url) },
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, json: async () => ({ user: { id: url.endsWith("/me") ? currentId : "synthetic-owner", username: "owner" } }) };
    },
  });
  vm.runInContext(bundle.outputFiles[0].text, context);
  return { auth: context.Auth, storage, requests, redirects, cleaned };
}

const callback = extra => `?${new URLSearchParams({
  code: "synthetic-code-0123456789", state: transaction.state, iss: config.issuer, ...extra,
})}`;

test("the session after NAccount exchange must still match its receipt, even with a stale server response", async () => {
  const c = client(callback(), transaction, "different-owner");
  await assert.rejects(c.auth.completeNaccountReturn(config), /session_user_changed/);
  assert.equal(c.requests.length, 2);
  assert.equal(c.requests[1].options.headers.get("x-expected-user"), "synthetic-owner");
});

test("authorization stays on issuer's official path with S256 and exact callback", async () => {
  const c = client();
  await c.auth.startNaccountLogin(config, "synthetic-owner");
  const url = new URL(c.redirects[0]);
  const stored = JSON.parse(c.storage.get(key));
  assert.equal(url.origin, config.issuer);
  assert.equal(url.pathname, "/oauth2/v1/authorize");
  assert.equal(url.searchParams.has("screen"), false);
  assert.equal(url.searchParams.get("redirect_uri"), config.redirectUri);
  assert.equal(url.searchParams.get("state"), stored.state);
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update(stored.verifier).digest("base64url"));
  assert.equal(stored.bindToUserId, "synthetic-owner");
  assert.equal(c.requests.length, 0);
});

test("callback rejects mismatched, expired and duplicate inputs without any exchange", async () => {
  const cases = [
    [callback({ state: "different-state-0123456789" })],
    [callback({ iss: "https://other.example.invalid" })],
    [callback({ unexpected: "value" })],
    [callback() + "&state=" + transaction.state],
    [callback() + "&locale=en&locale=zh"],
    [callback() + "&org=a&org=b"],
    [callback() + "&error=access_denied"],
    [callback(), { ...transaction, createdAt: Date.now() - 8 * 24 * 60 * 60_000 }],
    [callback(), { ...transaction, bindToUserId: "synthetic-owner", createdAt: Date.now() - 31 * 60_000 }],
    [callback(), { ...transaction, createdAt: Date.now() + 2 * 60_000 }],
    [callback(), { ...transaction, issuer: "https://other.example.invalid" }],
    [callback(), { ...transaction, redirectUri: "http://127.0.0.1:8788/auth/callback" }],
    [callback(), null],
  ];
  for (const [search, stored] of cases) {
    const c = client(search, stored === undefined ? transaction : stored);
    await assert.rejects(c.auth.completeNaccountReturn(config), /invalid_naccount_callback|naccount_login_expired/);
    assert.equal(c.requests.length, 0);
    assert.equal(c.storage.has(key), false);
    assert.deepEqual(c.cleaned, ["/"]);
  }
});

test("hosted metadata is ignored, consent stays scoped, callback is exchanged only once", async () => {
  const c = client(callback({ locale: "en", org: "untrusted-organization" }), {
    ...transaction, bindToUserId: "synthetic-owner",
  });
  const first = c.auth.completeNaccountReturn(config);
  assert.equal(c.auth.completeNaccountReturn(config), first);
  assert.equal((await first).id, "synthetic-owner");
  assert.equal(c.requests.length, 2);
  assert.deepEqual(JSON.parse(c.requests[0].options.body), {
    code: "synthetic-code-0123456789", codeVerifier: transaction.verifier,
    redirectUri: config.redirectUri, bindToUserId: "synthetic-owner", consent: true,
  });
  assert.equal(c.storage.has(key), false);
});

test("idle sign-in tab completing email MFA after 45 minutes succeeds on the first callback", async () => {
  const c = client(callback({ locale: "zh", org: "" }), {
    ...transaction,
    createdAt: Date.now() - 45 * 60_000,
  });
  const user = await c.auth.completeNaccountReturn(config);
  assert.equal(user.id, "synthetic-owner");
  assert.equal(c.requests.length, 2);
  assert.equal(c.storage.has(key), false);
});
