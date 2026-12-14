import {
  MessageGroup,
  MessageScroller,
  ChatAppHeader,
  MotionButton,
  type MessageScrollerControls,
} from "@thindesk/ui";
import { isPersonal } from "../../../../shared/workspace";
import { BracketTitle, RegistrationStrip } from "@endfield-ui/react";
import { useSkin } from "../../app/skin";
import "./conversation.css";
import { ArrowDown } from "lucide-react";
import { ThreadPrimitive } from "@assistant-ui/react";
import { Button } from "../../components/ui";
import type { MenuItem } from "../../components/Overlay";
import { useLayoutEffect, useRef, useState, useMemo } from "react";
import type { Session } from "../../../../shared/workspace";
import { useText } from "../../app/locale/text";
import { sum, tokensOf } from "../usage";
import { Icon } from "../../components/Icon";
import { steerTimeline } from "./steerTimeline";
import { BeforeSteer, TranscriptMessage } from "./TranscriptMessage";
import { PersonalHeading } from "../personal/Portrait";
import { ProjectImageSession } from "./ChatImage";

type Props = {
  scrollerControls: React.RefObject<MessageScrollerControls | null>;
  headerActions: React.ReactNode;
  headerStats: React.ReactNode;
  projectLabel?: string;
  toggleLabel: string;
  session: Session;
  outgoing: React.ReactNode;
  recover: (
    message: string,
    action: "retry-turn" | "continue-turn",
  ) => Promise<void>;
  loadEarlier: (beforePrepend: () => void) => Promise<void>;
  historyLoading: boolean;
  codeViews: boolean;
  stepDisplay: string;
  collapseTiming: string;
  replyDisplay: string;
  menu: (anchor: HTMLElement, items: MenuItem[]) => void;
  branch?: (id: string) => void;
  answer: (id: string, approved: boolean) => void;
};
export function Thread({
  scrollerControls,
  headerActions,
  headerStats,
  projectLabel,
  toggleLabel,
  session,
  outgoing,
  recover,
  loadEarlier,
  historyLoading,
  menu,
  branch,
  answer,
  codeViews,
  stepDisplay,
  collapseTiming,
  replyDisplay,
}: Props) {
  const tr = useText();
  const skin = useSkin();
  const [selected, setTab] = useState("对话");
  const [contextId, setContextId] = useState("");
  const [pinned, setPinned] = useState(true);
  const tab = codeViews ? selected : "对话";
  const personal = isPersonal(session) ? session : undefined;
  const showTitle = projectLabel && !session.messageOffset && tab === "对话";
  const scroll = useRef<HTMLElement>(null);
  const prependObserver = useRef<MutationObserver | null>(null);
  useLayoutEffect(() => () => prependObserver.current?.disconnect(), []);

  function preserveReadingPosition() {
    prependObserver.current?.disconnect();
    const viewport = scroll.current;
    if (!viewport) return;
    // The reader may have returned to the latest message while the page was loading.
    if (viewport.scrollTop > 0 && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 1) return;
    const bounds = viewport.getBoundingClientRect();
    const rows = viewport.querySelectorAll<HTMLElement>("[data-message-id]");
    const anchor = Array.from(rows).find(row => row.getBoundingClientRect().bottom > bounds.top);
    if (!anchor || anchor.getBoundingClientRect().top >= bounds.bottom) return;
    const selector = `[data-message-id="${CSS.escape(anchor.dataset.messageId!)}"]`;
    const offset = anchor.getBoundingClientRect().top - bounds.top;
    const first = rows[0].dataset.messageId;
    scrollerControls.current?.pauseFollowing();
    // The external runtime can render its message rows after the session state commits.
    const observer = new MutationObserver(() => {
      if (viewport.querySelector<HTMLElement>("[data-message-id]")?.dataset.messageId === first) return;
      const row = viewport.querySelector<HTMLElement>(selector);
      if (!row) return;
      viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - offset;
      observer.disconnect();
    });
    observer.observe(viewport, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-message-id"] });
    prependObserver.current = observer;
  }
  const positions = useMemo(
    () =>
      new Map(session.messages.map((message, index) => [message.id, index])),
    [session.messages],
  );
  const timeline = useMemo(() => steerTimeline(session.messages), [session.messages]);
  const lastUser = session.messages.findLastIndex((m) => m.role === "user");
  const lastReply = session.messages.findLastIndex(
    (m) => m.role === "assistant" && m.text,
  );
  // Earlier sample transcripts store timing on the session instead of each message.
  const sampleSeconds = session.sampleUsage
    ? sum(session.sampleUsage.seconds)
    : undefined;
  const sampleEnd =
    session.messages[1]?.createdAt ??
    (session.messages.length === 2 ? session.updatedAt : undefined);
  const turnTails = new Set<string>();
  let tail: string | undefined;
  for (const message of session.messages) {
    if (message.role === "user") {
      if (tail) turnTails.add(tail);
      tail = undefined;
    } else if (message.text) tail = message.id;
  }
  if (tail && !session.running) turnTails.add(tail);
  const focusIndex = session.messages.findIndex((m) => m.id === contextId);
  const contextStart =
    focusIndex < 0
      ? lastUser
      : session.messages
          .slice(0, focusIndex + 1)
          .findLastIndex((m) => m.role === "user");
  const contextMessages = session.messages.slice(
    Math.max(0, contextStart),
    focusIndex < 0 ? undefined : focusIndex + 1,
  );
  return (
    <ProjectImageSession.Provider value={session.id}>
      <ChatAppHeader
        toggleLabel={toggleLabel}
        title={personal ? <PersonalHeading session={personal} /> : showTitle ? projectLabel : session.title}
        stats={headerStats}
        subtitle={personal ? undefined : [
          session.channel || "网页",
          session.agent === "pi" ? "Pi" : session.agent ? "Codex" : undefined,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {tab !== "对话" && (
              <MotionButton
                size="sm"
                variant="ghost"
                onClick={() => setTab("对话")}
              >
                返回对话
              </MotionButton>
            )}
            {codeViews && (
              <MotionButton
                size="icon"
                variant="ghost"
                aria-label="会话视图"
                title="会话视图"
                onClick={(event) =>
                  menu(event.currentTarget, [
                    {
                      label: "对话",
                      selected: tab === "对话",
                      action: () => setTab("对话"),
                    },
                    {
                      label: "工具记录",
                      selected: tab === "轨迹",
                      action: () => setTab("轨迹"),
                    },
                    {
                      label: "上下文",
                      selected: tab === "上下文",
                      action: () => setTab("上下文"),
                    },
                  ])
                }
              >
                <Icon name="sliders" size={16} />
              </MotionButton>
            )}
            {headerActions}
          </>
        }
      />
      <MessageScroller
        viewportRef={scroll}
        controlsRef={scrollerControls}
        navigation="rail"
        className="min-h-0 flex-1"
        label="对话记录"
        navigationLabel="跳转到消息"
        busy={session.running}
        viewportClassName={`messages px-3 py-5 sm:px-5 ${pinned ? "[overflow-anchor:none]" : "[overflow-anchor:auto]"}`}
        contentClassName="mx-auto min-h-full w-full max-w-3xl"
        contentProps={{ "aria-live": session.running ? "off" : "polite" }}
        onFollowChange={setPinned}
        smooth={false}
      >
        {showTitle && (
          <div className="threadTitle">
            {skin === "endfield-ii" ? (
              <>
                <BracketTitle level={1} title={session.title} animate={false}>{session.title}</BracketTitle>
                <RegistrationStrip rule />
              </>
            ) : <h1 title={session.title}>{session.title}</h1>}
          </div>
        )}
        {!!session.messageOffset && (
          <div className="historyLoader [overflow-anchor:none]">
            <Button
              disabled={historyLoading}
              onClick={() => void loadEarlier(preserveReadingPosition)}
            >
              {historyLoading ? "正在加载更早消息…" : "加载更早消息"}
            </Button>
          </div>
        )}
        {tab === "上下文" ? (
          <section>
            <h3>{tr("工作区")}</h3>
            {session.workspace}
            <h3>本轮消息</h3>
            {contextMessages.map((message) => (
              <p key={message.id}>
                <b>{message.role === "user" ? "用户" : "助手"}</b>
                {message.text}
              </p>
            ))}
          </section>
        ) : (
          <MessageGroup spacing="default">
            <ThreadPrimitive.Messages>
              {({ message }) => {
                const index = positions.get(message.id) ?? -1;
                const m = session.messages[index];
                if (!m) return null;
                const prior = timeline.before.get(m.id);
                return (
                  <>
                    {prior && (
                      <BeforeSteer
                        message={prior}
                        personal={personal}
                        running={!!session.running && prior.id === session.messages.at(-1)?.id}
                        expanded={stepDisplay === "完全展开" || tab === "轨迹"}
                        hidden={stepDisplay === "简洁" && tab !== "轨迹"}
                      />
                    )}
                  <TranscriptMessage
                    workspace={session.workspace}
                    message={m}
                    currentEvents={timeline.after.get(m.id)}
                    recover={
                      !session.running && m.id === session.messages.at(-1)?.id
                        ? (action) => recover(m.id, action)
                        : undefined
                    }
                    timestamp={
                      m.createdAt ??
                      (sampleSeconds !== undefined &&
                      sampleEnd !== undefined &&
                      index < 2
                        ? sampleEnd - (index === 0 ? sampleSeconds * 1000 : 0)
                        : undefined)
                    }
                    duration={index === 1 ? sampleSeconds : undefined}
                    showActions={
                      turnTails.has(m.id) && m.approval !== "pending"
                    }
                    context={
                      codeViews
                        ? () => {
                            setContextId(m.id);
                            setTab("上下文");
                          }
                        : undefined
                    }
                    branch={branch && (() => branch(m.id))}
                    personal={personal}
                    turnUsage={
                      index === 1 && session.sampleUsage
                        ? {
                            tokens: tokensOf(session),
                            cached: session.sampleUsage.cached,
                          }
                        : undefined
                    }
                    trajectory={tab === "轨迹"}
                    steps={stepDisplay !== "简洁"}
                    running={!!session.running && index > lastUser}
                    expanded={
                      stepDisplay === "完全展开" ||
                      (stepDisplay === "详细" &&
                        index > lastUser &&
                        (collapseTiming === "下次有新消息时" ||
                          !!session.running))
                    }
                    hideReply={
                      !session.running &&
                      replyDisplay === "仅最终回答" &&
                      index > lastUser &&
                      index !== lastReply
                    }
                    answer={answer}
                  />
                  </>
                );
              }}
            </ThreadPrimitive.Messages>
            {tab === "对话" && outgoing}
          </MessageGroup>
        )}
        {!pinned && (
          <div className="chatScrollAnchor">
            <Button
              aria-label="回到最新消息"
              onClick={() => scrollerControls.current?.followLatest(
                matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
              )}
            >
              <ArrowDown size={14} />
              回到最新
            </Button>
          </div>
        )}
      </MessageScroller>
    </ProjectImageSession.Provider>
  );
}
