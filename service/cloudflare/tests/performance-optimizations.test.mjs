import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { conversationFixture, conversations, expect, members, sync, threadMail } from "./conversations-fixture.mjs";
import { naccountFixture } from "./naccount-auth-fixture.mjs";
import { createHarness } from "./runtime-harness.mjs";

const smtpBindings = {
  IMAP_ENDPOINTS: JSON.stringify([{ id: "imap-ex", label: "Test IMAP", hostname: "imap.example.test", port: 993 }]),
  SMTP_ENDPOINTS: JSON.stringify([{ id: "smtp-ex", label: "Test SMTP", hostname: "smtp.example.test", port: 465, recipients: ["*"] }]),
  MAILBOX_KEYRING: JSON.stringify({ active: "k1", keys: { k1: "c5".repeat(32) } }),
};

async function planUsesIndex(db, sql, binds, expectedIndex) {
  const { results } = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...binds).all();
  const detail = results.map(row => row.detail).join(" | ");
  assert.match(detail, new RegExp(`USING (?:COVERING )?INDEX ${expectedIndex}\\b`), `Expected ${expectedIndex} in: ${detail}`);
}

test("performance indexes cover unindexed thread backfills, normal timelines, user SMTP configs and active board tasks", async () => {
  const h = await createHarness();
  try {
    await planUsesIndex(
      h.db,
      "SELECT id, mailbox_id, sender, subject, rfc_message_id FROM messages WHERE user_id = ? AND purged_at IS NULL AND thread_version = 0 ORDER BY id LIMIT 21",
      ["u1"],
      "messages_thread_pending",
    );
    await planUsesIndex(
      h.db,
      "SELECT id FROM normal_inbox_messages WHERE account_id = ? AND epoch_id = ? AND purged_at IS NULL AND thread_version = 0 ORDER BY id LIMIT 6",
      ["a1", "e1"],
      "normal_messages_thread_pending",
    );
    await planUsesIndex(
      h.db,
      "SELECT id FROM normal_inbox_messages WHERE account_id = ? AND epoch_id = ? AND purged_at IS NULL ORDER BY received_at DESC, id DESC LIMIT 26",
      ["a1", "e1"],
      "normal_messages_received_timeline",
    );
    await planUsesIndex(
      h.db,
      "SELECT account_id, revision FROM normal_smtp_configs WHERE user_id = ?",
      ["u1"],
      "normal_smtp_configs_user",
    );
    await planUsesIndex(
      h.db,
      "SELECT id FROM board_tasks WHERE user_id = ? AND status IN ('running', 'review')",
      ["u1"],
      "idx_board_tasks_user_status",
    );
  } finally {
    await h.close();
  }
});

test("conversations omit unused body columns on default listing while preserving text/html search and multi-mail rule sync", async () => {
  const f = await conversationFixture();
  const { h, alice, box } = f;
  try {
    expect(await h.request("/api/v1/inbox-rules", {
      method: "POST",
      cookie: alice.cookie,
      body: {
        name: "Star VIP",
        enabled: true,
        priority: 10,
        matchMode: "all",
        stopMatching: true,
        conditions: [{ field: "subject", operator: "contains", value: "VIP" }],
        actions: { star: true, markRead: true },
      },
    }), 201);
    expect(await h.request("/api/v1/inbox-rules/blocklist", {
      method: "POST",
      cookie: alice.cookie,
      body: { pattern: "blocked.example" },
    }));

    const batch = [
      { ...threadMail(box, 1, "<m1@example.test>", "", "VIP Release"), text: "plain-needle-alpha", html: "<p>html-alpha</p>" },
      { ...threadMail(box, 2, "<m2@example.test>", "<m1@example.test>", "Re: Followup", "<m1@example.test>"), text: "plain-two", html: "<p>unique-html-bravo</p>" },
      { ...threadMail(box, 3, "<m3@example.test>", "", "Regular Note"), text: "ordinary body", html: "" },
      { ...threadMail(box, 4, "<m4@example.test>", "", "Blocked Note"), sender: "bot@blocked.example", text: "spam", html: "" },
    ];
    f.f.messages.set(box.address, batch);
    assert.equal((await sync(f)).inserted, 4);

    const allPage = expect(await conversations(h, alice, "folder=all&sources=all"));
    assert.equal(allPage.items.length, 2);
    const vipConv = allPage.items.find(item => item.messageCount === 2);
    assert.ok(vipConv);
    assert.equal(vipConv.starred, true);
    assert.equal(vipConv.unreadCount, 1);

    const textHit = expect(await conversations(h, alice, "folder=all&sources=all&q=plain-needle-alpha"));
    assert.equal(textHit.items.length, 1);
    assert.equal(textHit.items[0].id, vipConv.id);

    const htmlHit = expect(await conversations(h, alice, "folder=all&sources=all&q=unique-html-bravo"));
    assert.equal(htmlHit.items.length, 1);
    assert.equal(htmlHit.items[0].id, vipConv.id);

    const memberRes = expect(await members(h, alice, vipConv.id, "folder=all"));
    assert.equal(memberRes.items.length, 2);

    const trashPage = expect(await conversations(h, alice, "folder=trash&sources=temporary"));
    assert.equal(trashPage.items.length, 1);
  } finally {
    await f.close();
  }
});

