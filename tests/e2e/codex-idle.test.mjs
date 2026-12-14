import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitForNextRun, offerNextRun, writeCodexIdle, releaseChatProcess } from "../../server/codex-idle.ts";

test("空闲满十分钟才回收，另一会话不能取走驻留进程", async t => {
  const data = mkdtempSync(join(tmpdir(), "thindesk-idle-"));
  const run = join(data, "runs", "first");
  mkdirSync(run, { recursive: true });
  const controller = new AbortController();
  try {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const waiting = waitForNextRun(run, "chat-a", controller.signal);
    const ready = join(run, "codex-ready");
    assert.equal(offerNextRun(run, join(data, "runs", "next"), "chat-b", () => assert.fail()), false);
    t.mock.timers.tick(10 * 60_000 - 1);
    assert.ok(existsSync(ready));
    t.mock.timers.tick(1);
    assert.equal(await waiting, undefined);
    assert.ok(!existsSync(ready));
  } finally {
    controller.abort();
    rmSync(data, { recursive: true, force: true });
  }
});

test("一直驻留保留空闲进程，归档后可立即释放", async t => {
  const data = mkdtempSync(join(tmpdir(), "thindesk-idle-"));
  const run = join(data, "runs", "archive");
  mkdirSync(run, { recursive: true });
  const controller = new AbortController();
  try {
    writeCodexIdle(data, -1);
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    const waiting = waitForNextRun(run, "chat", controller.signal);
    t.mock.timers.tick(24 * 60 * 60_000);
    assert.ok(existsSync(join(run, "codex-ready")));
    releaseChatProcess(data, "archive");
    assert.equal(await waiting, undefined);
    assert.ok(!existsSync(join(run, "codex-ready")));
  } finally {
    controller.abort();
    rmSync(data, { recursive: true, force: true });
  }
});
