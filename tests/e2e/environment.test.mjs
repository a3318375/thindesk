import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { deskDirectory, deskEnv } from "../../server/environment.ts";

test("新安装用 YoyoDesk，升级沿用旧库，显式配置和新变量优先", t => {
  const home = mkdtempSync(join(tmpdir(), "yoyodesk-home-"));
  t.after(() => rmSync(home, {recursive:true, force:true}));
  const old = join(home, ".local/share/thindesk");
  const current = join(home, ".local/share/yoyodesk");
  t.mock.property(process, "env", {});
  assert.equal(deskDirectory(home), current);
  for (const folder of [old, current]) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "workspace.sqlite"), "");
    assert.equal(deskDirectory(home), folder);
  }
  process.env.THINDESK_DATA = old;
  assert.equal(deskDirectory(home), old);
  process.env.YOYODESK_DATA = home;
  assert.equal(deskDirectory(home), home);
  process.env.THINDESK_RUN_LAUNCHER = "systemd";
  assert.equal(deskEnv("RUN_LAUNCHER"), "systemd");
});