test("normal-accounts supports optional batch includeSmtp=1 without altering default account DTO or leaking secrets", async () => {
  const h = await createHarness(smtpBindings);
  try {
    const alice = await h.register("batch-smtp-alice");
    const accA = crypto.randomUUID();
    const accB = crypto.randomUUID();
    const password = "Synthetic-smtp-secret-9912";
    for (const [id, email] of [[accA, "a@example.test"], [accB, "b@example.test"]]) {
      const res = await h.request(`/api/v1/normal-accounts/${id}`, {
        method: "PUT",
        cookie: alice.cookie,
        headers: { "idempotency-key": crypto.randomUUID() },
        body: { expectedRevision: 0, emailAddress: email, displayName: email, endpointId: "imap-ex", username: email, password, enabled: true },
      });
      assert.equal(res.status, 201, res.text);
    }
    const smtpSave = await h.request(`/api/v1/normal-accounts/${accA}/smtp`, {
      method: "PUT",
      cookie: alice.cookie,
      headers: { "idempotency-key": crypto.randomUUID() },
      body: { expectedRevision: 1, smtpRevision: 0, endpointId: "smtp-ex", username: "a@example.test", password, enabled: true },
    });
    assert.equal(smtpSave.status, 200, smtpSave.text);

    const plainList = expect(await h.request("/api/v1/normal-accounts", { cookie: alice.cookie }));
    assert.equal(plainList.items.length, 2);
    assert.equal("smtp" in plainList.items[0], false);

    const withSmtp = expect(await h.request("/api/v1/normal-accounts?includeSmtp=1", { cookie: alice.cookie }));
    assert.equal(withSmtp.text?.includes(password) ?? JSON.stringify(withSmtp).includes(password), false);
    const byId = new Map(withSmtp.items.map(item => [item.id, item]));
    assert.equal(byId.get(accA).smtp.enabled, true);
    assert.equal(byId.get(accA).smtp.current, true);
    assert.equal(byId.get(accA).smtp.credentialConfigured, true);
    assert.equal(byId.get(accB).smtp.enabled, false);
    assert.equal(byId.get(accB).smtp.revision, 0);
  } finally {
    await h.close();
  }
});

test("orch mailboxes batch-loads SMTP state and web build produces split chunks", async () => {
  const of = await naccountFixture();
  try {
    const assetFiles = await fs.readdir(path.join(of.h.directory, "web/assets"));
    assert.ok(assetFiles.includes("app.js"));
    assert.ok(assetFiles.includes("app.css"));
    assert.ok(assetFiles.some(name => name.startsWith("chunk-") && name.endsWith(".js")), `Expected lazy chunks in ${assetFiles.join(", ")}`);
    const entryStat = await fs.stat(path.join(of.h.directory, "web/assets/app.js"));
    assert.ok(entryStat.size < 450_000, `Expected split entry app.js < 450KB, got ${entryStat.size}`);

    const userId = await of.seedBound("orch-multi-sub", "na_multi_sub");
    for (const i of [1, 2]) {
      const accId = crypto.randomUUID();
      await of.h.db.prepare(
        `INSERT INTO normal_accounts(id, user_id, email_address, display_name, endpoint_id, endpoint_hash, username, credential_cipher, enabled, revision, created_at, updated_at, authentication)
         VALUES (?, ?, ?, 'Ext', 'ex', 'eh', 'u', 'cipher', 1, 1, unixepoch(), unixepoch(), 'password')`,
      ).bind(accId, userId, `ext${i}@example.test`).run();
      if (i === 1) {
        await of.h.db.prepare(
          `INSERT INTO normal_smtp_configs(account_id, user_id, account_revision, revision, endpoint_id, endpoint_hash, username, credential_cipher, enabled, updated_at)
           VALUES (?, ?, 1, 2, 'smtp-ex', 'sh', 'u', 'cipher', 1, unixepoch())`,
        ).bind(accId, userId).run();
      }
    }
    const token = of.issueDelegationToken({ sub: "orch-multi-sub" });
    const status = expect(await of.h.request("/api/v1/orch/mailboxes", { token, origin: null }));
    assert.equal(status.mailboxes.length, 2);
    assert.equal(status.mailboxes.find(m => m.address === "ext1@example.test").canSend, true);
    assert.equal(status.mailboxes.find(m => m.address === "ext2@example.test").canSend, false);
  } finally {
    await of.close();
  }
});
