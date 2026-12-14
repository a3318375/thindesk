// Adapted from Hairline UI Log Stream (MIT), with controlled runner events and lazy row details.
// Copyright (c) 2026 Hairline UI · https://hairlineui.com/ui/log-stream
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ChevronDown, ChevronRight, Search } from "lucide-react";
import { TodoList } from "@thindesk/ui";
import { activityStepLabel, commandSteps, recentToolSteps } from "./activityPreview";
import { DiffDrawer } from "./DiffDrawer";
import { MessageMarkdown } from "./MessageMarkdown";
import { ToolOutput } from "./ToolOutput";
import type { ActivityEntry, Message } from "../../../../shared/workspace";
import "./run-log.css";

const filters = { error: "失败", running: "执行中", complete: "完成", info: "记录" };
type Level = keyof typeof filters;

function source(entry: ActivityEntry) {
  if (entry.kind === "commentary") return "进度";
  if (entry.kind === "reasoning") return "思考";
  if (entry.kind === "plan") return "计划";
  if (entry.command || entry.toolType === "terminal" || entry.id === "legacy-command") return "终端";
  if (entry.action === "edit" || entry.action === "read" || entry.toolType === "diff") return "文件";
  if (entry.action === "search") return "网页";
  return "工具";
}

const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3, hourCycle: "h23" });

function Marked({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  let index = 0;
  for (let at = lower.indexOf(query); at !== -1; at = lower.indexOf(query, index)) {
    parts.push(text.slice(index, at), <mark key={at}>{text.slice(at, at + query.length)}</mark>);
    index = at + query.length;
  }
  return <>{parts}{text.slice(index)}</>;
}

function LogDetail({ entry, message }: { entry: ActivityEntry; message: Message }) {
  if (entry.kind === "plan") return <TodoList title="执行计划" defaultOpen
    labels={{ label: "执行计划", progress: "已完成 {completed}/{total} 步", pending: "待处理", inProgress: "进行中", completed: "已完成" }}
    items={(entry.plan || []).map((step, i) => ({ id: String(i), title: step.step, status: step.status === "inProgress" ? "in-progress" : step.status }))} />;
  if (entry.kind !== "tool") return <MessageMarkdown>{entry.text || entry.label}</MessageMarkdown>;
  const steps = entry.command ? commandSteps(entry) : [];
  return <>
    {steps.length > 1 && <ul>{steps.map((step, index) => <li key={index}>{step}</li>)}</ul>}
    {entry.target && <div className="logTarget">{entry.target}</div>}
    {entry.toolName && !entry.command && !entry.target && <div className="logTarget">{entry.label}</div>}
    <ToolOutput entry={entry} message={message} />
  </>;
}

export function RunLog({ entries, message, open, onOpen, live }: {
  entries: ActivityEntry[]; message: Message; open: boolean; onOpen: () => void; live: boolean;
}) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<Level | null>(null);
  const [detail, setDetail] = useState<string>();
  const [following, setFollowing] = useState(true);
  const view = useRef<HTMLDivElement>(null);
  const detailRow = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) {
      setQuery("");
      setLevel(null);
      setDetail(undefined);
      setFollowing(true);
    }
  }, [open]);
  const counts = useMemo(() => {
    const totals = { error: 0, running: 0, complete: 0, info: 0 };
    for (const entry of entries) totals[entry.status ?? "info"]++;
    return totals;
  }, [entries]);
  const rows = useMemo(() => {
    const recent = open ? null : new Set(recentToolSteps(entries));
    return entries.flatMap((entry, index) => recent && !recent.has(entry) ? [] : [{
      entry, index: index + 1, level: entry.status ?? ("info" as const), source: source(entry),
      title: entry.kind === "tool" ? activityStepLabel(entry) : entry.kind === "plan" ? "执行计划" : entry.text || entry.label,
    }]);
  }, [entries, open]);
  const q = query.trim().toLowerCase();
  const visible = useMemo(() => rows.filter(row => (!level || row.level === level)
    && (!q || [row.title, row.source, row.entry.command, row.entry.target].some(value => value?.toLowerCase().includes(q)))),
  [rows, level, q]);
  const last = visible.at(-1)?.entry.id;
  useLayoutEffect(() => {
    if (live && following && !detail && view.current) view.current.scrollTop = view.current.scrollHeight;
  }, [last, following, live, detail, open]);

  useLayoutEffect(() => {
    const viewport = view.current;
    const row = detailRow.current;
    if (!detail || !viewport || !row) return;
    // Opening a preview row also inserts the earlier history above it.
    const bounds = viewport.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) viewport.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) viewport.scrollTop += Math.min(item.top - bounds.top, item.bottom - bounds.bottom);
  }, [detail]);

  return <section className="runLog" aria-label="执行日志" onKeyDown={event => {
    if (event.key === "/" && event.target !== search.current) { event.preventDefault(); search.current?.focus(); }
    if (event.key === "Escape" && event.target === search.current) setQuery("");
  }}>
    <div className="logBar">
      <span className="logBadge" data-live={live}><i />{live ? "实时" : "日志"}</span>
      <label className="logSearch"><Search size={14} /><input ref={search} type="search" aria-label="搜索执行日志" placeholder="搜索日志" value={query}
        onChange={event => { setQuery(event.target.value); onOpen(); }} /><kbd>/</kbd></label>
      <div className="logFilters" role="group" aria-label="按状态筛选">
        {(Object.keys(filters) as Level[]).map(key => <button key={key} type="button" data-level={key} data-count={counts[key]}
          aria-pressed={level === key} onClick={() => { setLevel(level === key ? null : key); onOpen(); }}>
          {filters[key]} <span>{counts[key]}</span></button>)}
      </div>
    </div>
    <div className="logViewport" ref={view} role="region" aria-label="执行日志明细" tabIndex={0}
      onScroll={() => { const el = view.current!; setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 16); }}>
      <div role="list" data-slot={open ? "activity-log" : "activity-preview"}>
        {visible.map(({ entry, index, level: state, source: kind, title }) => {
          const expanded = detail === entry.id;
          const isDiff = entry.toolType === "diff";
          const detailId = id + "-" + entry.id;
          return <div key={entry.id} ref={expanded && !isDiff ? detailRow : undefined} role="listitem" data-status={state === "running" ? "active" : state}
            className={entry.kind === "reasoning" ? "activityReasoning" : undefined}>
            <button type="button" className="logRow" data-level={state} aria-expanded={expanded}
              aria-haspopup={isDiff ? "dialog" : undefined} aria-controls={expanded && !isDiff ? detailId : undefined}
              aria-label={title} aria-description={filters[state] + " · " + kind} onClick={() => { onOpen(); setDetail(expanded ? undefined : entry.id); }}>
              <span className="logTime">{entry.observedAt ? clock.format(entry.observedAt) : "#" + String(index).padStart(2, "0")}</span>
              <span className="logLevel">{filters[state]}</span><span className="logSource">{kind}</span>
              <span className="logTitle"><Marked text={title} query={q} /></span>
              {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
            {expanded && (isDiff ? <DiffDrawer title="文件变更" message={message} entries={[entry]} close={() => setDetail(undefined)} />
              : <div className="logDetail" id={detailId}><LogDetail entry={entry} message={message} /></div>)}
          </div>;
        })}
      </div>
      {!visible.length && <p className="logEmpty">没有匹配的执行记录</p>}
    </div>
    {live && open && !following && <button className="logTail" onClick={() => {
      setDetail(undefined); setFollowing(true); view.current?.scrollTo({ top: view.current.scrollHeight });
    }}><ArrowDown size={12} /> 跟随最新</button>}
  </section>;
}
