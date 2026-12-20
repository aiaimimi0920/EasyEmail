import { Button, Checkbox } from "@neuro/ui";
import type { ExternalProviderPanelSpec } from "./external-mail-provider-specs";
import { endpointShortLabel, type ExternalMailProvider } from "./external-mail-providers";
import type { SmtpEndpointInfo } from "./external-mail-smtp";
import type { ImapEndpoint } from "./normal-accounts";

export function ExternalMailModeBars({
  provider,
  activeEndpoint,
  usePassword,
  savedAccount,
  locked,
  onUsePasswordChange,
  onSelectEndpointId,
}: {
  provider: ExternalMailProvider;
  activeEndpoint: ImapEndpoint;
  usePassword: boolean;
  savedAccount: boolean;
  locked: boolean;
  onUsePasswordChange: (next: boolean) => void;
  onSelectEndpointId: (endpointId: string) => void;
}) {
  const showGoogleMode = provider.id === "google-official" && Boolean(provider.fallbackEndpoint) && !savedAccount;
  const showVariantNodes = provider.id !== "google-official" && provider.variantEndpoints.length > 1;
  return (
    <>
      {showGoogleMode && (
        <div className="ext-inline-bar">
          <span className="ext-inline-bar-prefix">方式</span>
          <div className="ext-inline-mode-bar" role="group" aria-label="Google 认证方式">
            <Button
              type="button"
              variant="quiet"
              compact
              disabled={locked}
              aria-pressed={!usePassword}
              className="ext-inline-mode-btn"
              onClick={() => onUsePasswordChange(false)}
            >
              OAuth 2.0
            </Button>
            <Button
              type="button"
              variant="quiet"
              compact
              disabled={locked}
              aria-pressed={usePassword}
              className="ext-inline-mode-btn"
              onClick={() => onUsePasswordChange(true)}
            >
              应用专用密码
            </Button>
          </div>
        </div>
      )}

      {showVariantNodes && (
        <div className="ext-inline-bar">
          <span className="ext-inline-bar-prefix">节点</span>
          <div className="ext-inline-mode-bar" role="group" aria-label="服务器节点">
            {provider.variantEndpoints.map(ep => (
              <Button
                key={ep.id}
                type="button"
                variant="quiet"
                compact
                disabled={locked}
                aria-pressed={activeEndpoint.id === ep.id}
                className="ext-inline-mode-btn"
                onClick={() => onSelectEndpointId(ep.id)}
              >
                {endpointShortLabel(ep)}
              </Button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function ExternalMailServerStrip({
  activeEndpoint,
  matchedSmtp,
  spec,
  enableSmtp,
  locked,
  onEnableSmtpChange,
}: {
  activeEndpoint: ImapEndpoint;
  matchedSmtp: SmtpEndpointInfo | null;
  spec: ExternalProviderPanelSpec;
  enableSmtp: boolean;
  locked: boolean;
  onEnableSmtpChange: (next: boolean) => void;
}) {
  return (
    <>
      <div className="ext-server-strip">
        <span>IMAP</span>
        <code>{activeEndpoint.hostname}:{activeEndpoint.port}</code>
        <span className="ext-server-meta">
          {(activeEndpoint.security ?? "tls").toUpperCase()}
          {spec.protocolTag ? ` · ${spec.protocolTag}` : ""}
        </span>
        {matchedSmtp && enableSmtp && (
          <>
            <span>· SMTP</span>
            <code>{matchedSmtp.hostname}:{matchedSmtp.port}</code>
          </>
        )}
        {spec.consoleUrl && spec.consoleLabel && (
          <a href={spec.consoleUrl} target="_blank" rel="noopener noreferrer">
            {spec.consoleLabel}
          </a>
        )}
      </div>
      {matchedSmtp && (
        <Checkbox
          checked={enableSmtp}
          disabled={locked}
          onChange={event => onEnableSmtpChange(event.target.checked)}
          label="同时启用 SMTP 发信"
        />
      )}
    </>
  );
}
