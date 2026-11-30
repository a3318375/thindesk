import {
  MotionButton,
  ToolApproval,
  Message as ChatMessage,
  MessageAvatar,
  MessageContent,
  MessageHeader,
  MessageBubble,
  MessageBubbleContent,
  StreamingResponse,
  type StreamingResponseFeedback,
} from "@thindesk/ui";
import { Bot, User } from "lucide-react";
import { SubagentTasks } from "./SubagentTasks";
import { AgentRequests } from "./AgentRequests";
import { Check, CircleAlert } from "lucide-react";
import { copyText } from "../../components/clipboard";
import { MessagePrimitive } from "@assistant-ui/react";
import { useState } from "react";
import { AssistantMarkdown } from "./MessageMarkdown";
import { ReplyImageMessage } from "./ChatImage";
import { StoredAttachments } from "./StoredAttachments";
import { ErrorState } from "../../components/assistant-ui/elements/error-state";
import { StoppedRun } from "../../components/assistant-ui/elements/stopped-run";
import { messageBody } from "../../../../shared/workspace";
import type { Message } from "../../../../shared/workspace";
import { Activity, CommentaryBubble } from "./Activity";
import { TurnChanges } from "./TurnChanges";
import { compact } from "../usage";
import { Icon } from "../../components/Icon";
import { useText } from "../../app/locale/text";

