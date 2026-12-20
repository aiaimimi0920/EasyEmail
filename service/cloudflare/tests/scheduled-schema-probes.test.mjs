import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createHarness } from "./runtime-harness.mjs";
import { agentFollowupsFixture } from "./agent-followups-fixture.mjs";
import { autoInboxFixture } from "./agent-auto-inbox-fixture.mjs";
import { expect } from "./agent-services-fixture.mjs";

const cloudflareRoot = fileURLToPath(new URL("../", import.meta.url));

function instrumentD1(db, options = {}) {
  const stats = {
    sqlCalls: 0,
    errorCalls: 0,
    rowsRead: 0,
    sqliteMasterCalls: 0,
    sqliteMasterRowsRead: 0,
  };
  const originals = new WeakMap();
  const sqlByStmt = new WeakMap();

  function record(sql, meta, isError = false) {
    stats.sqlCalls += 1;
    const rr = meta?.rows_read ?? 0;
    stats.rowsRead += rr;
    if (isError) stats.errorCalls += 1;
    if (/\bsqlite_master\b/i.test(sql)) {
      stats.sqliteMasterCalls += 1;
      stats.sqliteMasterRowsRead += rr;
    }
  }

  function wrapStmt(stmt, sql) {
    const proxy = new Proxy(stmt, {
      get(target, prop) {
        if (prop === "bind") return (...values) => wrapStmt(target.bind(...values), sql);
        if (prop === "first") {
          return async colName => {
            if (options.failNext) {
              const err = options.failNext;
              options.failNext = null;
              record(sql, null, true);
              throw err;
            }
            try {
              const res = await target.all();
              record(sql, res.meta, false);
              const row = res.results[0] ?? null;
              return colName !== undefined ? (row ? (row[colName] ?? null) : null) : row;
            } catch (err) {
              record(sql, null, true);
              throw err;
            }
          };
        }
        if (prop === "all" || prop === "run") {
          return async (...args) => {
            if (options.failNext) {
              const err = options.failNext;
              options.failNext = null;
              record(sql, null, true);
              throw err;
            }
            try {
              const res = await target[prop](...args);
              record(sql, res.meta, false);
              return res;
            } catch (err) {
              record(sql, null, true);
              throw err;
            }
          };
        }
        const val = Reflect.get(target, prop);
        return typeof val === "function" ? val.bind(target) : val;
      },
    });
    originals.set(proxy, stmt);
    sqlByStmt.set(proxy, sql);
    return proxy;
  }

  const proxyDb = new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare") return sql => wrapStmt(target.prepare(sql), sql);
      if (prop === "batch") {
        return async stmts => {
          if (options.failNext) {
            const err = options.failNext;
            options.failNext = null;
            record("BATCH", null, true);
            throw err;
          }
          try {
            const results = await target.batch(stmts.map(s => originals.get(s) ?? s));
            for (let i = 0; i < results.length; i++) {
              record(sqlByStmt.get(stmts[i]) ?? "BATCH_ITEM", results[i]?.meta, false);
            }
            return results;
          } catch (err) {
            record("BATCH", null, true);
            throw err;
          }
        };
      }
      const val = Reflect.get(target, prop);
      return typeof val === "function" ? val.bind(target) : val;
    },
  });

  return {
    db: proxyDb,
    snapshot() {
      const snap = { ...stats };
      stats.sqlCalls = 0;
      stats.errorCalls = 0;
      stats.rowsRead = 0;
      stats.sqliteMasterCalls = 0;
      stats.sqliteMasterRowsRead = 0;
      return snap;
    },
  };
}

