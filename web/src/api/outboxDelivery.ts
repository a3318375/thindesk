import type { OutgoingMessage } from './outboxStore';

export type OutboxRow = OutgoingMessage & { waiting?: boolean };
type Entry = {
  item: OutgoingMessage;
  saved: Promise<void>;
  reply?: (accepted: boolean) => void;
};

// Exactly one head may be delivered per chat. A failed head stays in place, including after reload.
// The delivery policy knows nothing about React, IndexedDB, or the server's execution queue.
export class OutboxDelivery {
  private entries = new Map<string, Entry>();
  private busy = new Set<string>();
  private io: {
    save: (value: OutgoingMessage | string) => Promise<void>;
    deliver: (item: OutgoingMessage) => Promise<void>;
    publish: (rows: OutboxRow[]) => void;
  };
  constructor(io: OutboxDelivery['io']) { this.io = io; }

  private publish() {
    const paused = new Set<string>();
    this.io.publish(Array.from(this.entries.values(), ({item}) => {
      const waiting = paused.has(item.session);
      if (item.error) paused.add(item.session);
      return waiting ? { ...item, waiting } : item;
    }));
  }
  restore(items: OutgoingMessage[]) {
    for (const item of items.sort((a,b) => a.createdAt - b.createdAt)) {
      if (!this.entries.has(item.id)) this.entries.set(item.id, { item, saved: Promise.resolve() });
    }
    this.publish();
    for (const session of new Set(items.map(item => item.session))) void this.drain(session);
  }
  send(input: OutgoingMessage, pendingTurn: boolean): Promise<boolean> {
    const old = this.entries.get(input.id);
    if (old && !old.item.error) return Promise.resolve(false);
    const previous = Array.from(this.entries.values()).findLast(e => e.item.session === input.session);
    const item: OutgoingMessage = old ? { ...old.item, error: undefined } : {
      ...input, queued: !!input.queued || !!previous || pendingTurn,
      createdAt: Math.max(input.createdAt, previous ? previous.item.createdAt + 1 : 0),
    };
    const saved = this.io.save(item);
    // A blocked entry may not reach the head until much later; drain handles the error then.
    void saved.catch(() => {});
    const result = new Promise<boolean>(reply => this.entries.set(item.id, { item, saved, reply }));
    this.publish();
    void this.drain(item.session);
    return result;
  }
  private remove(id: string, accepted: boolean) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    void this.io.save(id).catch(() => {});
    entry.reply?.(accepted);
    this.publish();
    void this.drain(entry.item.session);
  }
  acknowledge(id: string) { this.remove(id, true); }
  discard(id: string) { if (this.entries.get(id)?.item.error) this.remove(id, false); }

  private async drain(session: string) {
    if (this.busy.has(session)) return;
    this.busy.add(session);
    try {
      for (;;) {
        const head = Array.from(this.entries.values()).find(e => e.item.session === session);
        if (!head || head.item.error) return;
        const {item} = head;
        try {
          await head.saved;
          if (!this.entries.has(item.id)) continue;
          await this.io.deliver(item);
          this.acknowledge(item.id);
        } catch (error) {
          if (!this.entries.has(item.id)) continue; // SSE already acknowledged this POST.
          head.item = { ...item, error: error instanceof Error ? error.message : '发送失败' };
          const saving = this.io.save(head.item).catch(() => {});
          this.publish(); head.reply?.(false);
          await saving;
          // Re-read the head: an acknowledgement, retry or discard may have arrived during the save.
        }
      }
    } finally { this.busy.delete(session); }
  }
}
