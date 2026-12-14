export type AgentId = "codex" | "pi";
export type ModelSelection = { agent: AgentId; model: string; effort?: string; fastMode?: boolean };
export type AgentModel = { id: string; name: string; provider?: string; efforts?: string[]; defaultEffort?: string; supportsFast?: boolean };
export type AgentModels = {
  id: AgentId;
  name: string;
  available: boolean;
  models: AgentModel[];
  defaultModel?: string;
  error?: string;
};
