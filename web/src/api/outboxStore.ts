import type { AgentId } from "../../../shared/models";

export type OutgoingMessage = {
  id: string;
  session: string;
  newSession: boolean;
  workspace: string;
  createdAt: number;
  text: string;
  files: File[];
  mode: string;
  permission: string;
  agent: AgentId;
  model: string;
  immediate?: boolean;
  /** Keep a follow-up in the composer queue until its server receipt arrives. */
  queued?: boolean;
  effort?: string;
  fastMode?: boolean;
  error?: string;
};

// getRandomValues also works when ThinDesk is served over plain LAN HTTP.
export function clientId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
}

let database: Promise<IDBDatabase> | undefined;
function openOutbox() {
  return database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("thindesk-outbox", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("messages", { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { database = undefined; reject(req.error); };
  });
}
export async function savedMessages(): Promise<OutgoingMessage[]> {
  const db = await openOutbox();
  return new Promise((resolve, reject) => {
    const req = db.transaction("messages").objectStore("messages").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function saveOutgoing(value: OutgoingMessage | string) {
  const db = await openOutbox();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("messages", "readwrite");
    const store = tx.objectStore("messages");
    if (typeof value === "string") store.delete(value);
    else store.put(value);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
