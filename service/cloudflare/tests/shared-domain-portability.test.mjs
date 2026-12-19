import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as nodeModule from "node:module";
import { test } from "node:test";
import { createContext, SourceTextModule } from "node:vm";
import ts from "typescript";

function transpileEsmTypeScript(rawTs) {
  if (typeof nodeModule.stripTypeScriptTypes === "function") {
    return nodeModule.stripTypeScriptTypes(rawTs);
  }
  return ts.transpileModule(rawTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}

const MODULE_FILES = [
  "otp.ts",
  "mail-provider-preset-global.ts",
  "mail-provider-preset-data.ts",
  "mail-provider-presets.ts",
  "mail-charset-fallback.ts",
  "mail-safe-css-engine.ts",
  "mail-safe-html-engine.ts",
  "mail-phishing-evaluator.ts",
  "mail-image-surface.ts",
  "mail-dom-translation.ts",
  "mail-ai-privacy-guard.ts",
  "mail-inbox-rules.ts",
  "mail-contact-tools.ts",
  "mail-ics-calendar.ts",
];

test("all shared domain engines evaluate in a pure Web VM without Buffer, process, or Node built-ins", async () => {
  const context = createContext({ TextDecoder, TextEncoder, URL, atob, btoa });
  const moduleCache = new Map();

  async function loadIsolated(fileName) {
    if (moduleCache.has(fileName)) return moduleCache.get(fileName);
    const url = new URL(`../../base/src/domain/${fileName}`, import.meta.url);
    const rawTs = await readFile(url, "utf8");
    const mod = new SourceTextModule(transpileEsmTypeScript(rawTs), {
      context,
      identifier: url.href,
    });
    moduleCache.set(fileName, mod);
    await mod.link(async (specifier) => {
      const normalized = specifier.replace(/^\.\//, "").replace(/\.js$/, ".ts");
      if (!MODULE_FILES.includes(normalized)) {
        throw new Error(`Disallowed runtime dependency in shared portable domain: ${specifier}`);
      }
      return loadIsolated(normalized);
    });
    return mod;
  }

  for (const fileName of MODULE_FILES) {
    const mod = await loadIsolated(fileName);
    if (mod.status === "linked") {
      await mod.evaluate({ timeout: 2000 });
    }
  }

  const presetsMod = moduleCache.get("mail-provider-presets.ts");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@linux.do"), undefined);
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@fastmail.com")?.id, "fastmail");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@sina.cn")?.defaultImapHost, "imap.sina.cn");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@139.com")?.id, "mail139");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@189.cn")?.id, "mail189");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@aliyun.com")?.id, "aliyun_mail");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@sohu.com")?.id, "sohu");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@zohomail.cn")?.defaultImapHost, "imap.zoho.com.cn");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@gmx.de")?.defaultImapHost, "imap.gmx.net");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@aol.com")?.id, "aol");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@mail.ru")?.id, "mailru");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@mail.com")?.id, "mailcom");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@web.de")?.id, "webde");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@ik.me")?.id, "infomaniak");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@mailbox.org")?.id, "mailbox_org");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@posteo.de")?.id, "posteo");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@mailfence.com")?.id, "mailfence");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("user@runbox.com")?.id, "runbox");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("agent@agentmail.to")?.id, "agentmail");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("agent@agentmail.cc")?.id, "agentmail");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("bot@mailslurp.biz")?.defaultImapHost, "mailslurpimap.click");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("bot@agent.qq.com")?.id, "workbuddy_agent");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("bot@claw.163.com")?.id, "clawemail_agent");
  assert.equal(presetsMod.namespace.detectMailProviderPreset("agent@purelymail.com")?.id, "purelymail");
  assert.equal(presetsMod.namespace.matchProviderPresetByMxHost("mx1.hostinger.com")?.id, "hostinger_agent");
  assert.equal(presetsMod.namespace.matchProviderPresetByMxHost("aspmx1.migadu.com")?.id, "migadu");
  assert.equal(presetsMod.namespace.matchProviderPresetByMxHost("inbound-smtp.eu-west-1.amazonaws.com")?.defaultImapHost, "imap.mail.eu-west-1.awsapps.com");

  const guardMod = moduleCache.get("mail-ai-privacy-guard.ts");
  const blocked = guardMod.namespace.evaluateMailPrivacyGuard(
    { enabled: true, provider: "openai", endpointUrl: "https://api.openai.com/v1" },
    { subject: "OTP", textBody: "您的验证码：638291", consentConfirmed: true },
  );
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.code, "SENSITIVE_MAIL_BLOCKED");
});
