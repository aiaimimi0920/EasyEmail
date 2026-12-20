import { Notice, Tab, TabList, TabPanel, TabsRoot } from "@neuro/ui";
import type { ApiKey, Page } from "./api";
import { AiSettingsPanel } from "./AiSettingsPanel";
import { ApiKeys } from "./ApiKeys";

export type SettingsTab = "ai" | "keys";

export function SettingsWorkspace({
  tab,
  onTabChange,
  keys,
  onKeysChange,
}: {
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  keys: Page<ApiKey> | null;
  onKeysChange: (next: Page<ApiKey>) => void;
}) {
  return (
    <section className="settings-workspace" aria-label="设置">
      <TabsRoot
        className="settings-tabs-root"
        value={tab}
        onValueChange={next => onTabChange(next as SettingsTab)}
      >
        <header className="workbench-heading settings-heading">
          <div className="settings-heading-lead">
            <h1 aria-label="设置工作区">设置</h1>
            <span className="settings-heading-sep" aria-hidden="true" />
            <TabList className="settings-tabs" label="设置分类">
              <Tab value="ai">AI 与翻译设置</Tab>
              <Tab value="keys">API Key</Tab>
            </TabList>
          </div>
        </header>

        <div className="settings-stage">
          <div className="settings-stage-inner">
            <TabPanel value="ai" className="settings-tab-panel">
              <AiSettingsPanel />
            </TabPanel>
            <TabPanel value="keys" className="settings-tab-panel">
              {keys
                ? <ApiKeys initial={keys} onChange={onKeysChange} />
                : <Notice role="status" tone="info">读取 API Key 中…</Notice>}
            </TabPanel>
          </div>
        </div>
      </TabsRoot>
    </section>
  );
}
