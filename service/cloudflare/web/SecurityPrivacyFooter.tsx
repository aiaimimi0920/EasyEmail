import { Button, Dialog } from "@neuro/ui";
import { useState } from "react";
import { MailDataControls } from "./MailDataControls";

export function SecurityPrivacyFooter({
  userId,
  leaving,
}: {
  userId: string;
  leaving: boolean;
}) {
  const [open, setOpen] = useState(false);

  return <>
    <footer className="security-privacy-footer" aria-label="法律与隐私入口">
      <a href="/about" target="_blank" rel="noopener noreferrer">产品介绍</a>
      <a href="/privacy#removal" target="_blank" rel="noopener noreferrer">隐私政策</a>
      <a href="/terms" target="_blank" rel="noopener noreferrer">服务条款</a>
      <Button
        type="button"
        variant="quiet"
        compact
        disabled={leaving}
        className="security-privacy-trigger"
        onClick={() => setOpen(true)}
      >
        数据与隐私
      </Button>
    </footer>

    <Dialog
      title="数据与隐私"
      closeLabel="关闭"
      open={open}
      onOpenChange={setOpen}
      className="mail-data-dialog"
    >
      {open && <MailDataControls userId={userId} leaving={leaving} embedded />}
    </Dialog>
  </>;
}
