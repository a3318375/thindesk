import { fetchGoResource } from "./opencode-go.ts";
import type { QuotaWindow } from "../shared/quota.ts";

const periods = ["rolling", "weekly", "monthly"] as const;
type Meter = { percent?: number; resetsAt?: string };
type Meters = Partial<Record<typeof periods[number], Meter>>;

export function goQuotaWindows(usage?: Meters): QuotaWindow[] {
  return periods.flatMap(period => {
    const meter = usage?.[period];
    const used = meter?.percent;
    if (typeof used !== "number" || !Number.isFinite(used) || used < 0 || used > 100) return [];
    const reset = Date.parse(meter?.resetsAt || "");
    return [{
      period, remainingPercent: 100 - used,
      durationMinutes: period === "rolling" ? 300 : period === "weekly" ? 10080 : null,
      resetsAt: Number.isFinite(reset) ? reset / 1000 : null,
    }];
  });
}

async function fetchGoQuota() {
  return goQuotaWindows((await fetchGoResource("usage")).usage);
}

let cached: Promise<QuotaWindow[]> | undefined;
let expiresAt = 0;
export function readGoQuota() {
  if (!cached || Date.now() >= expiresAt) {
    expiresAt = Date.now() + 60_000;
    cached = fetchGoQuota().catch(() => []);
  }
  return cached;
}
