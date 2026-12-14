import { useEffect, useState } from 'react';
import type { Desk, Session } from '../../../shared/workspace';
import { deskRequest, encodeAttachments } from './desk';
import { OutboxDelivery, type OutboxRow } from './outboxDelivery';
import { saveOutgoing, savedMessages, type OutgoingMessage } from './outboxStore';
export { clientId } from './outboxStore';
export type { OutgoingMessage } from './outboxStore';
export type { OutboxRow } from './outboxDelivery';

export function hasReceipt(session: Session | undefined, id: string) {
  return session?.queue?.some(item => item.id === id) || session?.messages.some(item => item.id === id);
}
export function hasPendingTurn(session?: Session) {
  return !!(session?.running || session?.queue?.length || session?.queueCount);
}

export function useMessageOutbox(desk: Desk, applyDesk: (desk: Desk) => void) {
  const [messages, setMessages] = useState<OutboxRow[]>([]);
  const [ready, setReady] = useState(false);
  const [delivery] = useState(() => new OutboxDelivery({
    save: saveOutgoing,
    publish: setMessages,
    async deliver(item) {
      const attachments = await encodeAttachments(item.files);
      const view = location.hash.slice(1);
      const result = await deskRequest({
        action: 'message', clientMessageId: item.id,
        ...(item.newSession ? { newSessionId: item.session } : { session: item.session }),
        workspace: item.workspace, text: item.text, attachments,
        mode: item.mode, permission: item.permission, agent: item.agent, model: item.model,
        effort: item.effort, fastMode: item.fastMode, immediate: item.immediate,
      });
      if (view === location.hash.slice(1)) applyDesk(result);
    },
  }));
  useEffect(() => {
    let alive = true;
    void savedMessages().then(saved => { if (alive) delivery.restore(saved); })
      .catch(() => {}).finally(() => { if (alive) setReady(true); });
    return () => { alive = false; };
  }, [delivery]);
  useEffect(() => {
    for (const item of messages) {
      if (hasReceipt(desk.sessions.find(s => s.id === item.session), item.id)) delivery.acknowledge(item.id);
    }
  }, [desk, messages, delivery]);
  return {
    messages, ready,
    send: (item: OutgoingMessage) => delivery.send(item, hasPendingTurn(desk.sessions.find(s => s.id === item.session))),
    remove: (id: string) => delivery.discard(id),
  };
}
