export interface QuotaWindow {
  period?: "rolling" | "weekly" | "monthly";
  durationMinutes: number | null;
  remainingPercent: number;
  /** Unix timestamp in seconds, as reported by the provider. */
  resetsAt: number | null;
}
