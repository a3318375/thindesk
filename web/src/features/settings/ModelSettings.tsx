import { useRef, useState } from "react";
import { Plus, RefreshCw, Search, X } from "lucide-react";
import type { AgentId, AgentModels } from "../../../../shared/models";
import { readModels, useModels } from "../../api/models";
import { Dialog } from "../../components/Overlay";
import { Button, Checkbox, Input } from "../../components/ui";
import { ModelIcon } from "../../components/ModelIcon";
import { modelChoices, readVisibleModels, unavailableGoModel, type VisibleModels } from "./modelVisibility";

function providerName(agent: AgentId, provider?: string) {
  if (!provider) return agent === "codex" ? "OpenAI" : "当前 CLI 配置";
  const names: Record<string, string> = {
    openai: "OpenAI", "openai-codex": "OpenAI Codex", opencode: "OpenCode", "opencode-go": "OpenCode Go",
  };
  return names[provider] || provider;
}

function AddModels({ groups, selected, loading, error, apply, close, trigger }: {
  groups: AgentModels[];
  selected: VisibleModels;
  loading: boolean;
  error: string;
  apply: (next: VisibleModels) => void;
  close: () => void;
  trigger: HTMLButtonElement | null;
}) {
  const [chosenAgent, setAgent] = useState<AgentId>();
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<VisibleModels>({ codex: [], pi: [] });
  const group = groups.find(g => g.available && g.id === chosenAgent) ?? groups.find(g => g.available);
  const agent = group?.id ?? "codex";
  const models = group?.available ? modelChoices(group) : [];
  const providers = [...new Set(models.map(model => model.provider || ""))];
  const provider = providers.includes(source) ? source : providers[0];
  const query = search.trim().toLowerCase();
  const matches = models.filter(m => (m.provider || "") === provider && (m.name + " " + m.id).toLowerCase().includes(query));
  const remaining = matches.filter(m => !selected[agent].includes(m.id));
  const allChecked = remaining.length > 0 && remaining.every(m => draft[agent].includes(m.id));

  function toggle(ids: string[], on: boolean) {
    setDraft(previous => {
      const next = new Set(previous[agent]);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return { ...previous, [agent]: [...next] };
    });
  }
  // Refreshing the catalog can remove a candidate while the dialog is open.
  const next = { ...selected };
  let count = 0;
  for (const g of groups) {
    if (!g.available) continue;
    const additions = modelChoices(g).filter(m => draft[g.id].includes(m.id) && !selected[g.id].includes(m.id));
    next[g.id] = [...selected[g.id], ...additions.map(m => m.id)];
    count += additions.length;
  }
  return (
    <Dialog title="添加模型" close={close} returnFocus={trigger} className="addModelsDialog">
      <header>
        <h2>添加模型</h2>
        <Button variant="ghost" aria-label="重新获取模型" title="重新获取模型" disabled={loading}
          onClick={() => void readModels(true).catch(() => {})}><RefreshCw size={16} /></Button>
      </header>
      <div className="modelSources">
        <label>Agent
          <select aria-label="Agent" value={agent} onChange={e => { setAgent(e.target.value as AgentId); setSource(""); setSearch(""); }}>
            {groups.map(g => <option key={g.id} value={g.id} disabled={!g.available}>{g.name}{!g.available && "（未安装）"}</option>)}
          </select>
        </label>
        <label>供应商
          <select aria-label="供应商" value={provider ?? ""} disabled={providers.length < 2}
            onChange={e => { setSource(e.target.value); setSearch(""); }}>
            {providers.map(p => <option key={p} value={p}>{providerName(agent, p)}</option>)}
          </select>
        </label>
      </div>
      <label className="modelFilter"><Search size={15} />
        <Input aria-label="搜索模型" placeholder="搜索模型" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      {(error || group?.error) && <p role="alert">{error || group?.error}</p>}
      <div className="modelBulk">
        <Checkbox disabled={!remaining.length} checked={allChecked || (remaining.some(m => draft[agent].includes(m.id)) ? "indeterminate" : false)}
          onChange={on => toggle(remaining.map(m => m.id), on)}>{query ? "全选搜索结果" : "全选"}</Checkbox>
        <small>{matches.length} 个模型</small>
      </div>
      <div className="modelCandidates">
        {matches.map(m => {
          const added = selected[agent].includes(m.id);
          return <Checkbox key={m.id} aria-label={m.id || m.name} checked={added || draft[agent].includes(m.id)}
            disabled={added} onChange={on => toggle([m.id], on)}>
            <span>{m.name}</span>{added && <small>已添加</small>}
          </Checkbox>;
        })}
        {!matches.length && <p role="status">{loading ? "正在获取模型…" : query ? "没有匹配的模型" : "暂无可选模型"}</p>}
      </div>
      <footer>
        <Button variant="ghost" onClick={close}>取消</Button>
        <Button variant="primary" disabled={!count || loading} onClick={() => apply(next)}>
          {count ? `添加到已选模型（${count}）` : "添加到已选模型"}
        </Button>
      </footer>
    </Dialog>
  );
}

export function ModelSettings({ preference, change }: {
  preference?: string;
  change: (next: VisibleModels) => void;
}) {
  const { groups, loading, error } = useModels();
  const selected = readVisibleModels(preference, groups);
  const visibleGroups = groups.map(group => ({
    group, ids: selected[group.id].filter(id => !unavailableGoModel(id, group)),
  })).filter(({ ids }) => ids.length);
  const [adding, setAdding] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <section className="modelSettings">
      <header>
        <h2>已选模型</h2>
        <Button variant="primary" ref={trigger} onClick={() => setAdding(true)}><Plus size={15} />添加模型</Button>
      </header>
      {error && <p role="alert">{error}</p>}
      {visibleGroups.map(({ group, ids }) => {
        const models = new Map(modelChoices(group).map(model => [model.id, model]));
        return <section className="modelSettingsGroup" key={group.id} aria-label={group.name + " 已选模型"}>
          <header><h3>{group.name}</h3><small>{ids.length}</small>
            {ids.length > 1 && <Button variant="ghost" className="clearModels" onClick={() => change({ ...selected, [group.id]: [] })}>清空</Button>}
          </header>
          {ids.map(id => {
            const model = models.get(id);
            const name = model?.name || id || "CLI 默认模型";
            return <div className="modelSettingsRow" key={id}>
              <ModelIcon agent={group.id} provider={model?.provider} />
              <span><span>{name}</span><small>{group.available && model ? providerName(group.id, model.provider) : "当前目录不可用"}</small></span>
              <Button variant="ghost" aria-label={"移除 " + name} title="移除" onClick={() => change({
                ...selected, [group.id]: selected[group.id].filter(item => item !== id),
              })}><X size={15} /></Button>
            </div>;
          })}
        </section>;
      })}
      {!visibleGroups.length && !error && <p>{loading ? "正在读取模型…" : "还没有已选模型"}</p>}
      {adding && <AddModels groups={groups} selected={selected} loading={loading} error={error} trigger={trigger.current}
        close={() => setAdding(false)} apply={next => { change(next); setAdding(false); }} />}
    </section>
  );
}
