import type { AgentRequest, AgentResponse } from "../shared/interactions.ts";
import {
  liveCommentary, messageBody,
  type ActivityEntry, type Message, type TokenUsage,
} from "../shared/workspace.ts";
export type AgentTurnOptions = {
  sessionId: string;
  cwd: string;
  thread?: string;
  permission: string;
  model?: string;
  effort?: string;
  fastMode?: boolean;
  sessionDirectory: string;
  prompt: string;
  history: Message[];
  files: { name: string; bytes: Buffer }[];
  onThread: (id: string) => void;
  onModel: (model: string, effort?: string) => void;
  onText: (text: string) => void;
  onActivity: (entries: ActivityEntry[]) => void;
  onOutputTokens?: (tokens: number) => void;
  onUsage: (usage: TokenUsage) => void;
  onRequest?: (request: AgentRequest, respond: (answer: AgentResponse) => void) => void;
  onResolved?: (id: string) => void;
  onCompaction?: (status: "running" | "complete" | "error", detail?: string) => void;
  onEnd: (notice?: string) => void;
};

export type SteerInput = {
  id: string;
  text: string;
  files: { name: string; bytes: Buffer }[];
  answeringQuestion?: boolean;
};
export type SteerCallback = (accepted: boolean, note?: string, progress?: string) => void;
export function steerProgress(text: string, activity: ActivityEntry[]) {
  const body = messageBody({ text, activity });
  return body.trim() ? body : liveCommentary(activity);
}
export type AgentControl = (() => void) & {
  steer?: (input: SteerInput, done: SteerCallback) => void;
};
