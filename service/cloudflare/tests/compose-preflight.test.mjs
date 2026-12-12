import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function load(path) {
  const bundle = await build({ entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    format: "esm", platform: "neutral", bundle: true, write: false });
  return import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
}
const { composeIssue } = await load("../web/compose-preflight.ts");
const { readJson } = await load("../src/http.ts");
const mail = { to: "test@example.test", subject: '会议 "A"', text: "下午三点\n请带上资料。" };

test("composer and Worker agree at the exact UTF-8 JSON boundary, including escaped fields", async () => {
  for (const draft of [true, false]) {
    const body = { ...mail, ...(draft ? { expectedRevision: 7 } : { scheduledAt: null, draftId: crypto.randomUUID(), draftRevision: 7 }) };
    const request = () => new Request("https://example.test/", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const remaining = 8192 - Buffer.byteLength(JSON.stringify(body));
    body.text += "件".repeat(Math.floor(remaining / 3)) + "x".repeat(remaining % 3);
    assert.equal(Buffer.byteLength(JSON.stringify(body)), 8192);
    assert.equal(composeIssue(body, draft), "");
    assert.deepEqual(await readJson(request()), body);
    body.text += "x";
    assert.match(composeIssue(body, draft), /超过 8 KiB 上限 1 字节/);
    await assert.rejects(readJson(request()), { status: 413, code: "body_too_large" });
  }
});

test("allow unfinished drafts but require valid recipients and meaningful content to send", () => {
  for (const edit of [{ to: "unfinished@" }, { subject: " " }, { text: "\n" }]) {
    assert.equal(composeIssue({ ...mail, ...edit }, true), "");
    assert.notEqual(composeIssue({ ...mail, ...edit }, false), "");
  }
  const cc = Array.from({ length: 49 }, (_, i) => "address" + i + "@example.test");
  for (const draft of [true, false]) {
    assert.equal(composeIssue({ ...mail, cc }, draft), "");
    assert.match(composeIssue({ ...mail, cc, bcc: ["more@example.test"] }, draft), /50 个/);
    for (const edit of [{ cc: ["bad"] }, { subject: "a\nb" }, { text: "a\0b" },
      { subject: "x".repeat(201) }, { text: "x".repeat(6001) }, { text: String.fromCharCode(0xd800) }]) {
      assert.notEqual(composeIssue({ ...mail, ...edit }, draft), "");
    }
  }
});
