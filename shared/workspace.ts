import type { AgentQuestion, AgentRequest, AgentResponse } from "./interactions.ts";
import type { ImChannel, ImReplyContext } from "./im.ts";
import type { AgentId, ModelSelection } from "./models.ts";
export type TokenBreakdown = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
};
export type TokenUsage = {
  total: TokenBreakdown;
  last: TokenBreakdown;
  modelContextWindow?: number | null;
};
export type SubagentTask = {
  state: "waiting" | "working" | "done" | "failed" | "cancelled" | "closed" | "unknown";
  path?: string;
  model?: string;
  effort?: string;
  requestedModel?: string;
  requestedEffort?: string;
};
export type ActivityEntry = {
  id: string;
  kind: "commentary" | "reasoning" | "tool" | "plan" | "subagent" | "question" | "image";
  /** Filename of a generated image in this run's reply-images archive. */
  imageFile?: string;
  /** Keep earlier commentary in the activity log after the conversation moves on. */
  beforeSteer?: boolean;
  questions?: AgentQuestion[];
  subagent?: SubagentTask;
  label: string;
  text?: string;
  files?: { path: string; added?: number; removed?: number }[];
  target?: string;
  action?: "read" | "edit" | "run" | "search" | "tool";
  toolType?: "terminal" | "diff" | "tool";
  toolName?: string;
  /** Local time when the worker first observed this event. */
  observedAt?: number;
  commandActions?: { type: "read" | "listFiles" | "search" | "unknown"; command?: string; path?: string; name?: string; query?: string }[];
  command?: string;
  exitCode?: number;
  durationMs?: number;
  truncated?: boolean;
  plan?: { step: string; status: "pending" | "inProgress" | "completed" }[];
  output?: string;
  hasOutput?: boolean;
  outputVersion?: string;
  status?: "running" | "complete" | "error";
};
export type Message = {
  requests?: AgentRequest[];
  interruptedTextPrefix?: string;
  questionReplies?: Record<string, AgentResponse & { promptText?: string }>;
  steered?: boolean;
  /** ID of the accepted user input immediately following this saved assistant progress. */
  progressBeforeSteer?: string;
  /** Archive owner, not an independently executable assistant run. */
  progressRunId?: string;
  compaction?: { status: "running" | "complete" | "error"; detail?: string };
  runId?: string;
  runBaseline?: TokenBreakdown | null;
  origin?: "web" | ImChannel;
  im?: { routeId: string; context: ImReplyContext };
  /** Native output count for this run, available before the session totals arrive. */
  reportedOutputTokens?: number;
  tokenUsage?: TokenBreakdown;
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: number;
  attachments?: (string | { id: string; name: string })[];
  reasoning?: string;
  activity?: ActivityEntry[];
  startedAt?: number;
  finishedAt?: number;
  runStatus?: "complete" | "cancelled" | "error";
  runError?: string;
  command?: string;
  hasCommand?: boolean;
  commandVersion?: string;
  approval?: "pending" | "approved" | "denied";
};
export type QueuedMessage = {
  steering?: boolean;
  steeringNote?: string;
  origin?: "web" | ImChannel;
  im?: { routeId: string; context: ImReplyContext };
  id: string;
  text: string;
  attachments: { id: string; name: string }[];
  mode: string;
  permission: string;
  agent: AgentId;
  model: string;
  effort?: string;
  fastMode?: boolean;
  createdAt: number;
};
export type Session = {
  id: string;
  workspace: string;
  title: string;
  mode?: string;
  channel?: ImChannel;
  sampleUsage?: {
    tokens: number[];
    seconds: number[];
    cached: number;
    costUSD: number;
    skill: string;
  };
  archived?: boolean;
  // Personal chats share the assistant UI, but only the original session receives IM.
  personal?: { portrait?: number; fromProject?: boolean };
  updatedAt?: number;
  running?: boolean;
  codexThread?: string;
  piSession?: string;
  agent?: AgentId;
  model?: string;
  effort?: string;
  fastMode?: boolean;
  permission?: string;
  tokenUsage?: TokenUsage;
  queue?: QueuedMessage[];
  queueCount?: number;
  queuePaused?: boolean;
  queueError?: string;
  messages: Message[];
  // Response projections: counts cover the whole session; messages may be one page.
  messageCount?: number;
  messageOffset?: number;
  turnCount?: number;
  stepCount?: number;
  pendingApproval?: boolean;
  preview?: string;
  files?: Message["attachments"];
  historyLoaded?: boolean;
};
export type Job = {
  id: string;
  name: string;
  prompt: string;
  workspace: string;
  schedule: string;
  repeat: boolean;
  status: "已开启" | "已暂停" | "已结束";
};
export type Desk = {
  lastSelection?: ModelSelection & { runId: string };
  revision?: number;
  folders: string[];
  workspaces: string[];
  workspaceNames?: Record<string, string>;
  archivedWorkspaces?: string[];
  workspaceSessionOrder?: Record<string, string[]>;
  sessions: Session[];
  jobs: Job[];
};
export const PERSONAL_SESSION_ID = "personal-assistant";
export const isPersonal = (session: Session) =>
  session.id === PERSONAL_SESSION_ID || !!session.personal;
export const PORTRAIT_COUNT = 8;

export const emptyDesk: Desk = {
  folders: [],
  workspaces: [],
  sessions: [],
  jobs: [],
};

export const messageCountOf = (session: Session) =>
  session.messageCount ?? session.messages.length;

export const isRunReply = (message: Message) =>
  message.role === "assistant" && !message.progressBeforeSteer;

export const liveCommentary = (entries: ActivityEntry[]) =>
  entries.findLast(entry => entry.kind === "commentary" && !entry.beforeSteer && entry.text?.trim())?.text;

export const workspaceName = (desk: Desk, path: string) =>
  desk.workspaceNames?.[path] ||
  (path === "/" ? "主目录" : path.split("/").pop() || path);

export function messageBody(
  message: Pick<Message, "text" | "runStatus" | "runError" | "interruptedTextPrefix" | "activity" | "questionReplies">,
) {
  const notice =
    message.runStatus === "cancelled" ? "已停止生成。" : message.runError;
  let body = notice && message.text.endsWith(notice)
    ? message.text.slice(0, -notice.length).trimEnd()
    : message.text;
  if (message.interruptedTextPrefix && body.startsWith(message.interruptedTextPrefix))
    body = body.slice(message.interruptedTextPrefix.length).trimStart();
  // Async questions retain their CLI text for exports, IM and runner handoff.
  // The chat renders the corresponding structured item as an interactive form.
  const prompts = new Set<string>();
  for (const entry of message.activity || [])
    if (entry.kind === "question" && entry.text) prompts.add(entry.text);
  // Receipts also identify prompts from older workers that only streamed text.
  for (const reply of Object.values(message.questionReplies || {}))
    if (reply.promptText) prompts.add(reply.promptText);
  for (const prompt of prompts)
    body = body.replace(prompt, "").trim();
  return body;
}
