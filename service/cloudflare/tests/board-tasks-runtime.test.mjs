import assert from "node:assert/strict";
import { test } from "node:test";
import { createHarness } from "./runtime-harness.mjs";
import { allocate } from "./provider-fixture.mjs";
import { sendFixture, sendCalls } from "./send-fixture.mjs";

test("Board tasks: create, dispatch email, Agent API Key status writeback, mail reply sync, followup, and isolation", { timeout: 120000 }, async () => {
  const f = await sendFixture();
  let h;
  try {
    h = await createHarness(f.bindings, true);
    const alice = await h.register("board-alice");
    const bob = await h.register("board-bob");

    const boxRes = await allocate(h, alice.cookie);
    assert.equal(boxRes.status, 201, boxRes.text);
    const box = boxRes.body.mailbox;

    // Bind an external Agent service for Alice
    const agentRes = await h.request("/api/v1/agent-services", {
      cookie: alice.cookie,
      method: "POST",
      headers: { "idempotency-key": crypto.randomUUID() },
      body: {
        displayName: "Meta Muse Ops",
        emailAddress: "ops@muse.ai",
        description: null,
        serviceKind: "muse",
        trustLevel: "trusted",
        status: "active",
      },
    });
    assert.equal(agentRes.status, 201, agentRes.text);
    const agent = { id: agentRes.body.operation.serviceId };

    // 1. Create a todo task (no immediate email)
    const todoRes = await h.request("/api/v1/board-tasks", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        agentServiceId: agent.id,
        senderKind: "platform",
        senderId: box.id,
        title: "整理 Q4 财报核心指标",
        prompt: "请提取核心营收、毛利与现金流数据并生成摘要。",
        dispatchMode: "todo",
      },
    });
    assert.equal(todoRes.status, 201, todoRes.text);
    const todoTask = todoRes.body.task;
    assert.equal(todoTask.code, "T-1001");
    assert.equal(todoTask.status, "todo");
    assert.equal(sendCalls(f).length, 0);

    // 2. Dispatch it manually -> sends email with [#T-1001] and moves to running
    const dispRes = await h.request(`/api/v1/board-tasks/${todoTask.id}/dispatch`, {
      cookie: alice.cookie,
      method: "POST",
      headers: { "idempotency-key": `bt_${crypto.randomUUID().replace(/-/g, "")}` },
      body: {},
    });
    assert.equal(dispRes.status, 200, dispRes.text);
    assert.equal(dispRes.body.task.status, "running");
    assert.equal(sendCalls(f).length, 1);

    // 3. Simulate an inbound email reply from ops@muse.ai matching [#T-1001] -> auto-advances to review
    const nowSec = Math.floor(Date.now() / 1000) + 5;
    await h.db.prepare(`INSERT INTO messages
      (id,user_id,mailbox_id,remote_id,fingerprint,sender,recipient,subject,text_body,html_body,attachments,received_at,observed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'[]',?,?)`)
      .bind(
        crypto.randomUUID(), alice.id, box.id, "rem-agent-reply-1", "fp-agent-reply-1",
        '"Meta Muse Ops" <ops@muse.ai>', box.address, "Re: 整理 Q4 财报核心指标 [#T-1001]",
        "已完成 Q4 财报拆解，毛利率提升 2.3%，请确认归档。", "", nowSec, nowSec,
      ).run();

    const syncList = await h.request("/api/v1/board-tasks?syncReplies=1", { cookie: alice.cookie });
    assert.equal(syncList.status, 200, syncList.text);
    const synced = syncList.body.items.find(t => t.id === todoTask.id);
    assert.equal(synced.status, "review");
    assert.equal(synced.lastSource, "reply");
    assert.ok(synced.summary.includes("毛利率提升"));

    // 4. Create an API Key for Alice and have the Agent autonomously update task status by short code T-1001
    const keyRes = await h.request("/api/v1/api-keys", {
      cookie: alice.cookie,
      method: "POST",
      body: { name: "agent-runner", scopes: ["agent-tasks:read", "agent-tasks:send"], expiresInSeconds: null },
    });
    assert.equal(keyRes.status, 201, keyRes.text);
    const apiToken = keyRes.body.token;

    const apiPatch = await h.request("/api/v1/board-tasks/T-1001", {
      headers: { authorization: `Bearer ${apiToken}` },
      method: "PATCH",
      body: { status: "done", summary: "API 自动验收完成并归档至周报目录" },
    });
    assert.equal(apiPatch.status, 200, apiPatch.text);
    assert.equal(apiPatch.body.task.status, "done");
    assert.equal(apiPatch.body.task.lastSource, "api");
    assert.ok(apiPatch.body.task.events.some(e => e.kind === "api"));

    // 5. Create a recurring scheduled task
    const cronRes = await h.request("/api/v1/board-tasks", {
      cookie: alice.cookie,
      method: "POST",
      body: {
        agentServiceId: agent.id,
        senderKind: "platform",
        senderId: box.id,
        title: "每日检查 Workers 错误率",
        prompt: "拉取过去 24 小时 Workers 5xx 错误率并汇报。",
        dispatchMode: "cron",
        scheduleKind: "daily",
        scheduleTime: "09:00",
        scheduleTzOffsetMin: 480,
      },
    });
    assert.equal(cronRes.status, 201, cronRes.text);
    assert.equal(cronRes.body.task.code, "T-1002");
    assert.equal(cronRes.body.task.scheduleKind, "daily");
    assert.ok(cronRes.body.task.nextRunAt > Math.floor(Date.now() / 1000));

    // 6. Send followup on T-1001
    const followRes = await h.request("/api/v1/board-tasks/T-1001/followup", {
      cookie: alice.cookie,
      method: "POST",
      headers: { "idempotency-key": `bt_${crypto.randomUUID().replace(/-/g, "")}` },
      body: { text: "请补充同比增速对比表。" },
    });
    assert.equal(followRes.status, 200, followRes.text);
    assert.equal(followRes.body.task.status, "running");
    assert.equal(sendCalls(f).length, 2);

    // 7. Cross-user isolation: Bob cannot read or mutate Alice's tasks
    const bobGet = await h.request(`/api/v1/board-tasks/${todoTask.id}`, { cookie: bob.cookie });
    assert.equal(bobGet.status, 404);
    const bobPatch = await h.request("/api/v1/board-tasks/T-1001", {
      cookie: bob.cookie,
      method: "PATCH",
      body: { status: "done" },
    });
    assert.equal(bobPatch.status, 404);

    // 8. Delete task
    const delRes = await h.request(`/api/v1/board-tasks/${todoTask.id}`, { cookie: alice.cookie, method: "DELETE" });
    assert.equal(delRes.status, 200);
    const afterDel = await h.request(`/api/v1/board-tasks/${todoTask.id}`, { cookie: alice.cookie });
    assert.equal(afterDel.status, 404);
  } finally {
    await h?.close();
    await f.close();
  }
});
