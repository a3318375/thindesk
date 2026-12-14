import type { DatabaseSync } from 'node:sqlite';
import type { Session } from '../shared/workspace.ts';

export const validClientId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);

// Presence acknowledges the POST, not that the queued task should still execute.
// Keep only IDs, even after removal; remember() participates in the caller's transaction.
export function webMessageReceipts(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS web_message_receipts (
    session TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(session,id)) WITHOUT ROWID`);
  const insert = db.prepare('INSERT OR IGNORE INTO web_message_receipts VALUES (?,?)');
  const known = db.prepare('SELECT 1 FROM web_message_receipts WHERE session=? AND id=?');
  const historical = db.prepare('SELECT 1 FROM desk_messages WHERE session=? AND id=?');
  return {
    has(sessionId: string, id: string, session?: Session) {
      return !!known.get(sessionId,id) || !!session?.queue?.some(q => q.id === id) || !!historical.get(sessionId,id);
    },
    remember(sessionId: string, id: string) { insert.run(sessionId,id); },
  };
}
