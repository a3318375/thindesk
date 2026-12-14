import { useEffect, useRef, useState } from "react";
import { BookOpen, Bot, Camera, CodeXml, Headphones, MapPin, MessagesSquare, Plus, Search, Server, X } from "lucide-react";
import { isPersonal, PERSONAL_SESSION_ID, type Session } from "../../../../shared/workspace";
import { useText } from "../../app/locale/text";
import { agentName, modelName, portraitOf, Portrait } from "./Portrait";

const icons = [Server, CodeXml, BookOpen, Headphones, Bot, Headphones, MapPin, Camera];

function timeLabel(at: number) {
  const date = new Date(at);
  const today = new Date();
  if (today.toDateString() === date.toDateString())
    return date.toTimeString().slice(0, 5);
  return (date.getMonth() + 1) + "/" + date.getDate();
}

type Props = {
  sessions: Session[];
  active: string;
  create: () => void;
  select: (session: Session) => void;
  close?: () => void;
};

export function PersonalList({ sessions, active, create, select, close }: Props) {
  const tr = useText();
  const [agent, setAgent] = useState("全部");
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = query.trim().toLowerCase();
  const rows = sessions.filter(s => isPersonal(s) && !s.archived &&
    (agent === "全部" || agentName(s) === agent) &&
    [s.title, s.preview, s.model].some(text => text?.toLowerCase().includes(term)))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  useEffect(() => {
    const focus = () => search.current?.focus();
    document.addEventListener("personal-search", focus);
    return () => document.removeEventListener("personal-search", focus);
  }, []);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <section className="personalList" aria-label={tr("助手会话列表")}>
      <header>
        <h2>{tr("个人助手")}</h2>
        <button type="button" className="addAssistant" title={tr("新建助手会话")}
          aria-label={tr("新建助手会话")} onClick={create}><Plus size={19} /></button>
        {close && <button type="button" aria-label={tr("关闭")} onClick={close}><X size={18} /></button>}
      </header>
      <label className="personalSearch">
        <Search size={15} />
        <input ref={search} type="search" aria-label={tr("搜索助手会话")} placeholder={tr("搜索会话")}
          value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <div className="personalFilters">
        {["全部", "Codex", "Pi"].map(value =>
          <button type="button" key={value} onClick={() => setAgent(value)} aria-pressed={value === agent}>
            {tr(value)}
          </button>)}
      </div>
      <div className="personalCards" ref={list}>
        {rows.map(s => {
          const portrait = portraitOf(s);
          const main = s.id === PERSONAL_SESSION_ID;
          const Glyph = main ? MessagesSquare : icons[portrait];
          const name = modelName(s);
          const status = s.pendingApproval ? "等待确认" : s.running ? "正在工作" : s.queueCount ? "排队中" : "";
          const preview = (s.preview || s.messages.at(-1)?.text.slice(0, 240) || "")
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/\*\*|~~|\x60+|^#{1,6}\s+/g, "")
            .replace(/\s+/g, " ").trim();
          return (
            <button key={s.id} type="button" className="personalCard" aria-current={active === s.id}
              aria-label={tr("打开会话") + " · " + s.title} title={s.title + (name ? " · " + name : "")}
              onClick={() => select(s)}>
              <span className="personalCardInfo">
                <span className="personalCardTitle"><Glyph size={17} /><strong>{s.title}</strong></span>
                <span className="personalPreview" data-busy={!!status}>
                  {status ? tr(status) : preview || tr(main ? "网页与 IM 共用" : "开始聊天")}
                </span>
                <span className="personalMeta">
                  <span>{agentName(s)}{name && " · " + (/^DeepSeek/i.test(name) ? "DeepSeek" : name.split("-")[0])}</span>
                  {main && <b>IM</b>}
                  {s.updatedAt && <time>{timeLabel(s.updatedAt)}</time>}
                </span>
              </span>
              <Portrait index={portrait} />
            </button>
          );
        })}
        {!rows.length && <p className="sidebarEmpty">{tr("没有匹配的会话")}</p>}
      </div>
    </section>
  );
}