async function loadRunners(tag) {
  const outfile = path.join(process.env.EASYEMAIL_TEST_ROOT, `scheduled-probe-${tag}-${crypto.randomUUID()}.mjs`);
  await build({
    stdin: {
      contents: `
        export { runAgentFollowups } from "./src/agent-followup-runner";
        export { runAgentAutoInbox } from "./src/agent-auto-inbox-runner";
        export { runBoardTaskSchedules } from "./src/board-task-dispatch";
        export { cleanupIdentity } from "./src/rate-limits";
      `,
      resolveDir: cloudflareRoot,
      loader: "ts",
    },
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    plugins: [{
      name: "stub-cf-sockets",
      setup(b) {
        b.onResolve({ filter: /^cloudflare:sockets$/ }, () => ({ path: "cf-sockets", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export function connect() { throw new Error('unexpected socket'); }" }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

test("migrated DB repeated triggers and cold-start Worker instances execute zero sqlite_master probes", async () => {
  const runners = await loadRunners("warm");
  const h = await createHarness();
  try {
    const inst = instrumentD1(h.db);
    for (let round = 0; round < 5; round++) {
      await runners.runAgentFollowups({ DB: inst.db });
      await runners.runAgentAutoInbox({ DB: inst.db });
      const snap = inst.snapshot();
      assert.equal(snap.sqliteMasterCalls, 0);
      assert.equal(snap.sqliteMasterRowsRead, 0);
      assert.equal(snap.errorCalls, 0);
      assert.equal(snap.sqlCalls, 5);
      assert.ok(snap.rowsRead <= 6, `Expected <= 6 indexed rows_read on idle DB, got ${snap.rowsRead}`);
    }

    // Cold-start fallback: 3 brand-new Worker module instances + fresh DB wrappers
    for (let cold = 0; cold < 3; cold++) {
      const freshRunners = await loadRunners(`cold-${cold}`);
      const freshInst = instrumentD1(h.db);
      await freshRunners.runAgentFollowups({ DB: freshInst.db });
      await freshRunners.runAgentAutoInbox({ DB: freshInst.db });
      const snap = freshInst.snapshot();
      assert.equal(snap.sqliteMasterCalls, 0);
      assert.equal(snap.sqliteMasterRowsRead, 0);
      assert.equal(snap.errorCalls, 0);
      assert.equal(snap.sqlCalls, 5);
      assert.ok(snap.rowsRead <= 6);
    }

    // 15-minute cleanupIdentity also avoids sqlite_master scan
    const maintInst = instrumentD1(h.db);
    await runners.cleanupIdentity({ DB: maintInst.db });
    const maintSnap = maintInst.snapshot();
    assert.equal(maintSnap.sqliteMasterCalls, 0);
    assert.equal(maintSnap.sqliteMasterRowsRead, 0);
  } finally {
    await h.close();
  }
});

test("old DB missing tables safely skips, recovers immediately after in-place migration without restart, and isolates distinct DBs", async () => {
  const runners = await loadRunners("compat");
  const hInit = await createHarness({}, false, "0001_initial.sql");
  const hOld = await createHarness({}, false, "0047_agent_inbound_threads.sql");
  const hFull = await createHarness();
  try {
    // 0001_initial.sql: all optional scheduled runners skip cleanly with 0 rows_read
    const instInit = instrumentD1(hInit.db);
    await runners.runAgentFollowups({ DB: instInit.db });
    await runners.runAgentAutoInbox({ DB: instInit.db });
    await runners.runBoardTaskSchedules({ DB: instInit.db });
    const initRunnersSnap = instInit.snapshot();
    assert.equal(initRunnersSnap.sqliteMasterCalls, 0);
    assert.equal(initRunnersSnap.rowsRead, 0);

    await runners.cleanupIdentity({ DB: instInit.db });
    const initMaintSnap = instInit.snapshot();
    assert.equal(initMaintSnap.sqliteMasterCalls, 0);
    assert.equal(initMaintSnap.sqliteMasterRowsRead, 0);

    // Interleave hOld (0047) and hFull (0068) in the same module instance: strict per-DB isolation
    const instOld = instrumentD1(hOld.db);
    const instFull = instrumentD1(hFull.db);
    for (let i = 0; i < 3; i++) {
      await runners.runAgentFollowups({ DB: instOld.db });
      await runners.runAgentAutoInbox({ DB: instOld.db });
      const oldSnap = instOld.snapshot();
      assert.equal(oldSnap.sqliteMasterCalls, 0);
      assert.equal(oldSnap.rowsRead, 0);
      assert.equal(oldSnap.sqlCalls, 2);

      await runners.runAgentFollowups({ DB: instFull.db });
      await runners.runAgentAutoInbox({ DB: instFull.db });
      const fullSnap = instFull.snapshot();
      assert.equal(fullSnap.sqliteMasterCalls, 0);
      assert.equal(fullSnap.errorCalls, 0);
      assert.equal(fullSnap.sqlCalls, 5);
    }

    // Migrate hOld in-place to 0050 without restarting the Worker: immediate recovery on next call
    await hOld.migrate("0050_agent_inbox_automation.sql");
    instOld.snapshot();
    await runners.runAgentFollowups({ DB: instOld.db });
    await runners.runAgentAutoInbox({ DB: instOld.db });
    const recoveredSnap = instOld.snapshot();
    assert.equal(recoveredSnap.sqliteMasterCalls, 0);
    assert.equal(recoveredSnap.errorCalls, 0);
    assert.equal(recoveredSnap.sqlCalls, 5);
  } finally {
    await hInit.close();
    await hOld.close();
    await hFull.close();
  }
});

test("transient D1 errors and non-target table errors propagate without being treated or cached as missing table", async () => {
  const runners = await loadRunners("errors");
  const h = await createHarness();
  try {
    const busyOpts = { failNext: new Error("D1_ERROR: database is locked: SQLITE_BUSY") };
    const inst = instrumentD1(h.db, busyOpts);
    await assert.rejects(() => runners.runAgentFollowups({ DB: inst.db }), /SQLITE_BUSY/);
    inst.snapshot();

    const wrongTableOpts = { failNext: new Error("D1_ERROR: no such table: retention_policy: SQLITE_ERROR") };
    const inst2 = instrumentD1(h.db, wrongTableOpts);
    await assert.rejects(() => runners.runAgentAutoInbox({ DB: inst2.db }), /retention_policy/);
    inst2.snapshot();

    // Immediately recovers on next healthy tick
    await runners.runAgentFollowups({ DB: inst.db });
    await runners.runAgentAutoInbox({ DB: inst.db });
    const okSnap = inst.snapshot();
    assert.equal(okSnap.errorCalls, 0);
    assert.equal(okSnap.sqlCalls, 5);
    assert.equal(okSnap.sqliteMasterCalls, 0);
  } finally {
    await h.close();
  }
});

test("in-place migration recovery dispatches real queued follow-ups and due auto-inbox without Worker restart", async () => {
  const auto = await autoInboxFixture({ through: "0049_agent_inbox_capacity.sql" });
  const follow = await agentFollowupsFixture();
  try {
    await auto.tick();
    assert.equal(auto.opens.length, 0);
    await auto.h.migrate("0050_agent_inbox_automation.sql");
    expect(await auto.configure());
    await auto.tick();
    assert.equal(auto.opens.length, 1);

    const task = expect(await follow.enqueue(), 201).task;
    await follow.run();
    const queued = expect(await follow.followup(task.id, await follow.followupInput(task.id)), 201).followup;
    await follow.run();
    assert.equal(expect(await follow.followupRead(queued.id)).followup.state, "accepted");
  } finally {
    await auto.close();
    await follow.close();
  }
});
