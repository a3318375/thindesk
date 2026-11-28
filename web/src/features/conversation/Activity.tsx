import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PencilLine } from "lucide-react";
import { DiffDrawer } from "./DiffDrawer";
import { AgentActivity, type AgentActivityStep, MessageBubble, MessageBubbleContent, ThinkingShimmer, TodoList, ToolResult } from "@thindesk/ui";
import { Button } from "../../components/ui";
import { ToolOutput } from "./ToolOutput";
import { MessageMarkdown } from "./MessageMarkdown";
import { activityStepLabel, recentToolSteps } from "./activityPreview";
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

function previewStep(entry: ActivityEntry): AgentActivityStep {
  const status = entry.status === "running" ? "active" : entry.status ?? "pending";
  const stateLabel = { active: "执行中", complete: "已完成", error: "执行失败", pending: "状态未知" }[status];
  const label = activityStepLabel(entry);
  return {
    id: entry.id,
    type: "step",
    status,
    label: (
      <span className="line-clamp-2 wrap-anywhere" title={entry.target || label}>
        <span className="sr-only">{stateLabel} </span>
        {label}
      </span>
    ),
    meta: status === "error" ? <span className="text-destructive">失败</span> : undefined,
  };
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
  const showPreview = status === "running" && !open && !hidden && showLiveCommentary;
  const previewSteps = useMemo(
    () => showPreview ? recentToolSteps(message.activity ?? []).map(previewStep) : [],
    [showPreview, message.activity],
  );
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
    statusLabel,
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
          <AgentActivity
            status={status === "running" ? "working" : "complete"}
            activeLabel={statusLabel}
            renderWorkingStatus={() => workingStatus}
            previewSteps={previewSteps}
            summary={detail}
            open={open}
            onOpenChange={setOpen}
            items={open ? entries.map((entry) => ({
              id: entry.id,
              type: "text",
              content: (
                <ActivityContent
                  entry={entry}
                  message={message}
                  running={running}
                />
              ),
            })) : []}
          />
        )}
      </div>
      {attention}
      {commentary && <CommentaryBubble text={commentary} live />}
      {children}
    </>
  );
}
