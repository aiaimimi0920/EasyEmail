import assert from "node:assert/strict";
import { test } from "node:test";
import { normalAccessFixture } from "./normal-access-fixture.mjs";
import { normalSyncFixture } from "./normal-sync-fixture.mjs";
import { RAW_MESSAGE } from "./normal-read-fixture.mjs";

function mailbox(uids, uidNext = uids.at(-1) + 1) {
  return { messages: new Map(uids.map(uid => [uid, RAW_MESSAGE])), uidNext };
}
const original = [9, 300, 41000, 70000, 90000, 2000000];

test("0065 indexes the latest committed history without rewriting the existing inbox or receipts", async () => {
  const t = await normalSyncFixture({ ...mailbox(original), through: "0064_mail_data_requests.sql" });
  try {
    const first = await t.sync(); assert.equal(first.status, 200, first.text);
    const snapshot = async () => Promise.all(["normal_inbox_state", "normal_inbox_batches", "normal_inbox_messages"]
      .map(async table => (await t.h.db.prepare("SELECT * FROM " + table + " ORDER BY rowid").all()).results));
    const before = await snapshot();
    await t.h.migrate("0065_normal_recent_checkpoint.sql");
    await t.h.migrate("0065_normal_recent_checkpoint.sql");
    assert.deepEqual(await snapshot(), before);
    const state = await t.state();
    const plan = (await t.h.db.prepare(`EXPLAIN QUERY PLAN SELECT manifest,after_uid FROM normal_inbox_batches
      WHERE account_id=? AND status='committed' AND epoch_id=? AND source_hash=? AND uid_validity=?
      AND from_version<? AND json_type(manifest,'$.recent') IS NOT NULL ORDER BY from_version DESC LIMIT 1`)
      .bind(t.id, state.epoch_id, state.source_hash, state.uid_validity, state.version).all()).results;
    assert.match(JSON.stringify(plan), /normal_inbox_recent_checkpoint/);
    assert.doesNotMatch(JSON.stringify(plan), /TEMP B-TREE/);
    assert.equal((await t.sync()).body.stored, 3);
    assert.deepEqual((await t.h.db.prepare("PRAGMA foreign_key_check").all()).results, []);
  } finally { await t.close(); }
});

test("a burst of newer messages takes precedence, then older windows resume once, including after a lost response", async () => {
  const t = await normalAccessFixture(mailbox(original));
  try {
    const key = crypto.randomUUID(), first = await t.receive(key);
    assert.equal(first.status, 200, first.text);
    const listing = async () => (await t.messages()).body.items.map(row => row.uid);
    assert.deepEqual(await listing(), [2000000, 90000, 70000]);
    assert.equal(first.body.request.result.complete, false);
    const arrivals = [2000010, 2000020, 2000030, 2000040];
    t.scenario(mailbox([...original, ...arrivals]));
    assert.deepEqual((await t.receive(key)).body, first.body);
    assert.equal(t.opens.length, 1);
    for (const [stored, complete] of [[3, false], [1, false], [3, true], [0, true]]) {
      const response = await t.receive();
      assert.equal(response.status, 200, response.text);
      const result = response.body.request.result;
      assert.equal(result.stored, stored); assert.equal(result.complete, complete);
      if (t.opens.length === 2) assert.deepEqual((await listing()).slice(0, 3), arrivals.slice(1).reverse());
    }
    assert.deepEqual(await listing(), [...original, ...arrivals].reverse());
    assert.equal(t.calls.filter(line => line.includes("BODY.PEEK[]")).length, 10);
  } finally { await t.close(); }
});

