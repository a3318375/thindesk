import { useState } from "react";
import { Check, Shuffle } from "lucide-react";
import { PERSONAL_SESSION_ID, type Desk, type Session } from "../../../../shared/workspace";
import { Dialog } from "../../components/Overlay";
import { Button, Input } from "../../components/ui";
import { useText } from "../../app/locale/text";
import { agentName, portraitNames, Portrait } from "./Portrait";

type Props = {
  current: Session;
  create: boolean;
  act: (op: Record<string, unknown>) => Promise<Desk>;
  select: (session: Session) => void;
  close: () => void;
};
export function PersonalDialog({ current, create, act, select, close }: Props) {
  const tr = useText();
  const [name, setName] = useState(create ? "" : current.title);
  const [portrait, setPortrait] = useState(create ? undefined : current.personal?.portrait);
  const [agent, setAgent] = useState(agentName(current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState(false);
  const title = tr(remove ? "删除会话" : create ? "新建助手会话" : "编辑助手会话");
  async function submit() {
    setBusy(true);
    try {
      const desk = await act(remove ? { action: "delete-session", session: current.id } : {
        action: create ? "create-personal" : "edit-personal",
        session: create ? undefined : current.id, name: name.trim(), portrait, agent: agent.toLowerCase(),
      });
      if (create) select(desk.sessions[0]);
      if (remove) select(desk.sessions.find(s => s.id === PERSONAL_SESSION_ID)!);
      close();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} close={close} className="formDialog personalDialog">
      <h2>{title}</h2>
      <form onSubmit={event => { event.preventDefault(); void submit(); }}>
        {remove ? <p>{tr("将永久删除此会话及其消息")}「{current.title}」</p> : <>
          <Input autoFocus aria-label={tr("会话名称")} placeholder={tr("会话名称")} required maxLength={160}
            value={name} onChange={event => setName(event.target.value)} />
          {create && <div className="personalAgents">
            {["Codex", "Pi"].map(value => <button key={value} type="button" aria-pressed={agent === value}
              onClick={() => setAgent(value)}>{value}</button>)}
          </div>}
          <div className="personalAvatarLabel">
            <strong>{tr("会话头像")}</strong>
            <button type="button" aria-pressed={portrait === undefined} onClick={() => setPortrait(undefined)}>
              <Shuffle size={14} />{tr("跟随模型")}{portrait === undefined && <Check size={14} />}
            </button>
          </div>
          <div className="personalPicker">
            {portraitNames.map((label, i) => <button type="button" key={label} aria-label={label}
              title={label} aria-pressed={i === portrait} onClick={() => setPortrait(i)}>
              <Portrait index={i} />
            </button>)}
          </div>
          {!create && current.personal?.fromProject &&
            <p className="personalSource">{tr("原工作目录")} · {current.workspace}</p>}
        </>}
        {error && <p role="alert">{error}</p>}
        <footer>
          {!create && !remove && current.id !== PERSONAL_SESSION_ID && !current.personal?.fromProject &&
            <Button variant="ghost" type="button" className="personalRemove"
              disabled={busy || current.running || !!current.queueCount} onClick={() => setRemove(true)}>
              {tr("删除会话")}
            </Button>}
          <Button variant="ghost" type="button" onClick={close}>{tr("取消")}</Button>
          <Button variant="primary" type="submit" disabled={busy || (!remove && !name.trim())}>
            {tr(remove ? "确认删除" : create ? "创建" : "保存")}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
