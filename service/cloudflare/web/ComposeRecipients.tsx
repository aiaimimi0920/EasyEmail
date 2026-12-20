import { Button, Input } from "@neuro/ui";
import { useState, type ReactNode } from "react";
import type { RecipientEditor } from "./compose-recipients";

export function ComposeRecipients({
  ids,
  value,
  disabled,
  onChange,
  contactTrigger,
}: {
  ids: string;
  value: RecipientEditor;
  disabled: boolean;
  onChange: (value: Partial<RecipientEditor>) => void;
  contactTrigger?: ReactNode;
}) {
  const [ccOpen, setCcOpen] = useState(false);
  const [bccOpen, setBccOpen] = useState(false);
  const showCc = ccOpen || Boolean(value.cc);
  const showBcc = bccOpen || Boolean(value.bcc);

  return (
    <div className="compose-recipients-rows">
      <div className="compose-hdr-row">
        <label className="compose-hdr-lbl" htmlFor={`${ids}-to`}>收件</label>
        <Input
          id={`${ids}-to`}
          aria-label="收件地址"
          className="compose-hdr-input"
          type="email"
          multiple
          value={value.to ?? ""}
          maxLength={12749}
          required
          disabled={disabled}
          placeholder="收件人，多个地址用逗号分隔"
          onChange={event => onChange({ to: event.target.value })}
        />
        <div className="compose-hdr-acts">
          <Button
            type="button"
            variant="quiet"
            compact
            className="compose-hdr-link"
            aria-pressed={showCc}
            disabled={disabled && !showCc}
            onClick={() => setCcOpen(old => !old)}
          >
            抄送
          </Button>
          <Button
            type="button"
            variant="quiet"
            compact
            className="compose-hdr-link"
            aria-pressed={showBcc}
            disabled={disabled && !showBcc}
            onClick={() => setBccOpen(old => !old)}
          >
            密送
          </Button>
          {contactTrigger}
        </div>
      </div>

      {showCc && (
        <div className="compose-hdr-row">
          <label className="compose-hdr-lbl" htmlFor={`${ids}-cc`}>抄送</label>
          <Input
            id={`${ids}-cc`}
            aria-label="抄送地址"
            className="compose-hdr-input"
            type="email"
            multiple
            value={value.cc ?? ""}
            maxLength={12749}
            disabled={disabled}
            placeholder="多个地址用逗号分隔"
            onChange={event => onChange({ cc: event.target.value })}
          />
        </div>
      )}

      {showBcc && (
        <div className="compose-hdr-row">
          <label className="compose-hdr-lbl" htmlFor={`${ids}-bcc`}>密送</label>
          <Input
            id={`${ids}-bcc`}
            aria-label="密送地址"
            className="compose-hdr-input"
            type="email"
            multiple
            value={value.bcc ?? ""}
            maxLength={12749}
            disabled={disabled}
            placeholder="多个地址用逗号分隔"
            onChange={event => onChange({ bcc: event.target.value })}
          />
        </div>
      )}
    </div>
  );
}
