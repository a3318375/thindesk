export interface CodexQuotaWindow {
  durationMinutes: number | null;
  remainingPercent: number;
  /** Unix timestamp in seconds, as reported by Codex. */
  resetsAt: number | null;
}
