import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Workers receive their environment after module loading, so read it on demand.
export function deskEnv(key: "DATA" | "PERSONAL_DIR" | "RUN_LAUNCHER" | "CODEX" | "PI") {
  return process.env["YOYODESK_" + key] || process.env["THINDESK_" + key];
}

export function deskDirectory(home = homedir()) {
  const explicit = deskEnv("DATA");
  if (explicit) return explicit;
  const current = join(home, ".local/share/yoyodesk");
  const legacy = join(home, ".local/share/thindesk");
  return !existsSync(join(current, "workspace.sqlite")) && existsSync(join(legacy, "workspace.sqlite"))
    ? legacy : current;
}