test("history honors expunges and failed storage, and never crosses a UIDVALIDITY change", async () => {
  const t = await normalSyncFixture(mailbox(original));
  try {
    assert.equal((await t.sync()).body.stored, 3);
    t.scenario(mailbox([300, 41000, 70000, 90000, 2000000]));
    t.failPut(); assert.equal((await t.sync()).status, 503);
    assert.equal((await t.state()).version, 1);
    t.failPut(false);
    const older = await t.sync(); assert.equal(older.body.stored, 2); assert.equal(older.body.complete, true);
    t.scenario({ ...mailbox(original), validity: "43" });
    const reset = await t.sync(); assert.equal(reset.body.reset, true); assert.equal(reset.body.complete, false);
    t.scenario({ ...mailbox([9]), validity: "44" });
    const next = await t.sync(); assert.equal(next.body.stored, 1); assert.equal(next.body.complete, true);
    assert.equal((await t.sync()).body.stored, 0);
    assert.equal(await t.h.db.prepare("SELECT COUNT(*) FROM normal_inbox_messages").first("COUNT(*)"), 9);
  } finally { await t.close(); }
});

test("legacy checkpoints are a hard lower bound, even after more than one page of recent history", async () => {
  const t = await normalSyncFixture(mailbox([1, 2]));
  try {
    const first = await t.sync();
    await t.h.db.prepare("UPDATE normal_inbox_batches SET manifest=json_remove(manifest,'$.recent') WHERE id=?").bind(first.body.batchId).run();
    t.scenario(mailbox([1, 2, 900, 999, 30000, 900000]));
    assert.equal((await t.sync()).body.stored, 3);
    const older = await t.sync(); assert.equal(older.body.stored, 1); assert.equal(older.body.complete, true);
    assert.equal((await t.sync()).body.stored, 0);
    assert.equal(t.calls.filter(line => line.includes("BODY.PEEK[]")).length, 6);
  } finally { await t.close(); }
});

test("short, duplicate and out-of-snapshot sequence responses fail before FETCH and never advance state", async () => {
  const t = await normalSyncFixture();
  try {
    for (const search of [[2, 2], [2, 8]]) {
      t.scenario({ search });
      assert.equal((await t.sync()).status, 502);
      assert.equal((await t.state()).version, 0);
    }
    t.scenario({ search: [2] });
    const changed = await t.sync();
    assert.equal(changed.status, 409); assert.equal(changed.body.error.code, "imap_snapshot_changed");
    assert.equal((await t.state()).version, 0);
    assert.equal(t.calls.some(line => line.includes("FETCH")), false);
    t.scenario(mailbox([2], 8));
    const retried = await t.sync(); assert.equal(retried.body.stored, 1); assert.equal(retried.body.complete, true);
  } finally { await t.close(); }
});

test("empty mailboxes with large UIDNEXT do not require thousands of manual checks", async () => {
  const t = await normalSyncFixture(mailbox([], 300000001));
  try {
    const result = await t.sync(); assert.equal(result.body.stored, 0);
    assert.equal(result.body.complete, true); assert.equal(result.body.cursor.afterUid, 300000000);
    assert.equal(t.calls.some(line => line.includes("SEARCH")), false);
  } finally { await t.close(); }
});

test("skip receipts and the previous pending interval survive an intervening forward-only release", async () => {
  const t = await normalSyncFixture({ ...mailbox(original), disappeared: 90000 });
  try {
    const first = await t.sync();
    assert.deepEqual(first.body.skipped, [{ uid: 90000, reason: "message_missing" }]);
    assert.equal(first.body.stored, 2); assert.equal(first.body.complete, false);
    t.scenario(mailbox([...original, 2000001]));
    const arrival = await t.sync(); assert.equal(arrival.body.stored, 1);
    // This batch has precisely the UID coverage a legacy writer would have
    // published; remove the new extension to simulate that writer.
    await t.h.db.prepare("UPDATE normal_inbox_batches SET manifest=json_remove(manifest,'$.recent'),complete=1 WHERE id=?")
      .bind(arrival.body.batchId).run();
    const older = await t.sync(); assert.equal(older.body.stored, 3); assert.equal(older.body.complete, true);
    assert.equal((await t.sync()).body.stored, 0);
    assert.equal(t.calls.filter(line => line.includes("UID FETCH 90000 ")).length, 1);
  } finally { await t.close(); }
});
