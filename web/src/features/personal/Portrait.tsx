import { PERSONAL_SESSION_ID, type Session } from "../../../../shared/workspace";
import "./personal.css";

export const portraitNames = [
  "白龙 · 日常", "白龙 · 研究", "白龙 · 阅读", "白龙 · 通讯",
  "蓝鲸 · 日常", "蓝鲸 · 耳机", "蓝鲸 · 出行", "蓝鲸 · 摄影",
];

export function agentName(session: Session) {
  return (session.agent ?? (session.piSession ? "pi" : "codex")) === "pi" ? "Pi" : "Codex";
}

export function modelName(session: Session) {
  const name = session.model?.split("/").at(-1);
  return name?.replace(/^gpt-/i, "GPT-").replace(/^deepseek-/i, "DeepSeek ") || "";
}

export function portraitOf(session: Session) {
  if (session.personal?.portrait !== undefined) return session.personal.portrait;
  const model = session.model || "";
  const whale = /deepseek/i.test(model) || (!/gpt/i.test(model) && agentName(session) === "Pi");
  const variant = session.id === PERSONAL_SESSION_ID ? 0 : session.id.charCodeAt(0) % 4;
  return (whale ? 4 : 0) + variant;
}

export function Portrait({ index }: { index: number }) {
  return <span aria-hidden="true" className="assistantPortrait" data-portrait={index}
    style={{ backgroundPosition: (index % 4) * 100 / 3 + "% " + (index >= 4 ? 100 : 0) + "%" }} />;
}

export function PersonalHeading({ session }: { session: Session }) {
  return (
    <span className="personalHeading">
      <Portrait index={portraitOf(session)} />
      <span>
        <strong>{session.title}</strong>
        <small>{[agentName(session), modelName(session)].filter(Boolean).join(" · ")}</small>
      </span>
    </span>
  );
}
