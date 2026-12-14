export const defaultCodexIdleMinutes = 10;
export const codexIdleChoices = [0, 5, 10, 30, 60, -1] as const;
export function validCodexIdleMinutes(value: unknown): value is number {
  return codexIdleChoices.some(minutes => minutes === value);
}
