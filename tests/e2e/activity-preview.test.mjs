import assert from "node:assert/strict";
import test from "node:test";
import { activityStepLabel, recentToolSteps } from "../../web/src/features/conversation/activityPreview.ts";

test("运行简报显示文件名，组合命令保留为同一步，脚本和重定向保留到详情", () => {
  const terminal = command => activityStepLabel({ kind: "tool", toolType: "terminal", command });
  assert.equal(terminal('/bin/bash -lc "cat \'docs/UI guide.md\'"'), "读取 UI guide.md");
  assert.equal(terminal("sed -n '20,40p' web/Activity.tsx"), "读取 Activity.tsx");
  assert.equal(terminal("cat a.md b.md c.md"), "读取 a.md 等 3 个文件");
  assert.equal(terminal("rg -n TODO src | head -10"), "搜索「TODO」 等 2 项操作");
  assert.equal(terminal("/bin/bash -lc 'git status --short --branch\nls web/src/features/conversation\ncat shared/activities.ts'"), "查看 Git 状态 等 3 项操作");
  assert.equal(activityStepLabel({ command: "opaque", commandActions: [{ type: "search", query: "Activity" }] }), "搜索「Activity」");
  assert.equal(terminal("cat a.md > b.md"), "执行命令");
  assert.equal(terminal("cat README.md\nls"), "读取 README.md 等 2 项操作");
  assert.equal(terminal("sed -i s/a/b/ worker.js"), "运行 sed");
  assert.equal(activityStepLabel({ action: "read", toolName: "read", target: "dir/worker.js" }), "读取 worker.js");
  assert.equal(activityStepLabel({ action: "read", toolName: "grep", target: "docs" }), "搜索文本 docs");
});

test("五行运行简报保留并行中的较早步骤，并按原始顺序展示最近工具", () => {
  const tools = Array.from({ length: 7 }, (_, i) => ({ id: String(i), kind: "tool", status: "complete" }));
  tools[0].status = "running";
  tools[5].status = "error";
  const entries = [tools[0], { kind: "commentary" }, ...tools.slice(1), { kind: "question" }];
  assert.deepEqual(recentToolSteps(entries), [tools[0], ...tools.slice(3)]);
  assert.deepEqual(recentToolSteps(tools.map(entry => ({ ...entry, status: "running" }))).map(entry => entry.id),
    ["2", "3", "4", "5", "6"]);
});
