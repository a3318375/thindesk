import {
  ChatApp,
  AnimatedSidebarInset,
  ChatAppHeader,
  MotionButton,
  type MessageScrollerControls,
} from "@thindesk/ui";
import { DocumentLinks } from "../features/panels/DocumentPreview";
import { clientId, hasPendingTurn, hasReceipt, useMessageOutbox, type OutgoingMessage } from "../api/messageOutbox";
import { reconcileDesk } from "../api/reconcileDesk";
import { AssistantProvider } from "../features/conversation/AssistantProvider";
import { Button } from "../components/ui";
import { RecentSessions } from "../features/workspace/RecentSessions";
import { SkinContext, fontFor, skinFor } from "./skin";
import { TextContext, textFor, languages, languageTags } from "./locale/text";
import {
  Shortcuts,
  readBindings,
  keyName,
} from "../features/settings/Shortcuts";
import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  emptyDesk,
  PERSONAL_SESSION_ID,
  isPersonal,
  messageCountOf,
  workspaceName,
  type Desk,
  type Session,
} from "../../../shared/workspace";
import {
  deskRequest,
  workspaceUrl,
  sessionRequest,
} from "../api/desk";
import { Icon } from "../components/Icon";
import { Dialog, Menu, type Popover, type MenuItem } from "../components/Overlay";
import { Sidebar } from "../features/workspace/Sidebar";
import { Picker } from "../features/workspace/Picker";
import { Composer } from "../features/composer/Composer";
import { modelPreference } from "../features/settings/modelVisibility";
import { Settings, defaultChatFontSize, type Preferences } from "../features/settings/Settings";
import { Jobs } from "../features/panels/Jobs";
import { OutgoingMessageRow } from "../features/conversation/UserBubble";
import { MessagesSquare } from "lucide-react";
import { PersonalList } from "../features/personal/PersonalList";
import { PersonalDialog } from "../features/personal/PersonalDialog";
import { PersonalHeading } from "../features/personal/Portrait";
import { ContextUsageButton, ThreadUsage } from "../features/conversation/ThreadUsage";
import { AccountQuota } from "../features/conversation/AccountQuota";
import { Insights } from "../features/insights/Insights";
import { Inspector } from "../features/panels/Inspector";
const Thread = lazy(() =>
  import("../features/conversation/Thread").then((m) => ({
    default: m.Thread,
  })),
);
import "../styles/endfield-library.css";
import "../styles/elements.css";
import "../styles/theme.css";
import "../styles/desk.css";
import "../styles/endfield.css";
import "../styles/endfield-ii.css";

