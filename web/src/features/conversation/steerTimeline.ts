import type { Message } from "../../../../shared/workspace";

// A single native reply owns its logs and requests, even when the web transcript
// contains several accepted user inputs before that reply. Keep its ID for
// request actions and lazy log reads, and partition only its visible events.
export function steerTimeline(messages: Message[]) {
  const before = new Map<string, Message>();
  const after = new Map<string, Message>();
  let inputs: Message[] = [];
  for (const reply of messages) {
    if (reply.role === "user") {
      if (!reply.steered) inputs = [];
      else if (reply.createdAt !== undefined) inputs.push(reply);
      continue;
    }
    if (reply.progressBeforeSteer || !inputs.length) continue;
    function segment(time?: number) {
      if (time === undefined) return;
      const input = inputs.find(input => time <= input.createdAt!);
      if (!input) return;
      let prior = before.get(input.id);
      if (!prior) {
        prior = { id: reply.id, role: "assistant", text: "", activity: [], requests: [], questionReplies: reply.questionReplies };
        before.set(input.id, prior);
      }
      return prior;
    }
    const activity = reply.activity?.filter(entry => {
      const prior = segment(entry.observedAt);
      if (prior) prior.activity!.push(entry);
      return !prior;
    });
    const requests = reply.requests?.filter(request => {
      const prior = segment(request.observedAt);
      if (prior) prior.requests!.push(request);
      return !prior;
    });
    after.set(reply.id, { ...reply, activity, requests });
    inputs = [];
  }
  return { before, after };
}
