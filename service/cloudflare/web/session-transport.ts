export class ApiError extends Error {
  constructor(public status: number, code: string) { super(code); }
}

// A document can host at most one authenticated workspace. Callbacks from an
// unmounted workspace must never inherit a later login, even after an await.
const lifetime = new AbortController();
let owner: string | undefined;
let failure: "changed" | "expired" | undefined;
const listeners = new Set<() => void>();
export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const sessionFailure = () => failure;
export const sessionRetired = () => lifetime.signal.aborted;
export const retireSession = () => lifetime.abort();

function invalidate(reason: NonNullable<typeof failure>) {
  if (!sessionRetired()) {
    failure = reason;
    retireSession();
    for (const listener of listeners) listener();
  }
}

export function pinSession(id: unknown) {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || (owner && owner !== id)) {
    invalidate("changed");
    throw new ApiError(409, "session_user_changed");
  }
  lifetime.signal.throwIfAborted();
  owner = id;
}

const signIn = new Set(["/auth/login", "/auth/register", "/auth/naccount/complete"]);
const signOut = new Set(["/auth/logout", "/account/password", "/account/revoke-credentials"]);
const channelName = "neuromail-session";
let channel: BroadcastChannel | undefined;

export async function sessionFetch(path: string, init: RequestInit = {}, fallback = "request_failed") {
  const login = signIn.has(path);
  const headers = new Headers(init.headers);
  const expected = login ? undefined : owner;
  if (expected) {
    if (headers.has("x-expected-user") && headers.get("x-expected-user") !== expected)
      throw new ApiError(409, "session_user_changed");
    headers.set("x-expected-user", expected);
  }
  const signal = login ? init.signal ?? undefined : init.signal
    ? AbortSignal.any([lifetime.signal, init.signal]) : lifetime.signal;
  const changesCookie = init.method === "POST" && (login || signOut.has(path)
    || path === `/admin/users/${owner}/revoke-credentials`);
  const send = async () => {
    signal?.throwIfAborted();
    const response = await fetch(`/api/v1${path}`, {
      ...init, headers, signal, credentials: "same-origin", redirect: "error", cache: "no-store",
    });
    if (!response.ok) {
      let code = fallback;
      try {
        const value = await response.json();
        if (typeof value?.error?.code === "string" && value.error.code) code = value.error.code;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (expected && response.status === 401 && code === "unauthorized") invalidate("expired");
      if (expected && response.status === 409 && code === "session_user_changed") invalidate("changed");
      throw new ApiError(response.status, code);
    }
    if (changesCookie) channel?.postMessage("recheck");
    return response;
  };
  // Serialize Set-Cookie responses across cooperating tabs. The server-side
  // owner check is mandatory regardless of Web Locks / broadcast availability.
  if (changesCookie && typeof navigator !== "undefined" && navigator.locks)
    return navigator.locks.request(channelName, { signal }, send);
  return send();
}

export function watchSession() {
  let last = -Infinity;
  function check(force: boolean) {
    if (!owner || sessionRetired() || (!force && performance.now() - last < 2000)) return;
    last = performance.now();
    // Only the authenticated server can invalidate the workspace. Offline,
    // throttled or unavailable responses do not prove a change of identity.
    void sessionFetch("/me", { signal: AbortSignal.timeout(10000) })
      .then(response => response.body?.cancel()).catch(() => {});
  }
  const resume = () => { if (!document.hidden) check(false); };
  const restore = (event: PageTransitionEvent) => { if (event.persisted) check(true); };
  if (typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = event => { if (event.data === "recheck") check(true); };
  }
  window.addEventListener("focus", resume);
  window.addEventListener("pageshow", restore);
  document.addEventListener("visibilitychange", resume);
  return () => {
    channel?.close();
    channel = undefined;
    window.removeEventListener("focus", resume);
    window.removeEventListener("pageshow", restore);
    document.removeEventListener("visibilitychange", resume);
  };
}
