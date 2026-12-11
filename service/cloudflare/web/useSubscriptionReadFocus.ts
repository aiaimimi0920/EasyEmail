import { useEffect, useRef } from "react";

// Keep focus local to an explicit subscription read, never to a later selection.
export function useSubscriptionReadFocus(pending: boolean, error: string, visible: boolean, itemSelector: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const request = useRef<{ trigger: HTMLButtonElement; index: number } | null>(null);
  useEffect(() => {
    if (!visible) { request.current = null; return; }
    if (pending || !request.current) return;
    const { trigger, index } = request.current; request.current = null;
    const container = containerRef.current;
    if (!container || (document.activeElement !== document.body && document.activeElement !== trigger)) return;
    const target = error
      ? (trigger.isConnected && !trigger.disabled ? trigger : container.querySelector<HTMLButtonElement>("[data-subscription-retry]"))
      : container.querySelectorAll<HTMLButtonElement>(itemSelector)[index];
    (target ?? container).focus();
  }, [pending, error, visible, itemSelector]);
  function read(trigger: HTMLButtonElement, index: number, start: () => void) {
    request.current = { trigger, index }; start();
  }
  return { containerRef, read };
}
