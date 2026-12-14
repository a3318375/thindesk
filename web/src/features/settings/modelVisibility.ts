import type { AgentId, AgentModels } from "../../../../shared/models";

export type VisibleModels = Record<AgentId, string[]>;
export const modelPreference = "聊天模型";

export function unavailableGoModel(id: string, group?: AgentModels) {
  return !!group && id.startsWith("opencode-go/") && !group.models.some(model => model.id === id);
}

export function modelChoices(group: AgentModels) {
  const models = group.models.filter(model => model.id);
  if (group.defaultModel && !group.defaultModel.startsWith("opencode-go/") && !models.some(model => model.id === group.defaultModel)) {
    const id = group.defaultModel;
    const split = group.id === "pi" ? id.indexOf("/") : -1;
    models.unshift({ id, name: id.slice(split + 1), provider: split < 0 ? undefined : id.slice(0, split) });
  }
  return group.defaultModel ? models : [...group.models];
}

export function readVisibleModels(value: string | undefined, groups: AgentModels[]): VisibleModels {
  let saved: Partial<VisibleModels> | undefined;
  try {
    const parsed = value && JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) saved = parsed;
  } catch { /* Start with the CLI defaults if the stored preference is unreadable. */ }
  const result: VisibleModels = { codex: [], pi: [] };
  for (const agent of ["codex", "pi"] as const) {
    const ids = saved?.[agent];
    if (Array.isArray(ids) && ids.every(id => typeof id === "string")) {
      result[agent] = [...new Set(ids)];
      continue;
    }
    const group = groups.find(group => group.id === agent);
    if (!group?.available) continue;
    // The previous switch-based settings omitted the agent key to mean "all".
    result[agent] = saved ? modelChoices(group).map(model => model.id) : [group.defaultModel || ""];
  }
  return result;
}
