import assert from "node:assert/strict";
import { before, test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

let recentWindow, recentSelection, checkedHistory;
before(async () => {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL("../src/normal-imap-recent.ts", import.meta.url))],
    format: "esm", platform: "neutral", bundle: true, write: false });
  ({ recentWindow, recentSelection, checkedHistory } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")));
});

test("sparse multi-page mailboxes converge after bursts, deletions, a full gap stack and sequence shifts", () => {
  let published = 0, upper = 0, history = [], remote = [];
  const seen = new Set();
  function append(count) {
    for (let n = 0; n < count; n++) remote.push(upper += 100003);
  }
  function sync() {
    const window = recentWindow(published, upper, remote.length, history);
    const page = remote.slice(window.first - 1, window.last);
    assert.ok(page.length <= 100);
    const step = recentSelection(window, page, upper);
    assert.ok(step.selected.length <= 3);
    for (const uid of step.selected) {
      assert.equal(seen.has(uid), false, "never refetch an already handled UID");
      seen.add(uid);
    }
    published = step.published;
    history = checkedHistory(JSON.parse(JSON.stringify(step.history)), published);
    if (step.complete) assert.ok(remote.every(uid => seen.has(uid)), "completion requires full coverage of all surviving messages");
    return step;
  }
  append(500); assert.deepEqual(sync().selected, remote.slice(-3));
  for (let i = 0; i < 80; i++) { append(6); sync(); }
  remote.splice(0, 215);
  remote = remote.filter((_, n) => n % 17 !== 0);
  for (let n = 0; n < 400; n++) {
    if (n < 40 && n % 5 === 0) append(n + 1);
    if (sync().complete) {
      assert.deepEqual(sync().selected, []); return;
    }
  }
  assert.fail("mailbox never reached a complete checkpoint");
});

test("corrupt, overlapping or over-budget persisted ranges cannot become IMAP commands", () => {
  const valid = { after: 100, through: 200, sequence: 10 };
  for (const value of [null, {}, [null], [valid, valid], Array(65).fill(valid),
    ...[{ after: -1 }, { sequence: 0 }, { sequence: 201 }, { through: 100 }, { through: 201 }, { sequence: "10" }].map(patch => [{ ...valid, ...patch }])]) {
    assert.throws(() => checkedHistory(value, 200), error => error.code === "imap_uid_checkpoint_invalid");
  }
});
