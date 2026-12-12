import { useLayoutEffect, useRef } from "react";
import { api, ApiError } from "./api";
import { useConfirmation } from "./Confirmation";

interface Destination {
  revision: number; analysisDestination: string | null; translationDestination: string | null;
}

// Read the destination immediately before prompting. A different message/draft cancels the lookup and prompt.
export function useMailTransfer(scope: readonly unknown[]) {
  const confirm = useConfirmation(scope);
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { current.current?.abort(); current.current = null; }, scope);
  return async (kind: "analysis" | "translation", description: string) => {
    if (current.current) return;
    const request = new AbortController();
    current.current = request;
    try {
      const { config } = await api<{ config: Destination }>("/ai/config", "GET", undefined, undefined, request.signal);
      if (request.signal.aborted) return;
      const destination = kind === "translation" ? config.translationDestination : config.analysisDestination;
      if (!destination) throw new ApiError(403, "ai_destination_unavailable");
      if (!await confirm(`将${description}发送至 ${destination}。自动脱敏可能遗漏个人信息，确认仅同意本次处理？`)
        || request.signal.aborted) return;
      return { destination, expectedRevision: config.revision, consentConfirmed: true };
    } catch (failure) {
      if (!request.signal.aborted) throw failure;
    } finally { if (current.current === request) current.current = null; }
  };
}
