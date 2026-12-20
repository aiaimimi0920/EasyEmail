import { Button, Notice } from "@neuro/ui";
import { useLayoutEffect, useState } from "react";
import type { useNormalAccounts } from "./useNormalAccounts";

type Directory = ReturnType<typeof useNormalAccounts>;

// Keep both editors mounted. A platform reply must not replace an unfinished personal message, or vice versa.
export function useComposeIdentity(
  state: Directory,
  visible: boolean,
  locked: boolean,
  platformRequest?: string,
  personalRequest?: string,
) {
  const [platform, setPlatform] = useState<boolean | null>(null);
  useLayoutEffect(() => { if (platformRequest) setPlatform(true); }, [platformRequest]);
  useLayoutEffect(() => { if (personalRequest) setPlatform(false); }, [personalRequest]);
  const { page, selected } = state;
  useLayoutEffect(() => {
    if (!visible || locked || platform === true || selected || !page || page.nextCursor || state.directoryError) return;
    if (!page.items.length) setPlatform(true);
    else if (page.items.length === 1 && state.canChoose()) {
      const row = page.items[0];
      if (row && !state.pending && !state.unconfirmed && state.choose(row)) setPlatform(false);
    }
  }, [visible, locked, platform, selected, page, state.directoryError]);
  return { platform: platform === true, personal: visible && !platform && !!selected, setPlatform };
}

export function ComposeIdentityStatus({ state }: { state: Directory }) {
  const { page, selected, directoryError } = state;
  if (directoryError) {
    return (
      <div className="compose-status-strip">
        <Notice role="alert" tone="danger">
          发件邮箱读取失败：{directoryError}
          <Button variant="quiet" compact onClick={state.retryDirectory}>重试</Button>
        </Notice>
      </div>
    );
  }
  if (!page && !selected) {
    return <div className="compose-status-strip"><small role="status">正在读取发件邮箱…</small></div>;
  }
  return null;
}
