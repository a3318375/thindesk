import type { Session } from "./workspace.ts";

export type Move = "top" | "up" | "down" | "bottom" | "before" | "after";

// Sort a view, never the array that owns the native conversations.
export function orderedSessions(sessions: Session[], order?: string[]) {
  const ranks = new Map(order?.map((id, i) => [id, i]));
  return sessions.slice().sort((a, b) =>
    (ranks.get(a.id) ?? -1) - (ranks.get(b.id) ?? -1) ||
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
  );
}

// Only IDs from the supplied list can be moved or used as drop targets.
export function moveWithin(ids: string[], id: string, move: Move, target?: string) {
  const from = ids.indexOf(id);
  if (from < 0) return;
  const next = ids.slice();
  next.splice(from, 1);
  let to: number;
  switch (move) {
    case "top": to = 0; break;
    case "bottom": to = next.length; break;
    case "up": to = Math.max(0, from - 1); break;
    case "down": to = Math.min(next.length, from + 1); break;
    case "before":
    case "after":
      if (!target) return;
      to = next.indexOf(target);
      if (to < 0) return;
      if (move === "after") to++;
      break;
    default: return;
  }
  next.splice(to, 0, id);
  return next;
}
