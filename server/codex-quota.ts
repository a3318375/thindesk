import type { CodexQuotaWindow } from "../shared/codex-quota.ts";
import { cliRpc } from "./cli-rpc.ts";

interface NativeWindow {
  usedPercent?: number;
  windowDurationMins?: number;
  resetsAt?: number;
}

interface NativeSnapshot {
  limitId?: string | null;
  primary?: NativeWindow | null;
  secondary?: NativeWindow | null;
}

interface RateLimits {
  rateLimits?: NativeSnapshot;
  rateLimitsByLimitId?: Record<string, NativeSnapshot>;
}

function quotaWindows(response: RateLimits): CodexQuotaWindow[] {
  const snapshot = response?.rateLimitsByLimitId?.codex ?? response?.rateLimits;
  if (!snapshot || (snapshot.limitId && snapshot.limitId !== "codex")) return [];
  const windows: CodexQuotaWindow[] = [];
  for (const window of [snapshot.primary, snapshot.secondary]) {
    const used = window?.usedPercent;
    if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) continue;
    windows.push({
      remainingPercent: 100 - used,
      durationMinutes: window?.windowDurationMins || null,
      resetsAt: window?.resetsAt || null,
    });
  }
  return windows;
}

let cached: Promise<CodexQuotaWindow[]> | undefined;
let expiresAt = 0;

export function readCodexQuota() {
  if (!cached || Date.now() >= expiresAt) {
    expiresAt = Date.now() + 60_000;
    cached = cliRpc("codex", process.cwd(), "account/rateLimits/read")
      .then(quotaWindows)
      .catch(() => []);
  }
  return cached;
}
