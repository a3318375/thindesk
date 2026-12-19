import { deskEnv } from "./environment.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { agents } from "./agents.ts";

const exec = promisify(execFile);

export async function fetchGoResource(resource: "models" | "usage") {
  const pi = deskEnv("PI") || agents.find(agent => agent.name === "Pi CLI")?.executable;
  if (!pi) throw Error("未找到 Pi CLI");
  const { stdout } = await exec(pi, ["auth", "print-api-key", "--provider", "opencode-go"], { timeout: 5000 });
  const key = stdout.trim();
  if (!key) throw Error("未配置 OpenCode Go 凭据");
  const response = await fetch("https://opencode.ai/inference/go/v1/" + resource, {
    headers: { Authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error("OpenCode Go 请求失败");
  return response.json();
}
