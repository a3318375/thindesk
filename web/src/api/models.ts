import { useEffect, useSyncExternalStore } from "react";
import type { AgentModels } from "../../../shared/models";

type Catalog = { groups: AgentModels[]; loading: boolean; error: string };
let catalog: Catalog = { groups: [], loading: false, error: "" };
let pending: Promise<AgentModels[]> | undefined;
let fetchedAt = 0;
const listeners = new Set<() => void>();
function publish(next: Catalog) {
  catalog = next;
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function readModels(refresh = false) {
  if (pending) return pending;
  if (!refresh && catalog.groups.length && Date.now() - fetchedAt < 60_000) return Promise.resolve(catalog.groups);
  publish({ ...catalog, loading: true, error: "" });
  pending = fetch(refresh ? "/api/models?refresh=1" : "/api/models")
    .then(async response => {
      if (!response.ok) throw Error("模型列表加载失败");
      const groups: AgentModels[] = await response.json();
      fetchedAt = Date.now();
      publish({ groups, loading: false, error: "" });
      return groups;
    })
    .catch(error => {
      publish({ ...catalog, loading: false, error: "无法获取模型，请重试" });
      throw error;
    })
    .finally(() => { pending = undefined; });
  return pending;
}
export function useModels() {
  const snapshot = useSyncExternalStore(subscribe, () => catalog);
  useEffect(() => { void readModels().catch(() => {}); }, []);
  return snapshot;
}