function App() {
  const discardedDraftScope = useRef<string | null>(null);
  const messageScroller = useRef<MessageScrollerControls>(null);
  const [serverDesk, setDesk] = useState<Desk>(emptyDesk),
    [page, setPage] = useState("会话"),
    [dialog, setDialog] = useState(""),
    [popup, setPopup] = useState<Popover | null>(null),
    [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [inspect, setInspect] = useState(false);
  const [workspace, setWorkspace] = useState(
      sessionStorage.getItem("workspace") || "",
    ),
    [session, setSession] = useState(location.hash.slice(1));
  const [viewport, setViewport] = useState(innerWidth),
    [drawer, setDrawer] = useState(false),
    [compact, setCompact] = useState(localStorage.getItem("mini") === "true"),
    [width, setWidth] = useState(
      Number(localStorage.getItem("sidebar")) || 272,
    );
  const [prefs, setPrefs] = useState<Preferences>(() =>
    JSON.parse(localStorage.getItem("preferences") || "{}"),
  );
  const tr = textFor(prefs["语言"] || "中文");
  const skin = skinFor(prefs["界面风格"]);
  const endfield = skin !== "classic";
  const applyDesk = useCallback((next: Desk) => {
    setLoaded(true);
    setDesk((previous) => reconcileDesk(previous, next));
  }, []);
  const outbox = useMessageOutbox(serverDesk, applyDesk);
  const desk = useMemo(() => {
    const provisional = new Map<string, Session>();
    for (const m of outbox.messages) {
      if (!m.newSession || provisional.has(m.session) || serverDesk.sessions.some(s => s.id === m.session)) continue;
      provisional.set(m.session, {
        id: m.session, workspace: m.workspace, title: (m.text.trim() || m.files[0]?.name || "新会话").slice(0, 40),
        agent: m.agent, model: m.model, effort: m.effort, fastMode: m.fastMode, mode: m.mode, permission: m.permission,
        updatedAt: m.createdAt, messages: [],
      });
    }
    const sessions = provisional.size ? [...provisional.values(), ...serverDesk.sessions] : serverDesk.sessions;
    // Only filter the workbench view. Delivery and reconciliation still see every session.
    const hidden = new Set(serverDesk.archivedWorkspaces);
    if (!hidden.size) return provisional.size ? { ...serverDesk, sessions } : serverDesk;
    return {
      ...serverDesk,
      workspaces: serverDesk.workspaces.filter(path => !hidden.has(path)),
      folders: serverDesk.folders.filter(path => !hidden.has(path)),
      sessions: sessions.filter(s => isPersonal(s) || !hidden.has(s.workspace)),
      jobs: serverDesk.jobs.filter(job => !hidden.has(job.workspace)),
    };
  }, [serverDesk, outbox.messages]);
  const update = useCallback(
    async (op?: Record<string, unknown>) => {
      const next = await deskRequest(op);
      applyDesk(next);
      return next;
    },
    [applyDesk],
  );
  useEffect(() => {
    let alive = true,
      events: EventSource | undefined;
    void deskRequest()
      .then((next) => {
        if (!alive) return;
        applyDesk(next);
        if (!alive) return;
        events = new EventSource(workspaceUrl("/api/desk/events", session));
        events.onmessage = (e) => {
          applyDesk(JSON.parse(e.data));
        };
      })
      .catch((e) => setError(e.message));
    return () => {
      alive = false;
      events?.close();
    };
  }, [session, applyDesk]);
  useEffect(() => {
    const resize = () => {
      setViewport(innerWidth);
      if (innerWidth < 1024 !== viewport < 1024) setCompact(innerWidth < 1024);
      setDrawer(false);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [viewport < 1024]);
  useEffect(() => {
    const fn = () => {
      setPage("会话");
      setSession(location.hash.slice(1));
    };
    window.addEventListener("hashchange", fn);
    return () => window.removeEventListener("hashchange", fn);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.skin = skin;
    document.documentElement.dataset.font = fontFor(prefs["界面字体"], skin);
    document.documentElement.lang =
      languageTags[Math.max(0, languages.indexOf(prefs["语言"] || "中文"))];
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => {
      const theme = prefs["外观"];
      document.documentElement.dataset.theme =
        theme === "深色" || (theme !== "浅色" && scheme.matches)
          ? "dark"
          : "light";
    };
    syncTheme();
    scheme.addEventListener("change", syncTheme);
    return () => scheme.removeEventListener("change", syncTheme);
  }, [prefs["语言"], prefs["外观"], prefs["界面字体"], skin]);
  const hide = useCallback(() => setPopup(null), []);
  function menu(
    anchor: HTMLElement,
    items: MenuItem[],
    layout?: Popover["layout"],
  ) {
    setPopup((old) =>
      layout === "permission" && old?.anchor === anchor
        ? null
        : { anchor, items, layout },
    );
  }
  function navigate(p: string) {
    setPage(p);
    setPopup(null);
    setDrawer(false);
  }
  function openSession(s: Session) {
    navigate("会话");
    if (!isPersonal(s)) {
      setWorkspace(s.workspace);
      sessionStorage.setItem("workspace", s.workspace);
    }
    setSession(s.id);
    history.pushState(null, "", "#" + s.id);
  }
  function newChat(path?: string) {
    if (path) {
      setWorkspace(path);
      sessionStorage.setItem("workspace", path);
    }
    navigate("会话");
    setSession("");
    history.pushState(null, "", location.pathname);
  }
  const current = desk.sessions.find((s) => s.id === session),
    activeFolder =
      current?.workspace ||
      (desk.workspaces.includes(workspace) ? workspace : "");
  // Existing databases predate lastSelection. Only real CLI sessions can supply a fallback.
  const previousRun = desk.lastSelection
    ? undefined
    : desk.sessions.reduce<Session | undefined>(
        (recent, item) =>
          item.model &&
          (item.piSession || item.codexThread) &&
          (!recent || (item.updatedAt || 0) > (recent.updatedAt || 0))
            ? item
            : recent,
        undefined,
      );
  const personal = !!current && isPersonal(current);
  const personalOpen = personal && page === "会话";
  const [listVersion, resetList] = useState(0);
  const lastAssistant = useRef(sessionStorage.getItem("last-assistant"));
  useEffect(() => {
    if (personal) {
      lastAssistant.current = session;
      sessionStorage.setItem("last-assistant", session);
    }
  }, [personal, session]);
  function enterPersonal() {
    void update({ action: "open-personal" }).then(d => {
      const previous = d.sessions.find(s => s.id === lastAssistant.current && isPersonal(s) && !s.archived);
      const target = previous || d.sessions.find(s => s.id === PERSONAL_SESSION_ID);
      if (target) openSession(target);
    }).catch(e => setError(e.message));
  }
  const outgoing = outbox.messages.filter(item => item.session === session && !hasReceipt(current, item.id));
  // Older IndexedDB records predate the saved queue placement.
  const inQueue = (item: OutgoingMessage) => item.queued ?? hasPendingTurn(current);
  const hasMessages = !!current && (messageCountOf(current) > 0 || outgoing.length > 0);
  useEffect(() => {
    if (desk.archivedWorkspaces?.includes(workspace)) {
      setWorkspace("");
      sessionStorage.removeItem("workspace");
    }
    if (loaded && outbox.ready && session && !current) {
      setSession("");
      history.replaceState(null, "", location.pathname);
    }
  }, [loaded, outbox.ready, session, current, workspace, desk.archivedWorkspaces]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const loadEarlier = async (beforePrepend: () => void) => {
    if (!current || historyLoading || !current.messages.length) return;
    const id = current.id;
    const firstId = current.messages[0].id;
    const snapshot = current.messages;
    const offset = current.messageOffset ?? 0;
    setHistoryLoading(true);
    setDesk((previous) => ({
      ...previous,
      sessions: previous.sessions.map((item) =>
        item.id === id ? { ...item, historyLoaded: true } : item,
      ),
    }));
    try {
      const page = await sessionRequest(id, firstId);
      if (page.messages.length && location.hash.slice(1) === id) beforePrepend();
      setDesk((previous) => ({
        ...previous,
        sessions: previous.sessions.map((item) => {
          if (
            item.id !== id ||
            !item.messages.length ||
            location.hash.slice(1) !== id
          )
            return item;
          // A live turn may advance the latest page while the older page is in flight.
          const overlap = snapshot.slice(
            0,
            Math.max(0, (item.messageOffset ?? 0) - offset),
          );
          const seen = new Set<string>();
          const messages = [
            ...page.messages,
            ...overlap,
            ...item.messages,
          ].filter((message) => {
            if (seen.has(message.id)) return false;
            seen.add(message.id);
            return true;
          });
          return {
            ...item,
            messages,
            messageOffset: page.messageOffset,
            historyLoaded: true,
          };
        }),
      }));
    } catch (error) {
      setError(String(error));
    } finally {
      setHistoryLoading(false);
    }
  };
  const mobile = viewport < 768;
  const collapsed = !mobile && compact;
  const compactList = inspect || viewport - (mobile || compact ? 0 : width) < 855;
  const createAssistant = () => setDialog("create-personal");
  const closeDialog = () => setDialog("");
  const personalList = personalOpen && (
    <PersonalList key={listVersion} sessions={desk.sessions} active={session}
      create={createAssistant} select={s => { closeDialog(); if (s.id !== session) openSession(s); }}
      close={compactList ? closeDialog : undefined} />
  );
  function toggle() {
    if (mobile) setDrawer((v) => !v);
    else {
      setCompact(!compact);
      localStorage.setItem("mini", String(!compact));
    }
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (document.querySelector("[role=dialog]") || e.isComposing || !e.key)
        return;
      const action = Object.entries(readBindings()).find(
        ([, key]) => key && key === keyName(e),
      )?.[0];
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case "快捷键速查":
          setDialog("shortcuts");
          break;
        case "新会话":
          if (personalOpen) createAssistant();
          else newChat();
          break;
        case "展开／收起左侧栏":
          toggle();
          break;
        case "打开设置":
          setDialog("settings");
          break;
        case "添加工作区":
          setDialog("workspace");
          break;
        case "展开／收起右侧栏":
          setInspect((v) => !v);
          break;
        case "搜索会话":
          if (personalOpen) {
            if (compactList) setDialog("personal-list");
            requestAnimationFrame(() => document.dispatchEvent(new Event("personal-search")));
            break;
          }
          if (mobile) setDrawer(true);
          document.dispatchEvent(new Event("thindesk-search"));
          break;
      }
    };
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  });
  const toggleLabel = mobile || collapsed ? "打开侧边栏" : "收起侧边栏";
  const headerStats = hasMessages && current ? (
    personal
      ? <ContextUsageButton usage={current.tokenUsage} onClick={() => setDialog("personal-usage")} />
      : <ThreadUsage session={current} openInsights={() => navigate("上下文洞察")} />
  ) : null;
  const headerActions = (
    <>
      {personalOpen && compactList && (
        <MotionButton size="icon" variant="ghost" aria-label={tr("切换助手会话")} onClick={() => setDialog("personal-list")}>
          <MessagesSquare size={17} />
        </MotionButton>
      )}
      {!hasMessages && !personal && <AccountQuota />}
      {(hasMessages || personal) && (
        <MotionButton
          size="icon"
          variant="ghost"

          aria-label="会话操作"
          onClick={(e) =>
            menu(e.currentTarget, [
              ...(personal ? [
                { label: "新建助手会话", action: createAssistant },
                { label: "编辑助手会话", action: () => setDialog("edit-personal") },
                { label: "会话统计", action: () => setDialog("personal-usage") },
              ] : [{ label: "新会话", action: () => newChat() }]),
              ...(current?.personal?.fromProject ? [{
                label: "移回项目",
                action: () => void update({ action: "move-personal", session: current.id, personal: false })
                  .then(d => {
                    const moved = d.sessions.find(s => s.id === current.id);
                    if (moved && !d.archivedWorkspaces?.includes(moved.workspace)) openSession(moved);
                    else enterPersonal();
                  }).catch(e => setError(String(e))),
              }] : []),
              { label: "设置", action: () => setDialog("settings") },
            ])
          }
        >
          <Icon name="more" size={16} />
        </MotionButton>
      )}
      {activeFolder && !inspect && (
        <MotionButton
          size="icon"
          variant="ghost"

          aria-label="打开右侧边栏"
          onClick={() => setInspect(true)}
        >
          <Icon name="sidebar" />
        </MotionButton>
      )}
    </>
  );
  function discardOutgoing(id: string) {
    // Dropping the last unacknowledged item also removes its provisional session.
    // Carry the *next* unsent draft (including its Files) back to the new-chat composer.
    if (current && !serverDesk.sessions.some(s => s.id === current.id) && outgoing.length === 1 && outgoing[0].id === id) {
      discardedDraftScope.current = current.id;
      setWorkspace(current.workspace);
      sessionStorage.setItem("workspace", current.workspace);
      setSession("");
      history.replaceState(null, "", location.pathname);
    }
    outbox.remove(id);
  }
  const outgoingRows = outgoing.filter(item => !inQueue(item)).map(item =>
    <OutgoingMessageRow key={item.id} item={item} personal={personal} retry={outbox.send} discard={discardOutgoing} />
  );
  const loadingThread = (
    <>
      <ChatAppHeader
        title={personal && current ? <PersonalHeading session={current} /> : current?.title}
        stats={headerStats}
        toggleLabel={toggleLabel}
        actions={headerActions}
      />
      {outgoingRows.length ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-5" aria-label="对话记录">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">{outgoingRows}</div>
        </div>
      ) : (
        <div className="min-h-0 flex-1" role="status" aria-label="正在加载会话">
          <span className="sr-only">正在加载会话…</span>
        </div>
      )}
    </>
  );
  return (
    <AssistantProvider
      session={current}
      outgoingQueue={outgoing.filter(inQueue)}
      retryOutgoing={outbox.send}
      discardOutgoing={discardOutgoing}
      scope={session}
      selectionReady={loaded && outbox.ready && (!session || !!current)}
      lastSelection={
        desk.lastSelection ||
        (previousRun && {
          agent: previousRun.agent || (previousRun.piSession ? "pi" : "codex"),
          model: previousRun.model!,
          effort: previousRun.effort,
        })
      }
      workspace={activeFolder}
      defaultPermission={prefs["权限"] || "完全权限"}
      stop={() => {
        void update({ action: "stop", session: current?.id }).catch((e) =>
          setError(e.message),
        );
      }}
      queueAction={async (operation) => {
        try {
          await update({ ...operation, session: current?.id });
        } catch (error) {
          setError(String(error));
          throw error;
        }
      }}
      send={async (
        text,
        attachments,
        mode,
        permission,
        agent,
        model,
        immediate,
        effort,
        fastMode,
      ) => {
        const id = current?.id || clientId();
        const sending = outbox.send({
          session: id, newSession: !serverDesk.sessions.some(s => s.id === id),
          workspace: activeFolder, id: clientId(), createdAt: Date.now(),
          text, files: attachments, mode, permission, agent, model, immediate, effort, fastMode,
        });
        if (current) messageScroller.current?.followLatest();
        else {
          setSession(id);
          history.pushState(null, "", "#" + id);
        }
        return sending;
      }}
    >
      <SkinContext value={skin}>
      <TextContext.Provider value={tr}>
        <ChatApp
          className="frame"
          sidebarWidth={width === 272 ? "17rem" : width + "px"}
          open={!compact}
          openMobile={drawer}
          onOpenChange={(open) => {
            setCompact(!open);
            localStorage.setItem("mini", String(!open));
          }}
          onOpenMobileChange={setDrawer}
          labels={{
            label: "导航",
            close: "关闭侧边栏",
            toggle: "展开或收起侧边栏",
          }}
          style={
            {
              "--sidebar": width + "px",
              "--message-size": (prefs["字号大小"] || defaultChatFontSize) + "px",
            } as CSSProperties
          }
        >
          <Sidebar
            active={session}
            highlightNew={endfield && !session && page === "会话"}
            act={update}
            desk={desk}
            collapsed={collapsed}
            toggle={toggle}
            pick={() => {
              setDrawer(false);
              setDialog("workspace");
            }}
            select={openSession}
            menu={menu}
            personal={enterPersonal}
            settings={() => {
              setDrawer(false);
              setDialog("settings");
            }}
            newChat={newChat}
            deleted={(id) => {
              if (location.hash.slice(1) === id) newChat();
            }}
          />
          {!mobile && !compact && (
            <div
              className="resizer"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  const w = Math.min(420, Math.max(264, e.clientX));
                  setWidth(w);
                  localStorage.setItem("sidebar", String(w));
                }
              }}
              onDoubleClick={() => {
                setWidth(272);
                localStorage.removeItem("sidebar");
              }}
            />
          )}
          <AnimatedSidebarInset className={"min-h-0 bg-background" + (personalOpen ? " personalLayout" : "")}>
            {!compactList && personalList}
            {page !== "会话" && (mobile || collapsed) && (
              <button
                className="drawerToggle iconButton"
                aria-label="打开侧边栏"
                onClick={toggle}
              >
                <Icon name="sidebar" />
              </button>
            )}
            {page === "会话" ? (
              <div
                className={"conversation " + (hasMessages ? "hasThread" : "")}
              >
                {!hasMessages && (
                  <ChatAppHeader
                    title={personal && current ? <PersonalHeading session={current} /> : endfield && activeFolder ? workspaceName(desk, activeFolder) : "ThinDesk"}
                    toggleLabel={toggleLabel}
                    actions={headerActions}
                  />
                )}
                {current && hasMessages && !current.messages.length && !outgoing.length && loadingThread}
                {current && (current.messages.length > 0 || outgoing.length > 0) && (
                  <Suspense fallback={loadingThread}>
                    <Thread
                      key={current.id}
                      projectLabel={endfield && !personal ? workspaceName(desk, current.workspace) : undefined}
                      scrollerControls={messageScroller}
                      headerStats={headerStats}
                      headerActions={headerActions}
                      toggleLabel={toggleLabel}
                      menu={menu}
                      branch={
                        personal
                          ? undefined
                          : (id) => {
                              void update({
                                action: "fork",
                                session: current.id,
                                message: id,
                              })
                                .then((d) => openSession(d.sessions[0]))
                                .catch((e) => setError(e.message));
                            }
                      }
                      codeViews={prefs["显示代码工作视图"] !== "关"}
                      stepDisplay={prefs["工作步骤展示"] || "标准"}
                      collapseTiming={prefs["工作步骤收起时机"] || "回答结束后"}
                      replyDisplay={prefs["收起后显示的回复"] || "全部回复"}
                      session={current}
                      outgoing={outgoingRows}
                      recover={async (message, action) => {
                        await update({ action, message, session: current.id });
                      }}
                      loadEarlier={loadEarlier}
                      historyLoading={historyLoading}
                      answer={(id, approved) => {
                        void update({
                          action: "approval",
                          session: current.id,
                          id,
                          approved,
                        }).catch((e) => setError(e.message));
                      }}
                    />
                  </Suspense>
                )}
                <div
                  className={
                    hasMessages
                      ? "shrink-0 bg-background p-3 md:pb-6"
                      : "seat"
                  }
                >
                  <Composer
                    discardedDraftScope={discardedDraftScope}
                    modelPreference={prefs[modelPreference]}
                    reasoningTokens={
                      current?.agent === "codex"
                        ? current.messages.at(-1)?.tokenUsage
                            ?.reasoningOutputTokens
                        : undefined
                    }
                    downloadLog={async () => {
                      try {
                        const { downloadSession } =
                          await import("../features/conversation/downloadSession");
                        await downloadSession(current, activeFolder);
                      } catch (error) {
                        setError(
                          error instanceof Error
                            ? error.message
                            : "下载日志失败",
                        );
                      }
                    }}
                    personal={personal}
                    personalName={personal ? current?.title : undefined}
                    popupLayout={popup?.layout}
                    hero={!hasMessages}
                    workspace={activeFolder}
                    projectName={workspaceName(desk, activeFolder)}
                    session={current?.id || ""}
                    running={!!current?.running}
                    pick={(anchor) =>
                      menu(
                        anchor,
                        desk.workspaces.length
                          ? desk.workspaces.map((path) => ({
                              label: workspaceName(desk, path),
                              selected: path === activeFolder,
                              action: () => newChat(path),
                            }))
                          : [{ label: "暂无项目，请先在侧栏创建" }],
                      )
                    }
                    menu={menu}
                  />
                  {!hasMessages && !personal && (
                    <RecentSessions
                      projectName={(path) => workspaceName(desk, path)}
                      sessions={desk.sessions.filter(
                        (s) => !isPersonal(s),
                      )}
                      select={openSession}
                    />
                  )}
                </div>
              </div>
            ) : page === "自动化任务" ? (
              <Jobs desk={desk} act={update} />
            ) : (
              <Insights
                desk={desk}
                back={() => navigate("会话")}
                select={openSession}
              />
            )}
          </AnimatedSidebarInset>
          {page === "会话" && activeFolder && inspect && (
            <Inspector
              key={personal ? session : activeFolder}
              desk={{ ...desk, sessions: desk.sessions.filter(s => personal ? s.id === session : !isPersonal(s)) }}
              workspace={activeFolder}
              onClose={() => setInspect(false)}
            />
          )}
          {popup && <Menu menu={popup} close={hide} />}
          {dialog === "personal-list" && personalOpen ? (
            <Dialog title={tr("助手会话列表")} close={closeDialog} className="personalDrawer">{personalList}</Dialog>
          ) : dialog === "personal-usage" && current && personalOpen ? (
            <Dialog title={tr("会话统计")} close={closeDialog} className="formDialog personalUsage">
              <h2>{tr("会话统计")}</h2>
              <ThreadUsage session={current} openInsights={() => { closeDialog(); navigate("上下文洞察"); }} />
            </Dialog>
          ) : (dialog === "create-personal" || dialog === "edit-personal") && current && personalOpen ? (
            <PersonalDialog key={current.id} current={current} create={dialog === "create-personal"} act={update}
              close={closeDialog} select={s => { resetList(v => v + 1); openSession(s); }} />
          ) : dialog === "shortcuts" ? (
            <Shortcuts close={() => setDialog("")} />
          ) : dialog === "workspace" ? (
            <Picker
              close={() => setDialog("")}
              choose={async (path, name) => {
                await update({ action: "workspace", path, name });
                newChat(path);
                setDialog("");
              }}
            />
          ) : dialog === "settings" ? (
            <Settings
              workspace={activeFolder}
              desk={serverDesk}
              setArchived={(path, archived) => update({action: "archive-workspace", path, archived})}
              values={prefs}
              openPanel={(panel) => {
                setDialog("");
                navigate(panel);
              }}
              update={(k, v) => {
                const n = { ...prefs, [k]: v };
                setPrefs(n);
                localStorage.setItem("preferences", JSON.stringify(n));
              }}
              close={() => setDialog("")}
            />
          ) : null}
          {error && (
            <div role="status" className="toast">
              {error}
              <Button
                variant="ghost"
                aria-label="关闭提示"
                onClick={() => setError("")}
              >
                <Icon name="close" size={16} />
              </Button>
            </div>
          )}
        </ChatApp>
      </TextContext.Provider>
      </SkinContext>
    </AssistantProvider>
  );
}
createRoot(document.getElementById("root")!).render(
  <DocumentLinks>
    <App />
  </DocumentLinks>,
);
