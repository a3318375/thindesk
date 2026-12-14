import { useEffect, useState } from "react";
import { codexIdleChoices } from "../../../../shared/codex-idle";
import { useText } from "../../app/locale/text";
import { Choice } from "./Choice";

export function CodexIdleSetting() {
  const tr = useText();
  const [minutes, setMinutes] = useState<number>();
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const label = "Codex 空闲驻留时间";
  const labels = codexIdleChoices.map(n => {
    if (n === -1) return tr("一直驻留");
    return n === 0 ? tr("立即释放") : n + " " + tr("分钟");
  });
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/codex/idle", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error();
      setMinutes((await response.json()).minutes);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, []);
  async function change(value: string) {
    const next = codexIdleChoices[labels.indexOf(value)];
    setSaving(true);
    setError(false);
    try {
      const response = await fetch("/api/codex/idle?minutes=" + next, { method: "PUT" });
      if (!response.ok) throw Error();
      setMinutes((await response.json()).minutes);
    } catch { setError(true); } finally { setSaving(false); }
  }
  return <div className="option">
    <div>{tr(label)}<small>{tr("每个聊天独立计时，从任务结束起保留 Codex 进程。")}</small>
      {error && <small role="alert">{tr("无法读取或保存驻留时间")}</small>}</div>
    {minutes !== undefined && !saving
      ? <Choice label={label} options={labels} value={labels[codexIdleChoices.findIndex(n => n === minutes)]} onChange={change} />
      : <span>{saving ? tr("正在保存…") : "—"}</span>}
  </div>;
}
