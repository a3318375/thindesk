import { useEffect, useState, type ReactNode } from "react";
import { PencilLine } from "lucide-react";
import { DiffDrawer } from "./DiffDrawer";
import { ToolResult } from "@thindesk/ui";
import { AgentActivity, MessageBubble, MessageBubbleContent, ThinkingShimmer, TodoList } from "@thindesk/ui";
import { Button } from "../../components/ui";
import { ToolOutput } from "./ToolOutput";
import { MessageMarkdown } from "./MessageMarkdown";
import { liveCommentary, type ActivityEntry, type Message } from "../../../../shared/workspace";

export function CommentaryBubble({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <MessageBubble variant="ghost" className="w-full" data-slot={live ? "live-commentary" : "saved-commentary"}>
      <MessageBubbleContent><MessageMarkdown>{text}</MessageMarkdown></MessageBubbleContent>
    </MessageBubble>
  );
}

function ToolEntry({
  message,
  entry,
}: {
  message: Message;
  entry: ActivityEntry;
}) {
  const [open, setOpen] = useState(false);
  if (entry.toolType === "diff") {
    return (
      <>
        <Button
          variant="ghost"
          className="activityToolTrigger"
          aria-haspopup="dialog"
          aria-label={entry.label}
          onClick={() => setOpen(true)}
        >
          <PencilLine size={14} />
          {entry.status === "running"
            ? "正在修改"
            : entry.status === "error"
              ? "修改失败"
              : "文件变更"}{" "}
          · {entry.label}
        </Button>
        {open && (
          <DiffDrawer
            title="文件变更"
            message={message}
            entries={[entry]}
            close={() => setOpen(false)}
          />
        )}
      </>
    );
  }
  return (
    <ToolResult
      title={entry.label}
      tool={entry.toolType === "terminal" ? "终端" : ""}
      kind={entry.toolType === "terminal" ? "terminal" : "custom"}
      status={
        entry.status === "running"
          ? "running"
          : entry.status === "error"
            ? "error"
            : "success"
      }
      open={open}
      onOpenChange={setOpen}
      collapseOnComplete={false}
      labels={{
        running: "执行中",
        success: "已完成",
        error: "执行失败",
        cancelled: "已停止",
      }}
    >
      {open && <ToolOutput message={message} entry={entry} />}
    </ToolResult>
  );
}
function ActivityContent({
  entry,
  message,
  running,
}: {
  entry: ActivityEntry;
  message: Message;
  running: boolean;
}) {
  if (entry.kind === "tool")
    return <ToolEntry message={message} entry={entry} />;
  if (entry.kind === "plan")
    return (
      <TodoList
        title={entry.label}
        labels={{
          label: "执行计划",
          progress: "已完成 {completed}/{total} 步",
          pending: "待处理",
          inProgress: "进行中",
          completed: "已完成",
        }}
        defaultOpen={running}
        items={(entry.plan || []).map((step, i) => ({
          id: String(i),
          title: step.step,
          status: step.status === "inProgress" ? "in-progress" : step.status,
        }))}
      />
    );
  return (
    <div
      className={
        entry.kind === "reasoning" ? "activityReasoning" : "activityCommentary"
      }
    >
      {entry.kind === "reasoning" && <small>思考</small>}
      <MessageMarkdown>{entry.text || entry.label}</MessageMarkdown>
    </div>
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
  children,
  attention,
  hidden = false,
  showLiveCommentary,
}: {
  message: Message;
  running: boolean;
  duration?: number;
  expanded?: boolean;
  children?: ReactNode;
  attention?: ReactNode;
  hidden?: boolean;
  showLiveCommentary: boolean;
}) {
  const [open, setOpen] = useState(expanded);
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
  const entries =
    message.activity?.filter(
      (entry) => entry.kind !== "subagent" && entry.kind !== "question",
    ) || [];
  if (message.reasoning)
    entries.unshift({
      id: "legacy-reasoning",
      kind: "reasoning",
      label: "思考",
      text: message.reasoning,
    });
  if (message.command || message.hasCommand)
    entries.push({
      id: "legacy-command",
      kind: "tool",
      label: "终端",
      output: message.command,
    });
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
        ? "正在处理"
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
  const detail = [
    statusLabel,
    durationLabel(elapsed),
    steps ? steps + " 步" : "",
    fileCount ? fileCount + " 个文件变更" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <div className="messageActivity w-full" data-slot="run-activity">
        {hidden || !entries.length ? (
          <span role="status" className="text-sm text-muted-foreground">
            {status === "running" ? (
              <ThinkingShimmer>{statusLabel}</ThinkingShimmer>
            ) : (
              statusLabel
            )}
          </span>
        ) : (
          <AgentActivity
            status={status === "running" ? "working" : "complete"}
            activeLabel={detail}
            summary={detail}
            open={open}
            onOpenChange={setOpen}
            items={entries.map((entry) => ({
              id: entry.id,
              type: "text",
              content: open ? (
                <ActivityContent
                  entry={entry}
                  message={message}
                  running={running}
                />
              ) : null,
            }))}
          />
        )}
      </div>
      {attention}
      {commentary && <CommentaryBubble text={commentary} live />}
      {children}
    </>
  );
}
