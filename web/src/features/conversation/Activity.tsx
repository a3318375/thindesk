import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { MessageBubble, MessageBubbleContent, ThinkingShimmer } from "@thindesk/ui";
import { RunLog } from "./RunLog";
import { MessageMarkdown } from "./MessageMarkdown";
import { liveCommentary, type Message } from "../../../../shared/workspace";

export function CommentaryBubble({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <MessageBubble variant="ghost" className="w-full" data-slot={live ? "live-commentary" : "saved-commentary"}>
      <MessageBubbleContent><MessageMarkdown>{text}</MessageMarkdown></MessageBubbleContent>
    </MessageBubble>
  );
}

function durationLabel(seconds?: number) {
  if (seconds === undefined) return undefined;
  const value = Math.max(0, Math.round(seconds));
  return value < 60
    ? value + " 秒"
    : Math.floor(value / 60) + " 分 " + (value % 60) + " 秒";
}

export function Activity({
  message,
  running,
  duration,
  expanded = false,
  earlierSegment = false,
  children,
  attention,
  hidden = false,
  showLiveCommentary,
}: {
  message: Message;
  running: boolean;
  duration?: number;
  expanded?: boolean;
  earlierSegment?: boolean;
  children?: ReactNode;
  attention?: ReactNode;
  hidden?: boolean;
  showLiveCommentary: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const panelId = useId();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setOpen(expanded);
  }, [expanded]);
  useEffect(() => {
    if (running) {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
    }
  }, [running]);
  const entries = useMemo(() => {
    const list = message.activity?.filter(entry => entry.kind !== "subagent" && entry.kind !== "question" && entry.kind !== "image") || [];
    if (message.reasoning) list.unshift({
      id: "legacy-reasoning", kind: "reasoning", label: "思考", text: message.reasoning,
    });
    if (message.command || message.hasCommand) list.push({
      id: "legacy-command", kind: "tool", label: "终端", output: message.command,
    });
    return list;
  }, [message.activity, message.reasoning, message.command, message.hasCommand]);
  const elapsed =
    message.startedAt !== undefined
      ? ((running
          ? now
          : (message.finishedAt ?? message.createdAt ?? message.startedAt)) -
          message.startedAt) /
        1000
      : duration;
  const pendingRequest = message.requests?.find(
    (request) => request.status === "pending",
  );
  const needsAction = pendingRequest || message.approval === "pending";
  const status = needsAction
    ? "requires-action"
    : running
      ? "running"
      : message.runStatus || "complete";
  const showPreview = status === "running" && !open && !hidden && showLiveCommentary;
  if ((hidden || !entries.length) && !running)
    return (
      <>
        {attention}
        {children}
      </>
    );
  const statusLabel =
    status === "requires-action"
      ? pendingRequest?.kind === "question"
        ? "等待你的回答"
        : "等待授权"
      : running
        ? "正在工作"
        : status === "error"
          ? "执行失败"
          : status === "cancelled"
            ? "已停止"
            : "已完成";
  const steps = entries.filter((entry) => entry.kind !== "commentary").length;
  const commentary = running && showLiveCommentary && (hidden || !open)
    ? liveCommentary(entries)
    : undefined;
  const fileCount = new Set(
    entries.flatMap((entry) => entry.files?.map((f) => f.path) || []),
  ).size;
  const elapsedLabel = durationLabel(elapsed);
  const workingStatus = (
    <>
      <ThinkingShimmer>{statusLabel}</ThinkingShimmer>
      {elapsedLabel && <span role="timer" aria-live="off" className="ms-auto shrink-0 text-xs font-normal tabular-nums">{elapsedLabel}</span>}
    </>
  );
  const detail = [
    earlierSegment ? "补充前的工作步骤" : statusLabel,
    elapsedLabel,
    steps ? steps + " 步" : "",
    fileCount ? fileCount + " 个文件变更" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <div className="messageActivity w-full" data-slot="run-activity">
        {hidden || !entries.length ? (
          <span role="status" className="flex min-h-7 items-center text-sm text-muted-foreground">
            {status === "running" ? workingStatus : statusLabel}
          </span>
        ) : (
          <div aria-busy={running}>
            <button type="button" data-status={status} aria-expanded={open} aria-controls={panelId}
              className="flex min-h-7 w-full items-center gap-2 text-left text-sm font-medium text-muted-foreground"
              onClick={() => setOpen(!open)}>
              {status === "running" ? workingStatus : detail}
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            <div id={panelId}>
              {(open || (showPreview && entries.some(entry => entry.kind === "tool"))) &&
                <RunLog entries={entries} message={message} open={open} onOpen={() => setOpen(true)} live={running} />}
            </div>
          </div>
        )}
      </div>
      {attention}
      {commentary && <CommentaryBubble text={commentary} live />}
      {children}
    </>
  );
}
