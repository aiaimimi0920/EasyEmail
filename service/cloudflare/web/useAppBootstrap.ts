import { useEffect, useState } from "react";
import { api, ApiError, errorMessage, type User } from "./api";
import { completeGoogleReturn, discardGoogleReturn, hasGoogleReturn } from "./google-oauth-return";
import { completeNaccountReturn, discardNaccountReturn, hasNaccountReturn, isBindingNaccountReturn, type AuthConfig } from "./naccount-auth";
import { pinSession, sessionRetired } from "./session-transport";

export function useInputModality() {
  useEffect(() => {
    const onPointer = () => { document.documentElement.dataset.modality = "pointer"; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") document.documentElement.dataset.modality = "keyboard";
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
}

export function useAppBootstrap({
  loadAttempt,
  onUserLoaded,
  onGoogleAuthorized,
  onError,
}: {
  loadAttempt: number;
  onUserLoaded: (user: User) => void;
  onGoogleAuthorized: (scope?: string) => void;
  onError: (message: string) => void;
}) {
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const returningFromNaccount = hasNaccountReturn();
    Promise.allSettled([
      api<{ auth: AuthConfig }>("/auth/config"),
      returningFromNaccount ? Promise.reject(new ApiError(401, "pending_callback")) : api<{ user: User }>("/me"),
    ]).then(async ([configOutcome, meOutcome]) => {
      if (!active) return;
      if (configOutcome.status === "rejected") {
        onError(`无法加载登录配置：${errorMessage(configOutcome.reason)}`);
        return;
      }
      const resolvedAuth = configOutcome.value.auth;
      setAuthConfig(resolvedAuth);
      if (returningFromNaccount) {
        if (resolvedAuth.mode !== "naccount") {
          discardNaccountReturn();
          onError("当前环境未启用 NAccount 登录");
          return;
        }
        const bindingAttempt = isBindingNaccountReturn(resolvedAuth);
        try {
          const nextUser = await completeNaccountReturn(resolvedAuth);
          if (active) { onError(""); onUserLoaded(nextUser); }
        } catch (failure) {
          if (!active || sessionRetired()) return;
          try {
            const current = await api<{ user: User }>("/me");
            if (active) {
              pinSession(current.user?.id);
              onError(bindingAttempt ? errorMessage(failure) : "");
              onUserLoaded(current.user);
            }
          } catch (recovery) {
            if (!active) return;
            if (recovery instanceof ApiError && recovery.status === 401) {
              onError(errorMessage(failure));
            } else {
              onError(`${errorMessage(failure)}；${errorMessage(recovery)}`);
            }
          }
        }
        return;
      }
      if (meOutcome.status === "fulfilled") {
        const response = meOutcome.value;
        pinSession(response.user?.id);
        if (hasGoogleReturn()) {
          try {
            const result = await completeGoogleReturn(response.user.id);
            if (active) onGoogleAuthorized(result.account.scope);
          } catch (failure) { if (active) onError(errorMessage(failure)); }
        }
        // The user starts catalog reads; wait for any Google account changes first.
        if (active && !sessionRetired()) onUserLoaded(response.user);
      } else {
        const failure = meOutcome.reason;
        if (hasGoogleReturn()) {
          if (failure instanceof ApiError && failure.status === 401) {
            discardGoogleReturn();
            onError("授权会话已失效，请登录后重新发起 Google 授权");
          } else {
            setAuthConfig(null);
            onError("暂时无法核对登录状态，尚未提交 Google 授权。请保留此页面并重试。");
          }
        } else if (!(failure instanceof ApiError && failure.status === 401)) {
          onError(errorMessage(failure));
        }
      }
    }).catch(failure => { if (active) onError(errorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  return { authConfig, setAuthConfig, loading, setLoading };
}