function Copy({ text }: { text: string }) {
  const tr = useText();
  const [result, setResult] = useState("");
  const label = tr("复制消息");
  return (
    <MotionButton
      variant="ghost"
      size="icon"
      className="size-7 rounded-full aria-pressed:bg-muted"
      aria-label={result || label}
      title={result || label}
      onClick={() =>
        void copyText(text).then(
          () => setResult("已复制"),
          () => setResult("复制失败"),
        )
      }
      onBlur={() => setResult("")}
    >
      {result ? (
        result === "已复制" ? (
          <Check size={16} />
        ) : (
          <CircleAlert size={16} />
        )
      ) : (
        <Icon name="copy" size={16} />
      )}
    </MotionButton>
  );
}
function Clock({ at }: { at?: number }) {
  if (at === undefined) return null;
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })}
    </time>
  );
}
type Props = {
  workspace: string;
  message: Message;
  timestamp?: number;
  duration?: number;
  trajectory: boolean;
  steps: boolean;
  expanded: boolean;
  running: boolean;
  hideReply: boolean;
  showActions: boolean;
  recover?: (action: "retry-turn" | "continue-turn") => Promise<void>;
  turnUsage?: { tokens: number; cached: number };
  context?: () => void;
  personal: boolean;
  branch?: () => void;
  answer: (id: string, approved: boolean) => void;
};
export function TranscriptMessage({
  message: m,
  workspace,
  timestamp,
  duration,
  trajectory,
  steps,
  expanded,
  running,
  hideReply,
  showActions,
  recover,
  turnUsage,
  context,
  branch,
  personal,
  answer,
}: Props) {
  const tr = useText();
  const body = messageBody(m);
  const [recovering, setRecovering] = useState(false);
  const [recoverError, setRecoverError] = useState("");
  const recoverTurn = async (action: "retry-turn" | "continue-turn") => {
    if (!recover || recovering) return;
    setRecovering(true);
    setRecoverError("");
    try {
      await recover(action);
    } catch (error) {
      setRecoverError(error instanceof Error ? error.message : "操作失败");
    } finally {
      setRecovering(false);
    }
  };
  const [vote, setVote] = useState<StreamingResponseFeedback>(() => {
    const saved = localStorage.getItem("vote/" + m.id);
    return saved === "up" || saved === "down" ? saved : null;
  });
  const hasSteps = !!(
    m.reasoning ||
    m.command ||
    m.hasCommand ||
    m.activity?.length
  );
  if (trajectory && !hasSteps && !m.approval && !m.requests?.length) return null;
  return (
    <MessagePrimitive.Root asChild>
      <ChatMessage
        from={m.role}
        aria-label={m.role === "user" ? "用户消息" : "助手消息"}
        className={
          "transcriptMessage " +
          (m.role === "user" ? "userMessage" : "assistantMessage")
        }
        data-message-id={m.id}
      >
        {personal && (
          <MessageAvatar>{m.role === "user" ? <User /> : <Bot />}</MessageAvatar>
        )}
        <MessageContent
          className={m.role === "assistant" ? "gap-3" : undefined}
        >
          {personal && (
            <MessageHeader>
              <span>{m.role === "user" ? tr("用户") : tr("助手")}</span>
              <Clock at={timestamp} />
            </MessageHeader>
          )}
          {!trajectory && m.role === "user" && (
            <>
              {!!m.attachments?.length && (
                <StoredAttachments attachments={m.attachments} />
              )}
              {m.steered && (
                <small className="muted">补充指令 · 已交给运行器</small>
              )}
              {m.text && (
                <MessageBubble variant="solid">
                  <MessageBubbleContent className="bubble whitespace-pre-wrap">
                    {m.text}
                  </MessageBubbleContent>
                </MessageBubble>
              )}
              <div className="messageActions userActions">
                {personal && <small>{m.origin && m.origin !== "web" ? m.origin : "网页"}</small>}

                {m.text && <Copy text={body} />}
              </div>
            </>
          )}
          {m.role === "assistant" && m.compaction && (
            <div
              role="status"
              className="compactionStatus"
              data-status={m.compaction.status}
            >
              {m.compaction.status === "running"
                ? "正在整理上下文…"
                : m.compaction.status === "complete"
                  ? "上下文整理完成"
                  : "上下文整理未完成"}
              {m.compaction.detail && <small>{m.compaction.detail}</small>}
            </div>
          )}
          {m.progressBeforeSteer && !trajectory && <CommentaryBubble text={m.text} />}
          {m.role === "assistant" && !m.progressBeforeSteer && (
            <Activity
              message={m}
              running={running}
              duration={duration}
              expanded={expanded || trajectory}
              hidden={!steps && !trajectory}
              showLiveCommentary={!trajectory && !hideReply && !body.trim()}
              attention={
                <>
                  <SubagentTasks message={m} running={running} />
                  <AgentRequests message={m} />
                </>
              }
            >
              {!trajectory && m.role === "assistant" && !hideReply && body && (
                <>
                  <MessageBubble variant="ghost" className="w-full">
                    <MessageBubbleContent>
                      <StreamingResponse
                        status={
                          running
                            ? "streaming"
                            : m.runStatus === "error"
                              ? "error"
                              : "complete"
                        }
                        feedback={vote}
                        onFeedbackChange={(next) => {
                          if (next) localStorage.setItem("vote/" + m.id, next);
                          else localStorage.removeItem("vote/" + m.id);
                          setVote(next);
                        }}
                        announce={false}
                        onCopy={() => copyText(body)}
                        labels={{
                          copy: tr("复制消息"),
                          copied: tr("已复制"),
                          helpful: "赞同回答",
                          notHelpful: "不赞同回答",
                        }}
                        actionsClassName="flex-wrap"
                        extraActions={
                          showActions && (
                            <>
                              {context && (
                                <MotionButton
                                  variant="ghost"
                                  size="icon"
                                  className="size-7 rounded-full aria-pressed:bg-muted"
                                  aria-label="在上下文视图中查看此轮"
                                  title="在上下文视图中查看此轮"
                                  onClick={context}
                                >
                                  <Icon name="turn-context" size={16} />
                                </MotionButton>
                              )}
                              {branch && (
                                <MotionButton
                                  variant="ghost"
                                  size="icon"
                                  className="size-7 rounded-full aria-pressed:bg-muted"
                                  aria-label="复制到新会话"
                                  title="保留此处以前的记录，另开会话"
                                  onClick={branch}
                                >
                                  <Icon name="branch" size={16} />
                                </MotionButton>
                              )}
                              {turnUsage && (
                                <details className="turnUsage">
                                  <summary>
                                    <Icon name="database" size={16} /> 用量{" "}
                                    {compact(turnUsage.tokens)} tok
                                  </summary>
                                  <div>
                                    本轮用量（示例）
                                    <br />
                                    {turnUsage.tokens.toLocaleString()} Token ·
                                    缓存命中{" "}
                                    {Math.round(
                                      (turnUsage.cached * 100) /
                                        (turnUsage.tokens || 1),
                                    )}
                                    %
                                  </div>
                                </details>
                              )}
                            </>
                          )
                        }
                      >
                        <ReplyImageMessage.Provider value={m.id}>
                          <MessagePrimitive.Parts>
                            {({ part }) =>
                              part.type === "text" ? <AssistantMarkdown /> : null
                            }
                          </MessagePrimitive.Parts>
                        </ReplyImageMessage.Provider>
                      </StreamingResponse>
                    </MessageBubbleContent>
                  </MessageBubble>
                  <TurnChanges message={m} workspace={workspace} />
                </>
              )}
              {!trajectory && !hideReply && !body && (
                <TurnChanges message={m} workspace={workspace} />
              )}
            </Activity>
          )}
          {!trajectory &&
            m.role === "assistant" &&
            !running &&
            m.runStatus === "error" && (
              <div className="runOutcome">
                <ErrorState
                  title="本轮执行失败"
                  detail={recoverError || m.runError || "执行未能完成"}
                  retrying={recovering}
                  onRetry={
                    recover ? () => void recoverTurn("retry-turn") : undefined
                  }
                />
              </div>
            )}
          {!trajectory &&
            m.role === "assistant" &&
            !running &&
            m.runStatus === "cancelled" && (
              <div className="runOutcome">
                <StoppedRun
                  words={[]}
                  reason="已停止生成。"
                  onContinue={
                    recover && !recovering
                      ? () => void recoverTurn("continue-turn")
                      : undefined
                  }
                />
                {recoverError && <p role="alert">{recoverError}</p>}
              </div>
            )}
          {m.approval && (
            <ToolApproval
              tool={tr("操作授权")}
              title={tr("操作授权")}
              status={m.approval === "pending" ? "pending" : m.approval === "approved" ? "approved" : "denied"}
              labels={{ allowOnce: tr("允许本次"), deny: tr("拒绝"), pending: tr("等待审批"), approved: tr("已批准"), denied: tr("已拒绝") }}
              onApprove={() => answer(m.id, true)}
              onDeny={() => answer(m.id, false)}
            />
          )}
        </MessageContent>
      </ChatMessage>
    </MessagePrimitive.Root>
  );
}
