import test from "node:test";
import assert from "node:assert/strict";
import { codexInteraction, piInteraction } from "../../server/interactions.ts";

test("审批保留原生参数边界，允许和拒绝各自回传到申请的运行器", () => {
  const command = "printf '%s\\n' 'first\nsecond'";
  const reason = "测试多行\n说明";
  const request = codexInteraction("item/commandExecution/requestApproval", "cmd", {
    reason, command, cwd: "/work", additionalPermissions: {network: {enabled: true}},
  });
  assert.equal(request.request.detail, reason);
  assert.equal(request.request.approvalDetails.command, command);
  assert.equal(request.request.approvalDetails.cwd, "/work");
  assert.deepEqual(JSON.parse(request.request.approvalDetails.permissions), {network: {enabled: true}});
  assert.deepEqual(request.result({ approved: false }), {decision: "decline"});
  const file = codexInteraction("item/fileChange/requestApproval", "file", { grantRoot: "/work/file" });
  assert.equal(file.request.approvalDetails.grantRoot, "/work/file");
  const permissions = { fileSystem: { read: ["/work"] } };
  const grant = codexInteraction("item/permissions/requestApproval", "read", { permissions });
  assert.deepEqual(JSON.parse(grant.request.approvalDetails.permissions), permissions);
  assert.deepEqual(grant.result({ approved: true }), { permissions, scope: "turn" });
  assert.deepEqual(grant.result({ approved: false }), { permissions: {}, scope: "turn" });
  const pi = piInteraction({ id: "confirm", method: "confirm", title: "确认继续？", message: reason });
  assert.deepEqual(pi.approvalDetails, { tool: "confirm" });
  assert.equal(pi.detail, reason);
});
