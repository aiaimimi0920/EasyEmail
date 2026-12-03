import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = name => readFileSync(new URL(`../src/${name}.js`, import.meta.url), "utf8");
const runtime = ["message-content", "form-targets-actions", "mailbox-orchestration"].map(source).join("\n");
const start = "2026-01-01T10:00:00Z";
const message = (id, observedAt = start) => ({ id, observedAt, extractedCode: `code-${id}` });

function fixture(list) {
  const box = { id: "local", providerKey: "fixture", metadata: {}, openedAt: start };
  const state = { currentMailboxId: box.id, currentMessages: [], stopRequested: false, polling: false };
  const calls = [], writes = [], sleeps = [], successes = [], failures = [], codes = [];
  let now = Date.parse(start);
  const context = vm.createContext({
    state, Date: class extends Date { static now() { return now; } },
    document: { querySelectorAll: () => [], getElementById: () => null },
    PROVIDERS: { fixture: { getConfig: () => ({}), listMessages: async () => { calls.push(now); return list(); } } },
    t: key => key, providerLabel: key => key, sleep: async ms => { sleeps.push(ms); now += ms; },
    logLine() {}, setStatus() {}, renderMessages() {}, renderMailboxHistory() {}, showMiniChip() {}, renderMessageDetail() {}, setJsonOutput() {},
    upsertMailbox: entry => writes.push(entry.id), setCurrentCode: code => codes.push(code),
    recordProviderSuccess: (_provider, stage) => successes.push(stage),
    recordProviderFailure: (_provider, _error, stage) => failures.push(stage),
  });
  vm.runInContext(runtime, context);
  const settings = { newestFirst: "true", pollSeconds: "3", timeoutSeconds: "1" };
  return { box, state, calls, writes, sleeps, successes, failures, codes, context,
    advance: ms => { now += ms; }, read: () => context.readMailboxOnce(box, settings), poll: () => context.pollMailboxUntilCode(box, settings) };
}

test("the poll deadline caps sleep and starts no extra provider request", async () => {
  const f = fixture(() => []);
  await assert.rejects(f.poll(), /logPollTimeout/);
  assert.deepEqual(f.sleeps, [1000]); assert.equal(f.calls.length, 1);
  assert.deepEqual(f.failures, ["poll-timeout"]); assert.equal(f.state.polling, false);
});

for (const reason of ["stop", "switch", "deadline"]) for (const outcome of ["success", "failure"]) {
  test(`in-flight ${outcome} after ${reason} cannot publish mail or update read health`, async () => {
    const reply = Promise.withResolvers(), f = fixture(() => reply.promise), pending = f.poll();
    assert.equal(f.calls.length, 1);
    if (reason === "stop") f.state.stopRequested = true;
    else if (reason === "switch") f.state.currentMailboxId = "other";
    else f.advance(1000);
    if (outcome === "success") reply.resolve([message("late")]); else reply.reject(new Error("late error"));
    if (reason === "deadline") await assert.rejects(pending, /logPollTimeout/); else assert.equal(await pending, null);
    assert.deepEqual(f.failures, reason === "deadline" ? ["poll-timeout"] : []); assert.deepEqual(f.successes, []);
    assert.deepEqual(f.codes, []); assert.deepEqual(f.writes, []); assert.equal(f.state.currentMessages.length, 0);
    assert.equal(f.state.polling, false);
  });
}

test("one successful read with a code counts once; a live provider error releases the polling state", async () => {
  const f = fixture(() => [message("ok")]); assert.equal((await f.poll()).id, "ok");
  assert.deepEqual(f.successes, ["read"]); assert.deepEqual(f.codes, ["code-ok"]);
  const failed = fixture(() => { throw new Error("provider offline"); });
  await assert.rejects(failed.poll(), /provider offline/);
  assert.deepEqual(failed.failures, ["read"]); assert.equal(failed.state.polling, false);
});

test("mailbox preparation failure cannot leave a polling action stuck before its first read", async () => {
  const f = fixture(() => []);
  await f.context.runAction("manual-poll", async () => { throw new Error("no mailbox"); }, { polling: true, keepPollingState: true });
  assert.equal(f.state.busy, false); assert.equal(f.state.polling, false); assert.equal(f.calls.length, 0);
});

test("legacy and late same-time IDs are consumed once across reload, regardless of provider order", async () => {
  let rows = [message("B"), message("C")];
  const f = fixture(() => rows);
  Object.assign(f.box.metadata, { lastCodeObservedAt: start, lastCodeMessageId: "B" });
  assert.equal((await f.read()).id, "C");
  f.box.metadata = JSON.parse(JSON.stringify(f.box.metadata));
  rows = [message("C"), message("B"), message("A")];
  assert.equal((await f.read()).id, "A");
  assert.equal((await f.read())?.id, undefined);
  rows.unshift(message("next", "2026-01-01T10:00:01Z"));
  assert.equal((await f.read()).id, "next");
  assert.deepEqual([...f.box.metadata.lastCodeMessageIds], ["next"]);
  assert.equal((await f.read())?.id, undefined);
});
