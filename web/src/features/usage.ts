import type { Session } from "../../../shared/workspace";

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const turnsOf = (s: Session) =>
  s.turnCount ?? s.messages.filter((m) => m.role === "user").length;
export const tokensOf = (s: Session) => sum(s.sampleUsage?.tokens ?? []);

export function turnOutputRate(session: Session) {
  const reply = session.messages.at(-1);
  if (reply?.role !== "assistant") return;
  const sample = !session.running && !session.tokenUsage && !reply.tokenUsage && reply.startedAt === undefined
    ? session.sampleUsage : undefined;
  const tokens = reply.tokenUsage?.outputTokens ?? reply.reportedOutputTokens ?? sample?.tokens[7];
  const end = reply.finishedAt ?? (session.running && !reply.runStatus ? session.updatedAt : undefined);
  const seconds = reply.startedAt !== undefined && end !== undefined
    ? (end - reply.startedAt) / 1000 : sample?.seconds[1];
  if (tokens === undefined || !Number.isFinite(tokens) || tokens < 0 ||
      seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return;
  return { tokens, seconds, perSecond: tokens / seconds, sample: Boolean(sample) };
}

const compactNumbers = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export const compact = (value: number) => compactNumbers.format(value);
export function elapsed(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60)
    return Math.floor(minutes / 60) + "h" + (minutes % 60) + "m";
  return minutes ? minutes + "m" + (seconds % 60) + "s" : seconds + "s";
}
export function localDay(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function offsetDay(iso: string, offset: number) {
  const date = new Date(iso + "T12:00:00");
  date.setDate(date.getDate() + offset);
  return localDay(date);
}
