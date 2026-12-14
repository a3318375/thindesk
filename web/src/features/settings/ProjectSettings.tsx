import { useState } from "react";
import { workspaceName, type Desk } from "../../../../shared/workspace";
import { useText } from "../../app/locale/text";
import { Input, Switch } from "../../components/ui";

export function ProjectSettings({ desk, setArchived }: {
  desk: Desk;
  setArchived: (path: string, archived: boolean) => Promise<Desk>;
}) {
  const tr = useText();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const term = query.trim().toLowerCase();
  const projects = desk.workspaces.filter(path =>
    [workspaceName(desk, path), path].some(value => value.toLowerCase().includes(term)));
  async function toggle(path: string, visible: boolean) {
    setPending(path);
    setError("");
    try {
      await setArchived(path, !visible);
    } catch (e) {
      setError(String(e));
    } finally {
      setPending("");
    }
  }
  return (
    <section className="projectSettings">
      <h2>{tr("项目管理")}</h2>
      <p>{tr("关闭即归档，打开即恢复。会话保留，任务照常运行。")}</p>
      <Input type="search" aria-label={tr("搜索项目")} placeholder={tr("搜索项目")}
        value={query} onChange={event => setQuery(event.target.value)} />
      {error && <p role="alert">{error}</p>}
      {projects.map(path => {
        const name = workspaceName(desk, path);
        return (
          <label className="option" key={path}>
            <span>{name}<small>{path}</small></span>
            <Switch aria-label={name} title={path} disabled={!!pending}
              checked={!desk.archivedWorkspaces?.includes(path)}
              onChange={visible => void toggle(path, visible)} />
          </label>
        );
      })}
      {!projects.length && <p>{tr(term ? "没有匹配的项目" : "暂无项目")}</p>}
    </section>
  );
}
