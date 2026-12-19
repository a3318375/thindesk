import {
  Archive,
  Bot,
  ArrowUpToLine,
  ArrowUp,
  ArrowDown,
  ArrowDownToLine,
  ListRestart,
  Copy,
  FilePlus2,
  FileText,
  MessageSquarePlus,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AISidebar,
  ResourceMenuAction,
  type SidebarResource,
  type SidebarResourceMenuControls,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuItem,
  AnimatedSidebarMenuButton,
} from "@yoyodesk/ui";
import {
  messageCountOf,
  isPersonal,
  workspaceName,
  type Desk,
  type Session,
} from "../../../../shared/workspace";
import { moveWithin, orderedSessions, type Move } from "../../../../shared/sidebar-order";
import { Button, Input } from "../../components/ui";
import { SessionSourceIcon } from "../../components/SessionSourceIcon";
import { useText } from "../../app/locale/text";
import { Fragment, useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { Dialog, type MenuItem, type Popover } from "../../components/Overlay";

const moves = [
  ["top", "置顶", ArrowUpToLine],
  ["up", "上移", ArrowUp],
  ["down", "下移", ArrowDown],
  ["bottom", "置底", ArrowDownToLine],
] as const;

type Props = {
  desk: Desk;
  active: string;
  highlightNew: boolean;
  act: (op: Record<string, unknown>) => Promise<Desk>;
  collapsed: boolean;
  toggle: () => void;
  pick: () => void;
  select: (session: Session) => void;
  menu: (
    el: HTMLElement,
    items: MenuItem[],
    layout?: Popover["layout"],
  ) => void;
  personal: () => void;
  settings: () => void;
  newChat: (path?: string) => void;
  deleted: (id: string) => void;
};
export function Sidebar(p: Props) {
  const tr = useText();
  const [search, setSearch] = useState(false),
    [term, setTerm] = useState("");
  const [expansion, setExpansion] = useState<Record<string, boolean>>(() =>
    JSON.parse(localStorage.getItem("workspace-expansion") || "{}"),
  );
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [layout, setLayout] = useState(
    () => localStorage.getItem("sidebar-layout") || "分项目显示",
  );
  const [sort, setSort] = useState(
    () => localStorage.getItem("sidebar-sort") || "最近更新",
  );
  const [order, setOrder] = useState<string[]>(() =>
    JSON.parse(localStorage.getItem("session-order") || "[]"),
  );
  const [sections, setSections] = useState<Record<string, boolean>>(() =>
    JSON.parse(localStorage.getItem("sidebar-sections") || "{}"),
  );
  const toggleSection = (key: string) =>
    setSections((previous) => {
      const next = { ...previous, [key]: previous[key] === false };
      localStorage.setItem("sidebar-sections", JSON.stringify(next));
      return next;
    });
  const [recentLimit, setRecentLimit] = useState(20);
  const [error, setError] = useState("");
  const [rename, setRename] = useState<Session | null>(null),
    [name, setName] = useState("");
  useEffect(() => {
    localStorage.setItem("workspace-expansion", JSON.stringify(expansion));
  }, [expansion]);
  useEffect(() => {
    localStorage.setItem("sidebar-layout", layout);
  }, [layout]);
  useEffect(() => {
    localStorage.setItem("sidebar-sort", sort);
  }, [sort]);
  useEffect(() => {
    const show = () => {
      setSearch(true);
      if (p.collapsed) p.toggle();
    };
    document.addEventListener("yoyodesk-search", show);
    return () => document.removeEventListener("yoyodesk-search", show);
  }, [p.collapsed, p.toggle]);
  const activeSession = p.desk.sessions.find(s => s.id === p.active);
  const assistant = activeSession && isPersonal(activeSession);
  const activeWorkspace = assistant ? undefined : activeSession?.workspace;
  useEffect(() => {
    if (activeWorkspace)
      setExpansion((previous) => ({ ...previous, [activeWorkspace]: true }));
  }, [p.active, activeWorkspace]);
  const sessions = p.desk.sessions.filter(
    (s) => !isPersonal(s) && !s.archived,
  );
  const recent = orderedSessions(
    sessions.filter((s) => messageCountOf(s) && s.title.toLowerCase().includes(term.toLowerCase())),
    sort === "手动排序" ? order : undefined,
  );
  function sessionActions(session: Session) {
    return [
      {
        label: "重命名",
        icon: Pencil,
        action: () => {
          setRename(session);
          setName(session.title);
        },
      },
      {
        label: "复制为新会话",
        icon: Copy,
        action: () => {
          void p
            .act({ action: "fork", session: session.id })
            .then((desk) => p.select(desk.sessions[0]))
            .catch((e) => setError(String(e)));
        },
      },
      {
        label: "移入个人助手",
        icon: Bot,
        action: () => {
          void p.act({ action: "move-personal", session: session.id, personal: true })
            .then(desk => {
              const moved = desk.sessions.find(s => s.id === session.id);
              if (moved) p.select(moved);
            }).catch(e => setError(String(e)));
        },
      },
      {
        label: "删除会话",
        icon: Trash2,
        action: () => {
          void p
            .act({ action: "delete-session", session: session.id })
            .then(() => p.deleted(session.id))
            .catch((error) => setError(String(error)));
        },
      },
    ];
  }
  function view(el: HTMLElement) {
    p.menu(el, [
      {
        label: "整理侧边栏",
        icon: "sidebar",
        children: ["分项目显示", "合并显示"].map((label) => ({
          label,
          selected: layout === label,
          action: () => setLayout(label),
        })),
      },
      {
        label: "最近会话排序",
        icon: "view-manual-order",
        children: ["最近更新", "手动排序"].map((label) => ({
          label,
          selected: sort === label,
          action: () => setSort(label),
        })),
      },
    ]);
  }
  const iconButton = (
    icon: string,
    label: string,
    action: (el: HTMLElement) => void,
  ) => (
    <button
      type="button"
      className="grid size-5 place-items-center rounded-md p-0 text-muted-foreground"
      aria-label={tr(label)}
      title={tr(label)}
      onClick={(e) => action(e.currentTarget)}
    >
      <Icon name={icon} size={16} />
    </button>
  );
  const byId = new Map(sessions.map((session) => [session.id, session]));
  function reorder(inRecent: boolean, id: string, move: Move, target?: string) {
    if (term) return;
    if (inRecent) {
      const ids = moveWithin(recent.map(s => s.id), id, move, target);
      if (!ids) return;
      // Keep the slots of hidden chats when editing a saved recent list.
      let next = ids;
      if (sort === "手动排序" && p.desk.archivedWorkspaces?.length) {
        const visible = new Set(ids);
        const previous = new Set(order);
        const slots = [...ids.filter(key => !previous.has(key)), ...previous];
        let i = 0;
        next = slots.map(key => visible.has(key) ? ids[i++] : key);
      }
      setOrder(next);
      setSort("手动排序");
      localStorage.setItem("session-order", JSON.stringify(next));
      return;
    }
    const session = byId.get(id);
    if (session && target && byId.get(target)?.workspace !== session.workspace) return;
    const op = session
      ? { action: "reorder-session", path: session.workspace, session: id }
      : { action: "reorder-workspace", path: id };
    void p.act({ ...op, move, target }).catch(e => setError(String(e)));
  }
  const resource = (session: Session): SidebarResource => ({
    id: session.id,
    kind: "file",
    label: session.title,
    menuLabel: session.title + " 的菜单",
    title: session.title + "\n" + workspaceName(p.desk, session.workspace),
  });
  const expanded = new Set<string>();
  const pageActions = new Map<string, () => void>();
  const buckets = new Map<string, Session[]>();
  for (const session of sessions) {
    const members = buckets.get(session.workspace);
    if (members) members.push(session);
    else buckets.set(session.workspace, [session]);
  }
  const sample = sessions.find(
    (session) => session.sampleUsage,
  )?.workspace;
  const projects = p.desk.workspaces.map((path): SidebarResource => {
    const rows = orderedSessions(buckets.get(path) || [], p.desk.workspaceSessionOrder?.[path]);
    buckets.set(path, rows);
    const required = rows
      .slice(0, 50)
      .reduce(
        (limit, session, i) =>
          session.id === p.active || session.running || session.pendingApproval
            ? Math.max(limit, i + 1)
            : limit,
        5,
      );
    const limit = Math.max(required, limits[path] || 0);
    const remaining = Math.max(0, rows.length - limit);
    const children = rows.slice(0, limit).map(resource);
    if (rows.length > required) {
      const id = "page:" + path;
      pageActions.set(id, () =>
        setLimits((prev) => ({ ...prev, [path]: remaining ? limit + 5 : 0 })),
      );
      children.push({
        id,
        label: remaining ? "展开其余 " + remaining + " 个会话" : "收起",
        kind: "file",
        hideMenu: true,
      });
    }
    if (expansion[path] ?? path === sample) expanded.add(path);
    const label = workspaceName(p.desk, path);
    return {
      id: path,
      title: path,
      label,
      menuLabel: label + " 的项目菜单",
      kind: "folder",
      children,
    };
  });
  function selectResource(id: string) {
    if (pageActions.has(id)) {
      pageActions.get(id)!();
      return;
    }
    const session = byId.get(id);
    if (session) {
      setSearch(false);
      setTerm("");
      p.select(session);
    }
  }
  function renderMenu(
    item: SidebarResource,
    { close }: SidebarResourceMenuControls,
    inRecent: boolean,
  ) {
    const session = byId.get(item.id);
    const rows = inRecent ? recent : session && buckets.get(session.workspace);
    const first = rows ? rows[0]?.id : p.desk.workspaces[0];
    const last = rows ? rows.at(-1)?.id : p.desk.workspaces.at(-1);
    const actions = session
      ? sessionActions(session)
      : [
          {
            label: "新建会话",
            icon: FilePlus2,
            action: () => p.newChat(item.id),
          },
          ...(p.desk.workspaceSessionOrder?.[item.id]?.length ? [{
            label: "恢复按时间排序",
            icon: ListRestart,
            action: () => void p.act({ action: "reorder-session", path: item.id, move: "reset" })
              .catch(e => setError(String(e))),
          }] : []),
          {
            label: "归档项目",
            icon: Archive,
            action: () => void p.act({ action: "archive-workspace", path: item.id, archived: true })
              .catch(e => setError(String(e))),
          },
          {
            label: "删除",
            icon: Trash2,
            action: () =>
              void p
                .act({ action: "delete-workspace", path: item.id })
                .catch((e) => setError(String(e))),
          },
        ];
    return <>
      {!term && first !== last && (
        <div className="sidebarMoves">
          {moves.map(([move, label, Glyph]) => (
            <button
              key={move}
              type="button"
              title={tr(label)}
              disabled={item.id === (move === "top" || move === "up" ? first : last)}
              onClick={() => {
                close();
                reorder(inRecent, item.id, move);
              }}
            >
              <Glyph size={15} />
              <span>{tr(label)}</span>
            </button>
          ))}
        </div>
      )}
      {actions.map((action) => (
        <Fragment key={action.label}>
          {action.icon === Trash2 && (
            <div aria-hidden="true" className="my-1 h-px bg-border" />
          )}
          <ResourceMenuAction
            icon={action.icon}
            onSelect={() => {
              close();
              action.action();
            }}
          >
            {tr(action.label)}
          </ResourceMenuAction>
        </Fragment>
      ))}
    </>;
  }
  const treeProps = (inRecent: boolean) => ({
    fixedStructure: true,
    activeId: p.active,
    onActiveChange: selectResource,
    renderMenu: (item: SidebarResource, controls: SidebarResourceMenuControls) =>
      renderMenu(item, controls, inRecent),
    onReorder: term ? undefined : (id: string, target: string, position: "before" | "after") =>
      reorder(inRecent, id, position, target),
    renderIcon: (item: SidebarResource) => {
      if (item.hideMenu) return <Icon name="down" size={14} />;
      if (item.kind !== "file") return undefined;
      const session = byId.get(item.id);
      return session?.channel ? (
        <SessionSourceIcon channel={session.channel} />
      ) : (
        <FileText className="size-4" data-channel="web" />
      );
    },
  });
  function groupLabel(key: string, title: string, actions?: React.ReactNode) {
    return (
      <AnimatedSidebarGroupLabel data-section={key} className="mb-1 flex h-8 shrink-0 items-start gap-1 px-2 text-xs font-medium normal-case tracking-normal">
        <button
          type="button"
          className="flex flex-1 items-start self-stretch rounded-sm bg-transparent p-0 text-left hover:text-foreground focus-visible:-outline-offset-2"
          aria-label={title}
          aria-expanded={sections[key] !== false}
          onClick={() => toggleSection(key)}
        >
          {tr(title)}
        </button>
        {actions}
      </AnimatedSidebarGroupLabel>
    );
  }
  return (
    <AnimatedSidebar
      ariaLabel={tr("导航")}
      collapsible="offcanvas"
      className="min-h-0"
      panelClassName="h-full bg-background"
    >
      <AnimatedSidebarContent className="gap-4 overflow-hidden px-2 py-4">
        <AnimatedSidebarGroup className="shrink-0 px-1 py-0">
          <AnimatedSidebarGroupContent>
            <nav aria-label="主要导航">
              <AnimatedSidebarMenu className="m-0 gap-1 p-0">
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    className="newChatLink font-normal"
                    isActive={p.highlightNew}
                    icon={<MessageSquarePlus className="size-4" />}
                    onSelect={() => p.newChat()}
                    aria-label={tr("新建会话")}
                  >
                    {tr("新聊天")}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    className="font-normal"
                    icon={<Icon name="mode" size={16} />}
                    isActive={assistant}
                    onSelect={p.personal}
                  >
                    {tr("个人助手")}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
                <AnimatedSidebarMenuItem>
                  <AnimatedSidebarMenuButton
                    className="font-normal"
                    icon={<Icon name="pref0" size={16} />}
                    onSelect={p.settings}
                  >
                    {tr("设置")}
                  </AnimatedSidebarMenuButton>
                </AnimatedSidebarMenuItem>
              </AnimatedSidebarMenu>
            </nav>
          </AnimatedSidebarGroupContent>
        </AnimatedSidebarGroup>
        <AnimatedSidebarGroup className="min-h-0 flex-1 px-1 py-0">
          {groupLabel(
            "projects",
            "项目",
            <>
              {iconButton("sliders", "整理与排序", view)}
              {iconButton("plus", "创建项目", p.pick)}
            </>,
          )}
          {search && (
            <Input
              autoFocus
              aria-label="搜索会话"
              placeholder="搜索会话"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearch(false);
                  setTerm("");
                }
              }}
            />
          )}
          <AnimatedSidebarGroupContent className="relative min-h-0 flex-1 overflow-hidden">
            <div className="h-full overflow-y-auto overscroll-contain pb-8 [overflow-anchor:none] [scrollbar-width:none]">
              {!term &&
                layout === "分项目显示" &&
                sections.projects !== false && (
                  <section className="projectList" aria-label="项目列表">
                    <AISidebar
                      {...treeProps(false)}
                      ariaLabel="项目会话"
                      items={projects}
                      expanded={expanded}
                      onToggleFolder={(path, open) => {
                        setExpansion((prev) => ({ ...prev, [path]: open }));
                        if (!open)
                          setLimits((prev) => ({ ...prev, [path]: 0 }));
                      }}
                    />
                    {!projects.length && (
                      <p className="sidebarEmpty">创建项目，开始工作</p>
                    )}
                  </section>
                )}
              <section className="recentList mt-4" aria-label="最近会话">
                {groupLabel("recent", "最近")}
                {sections.recent !== false && (
                  <>
                    <AISidebar
                      {...treeProps(true)}
                      ariaLabel="最近会话列表"
                      items={recent.slice(0, recentLimit).map(resource)}
                    />
                    {recent.length > recentLimit && (
                      <button
                        type="button"
                        className="p-2 text-xs text-muted-foreground"
                        onClick={() => setRecentLimit((limit) => limit + 20)}
                      >
                        显示更多会话
                      </button>
                    )}
                    {!recent.length && <p className="sidebarEmpty">暂无会话</p>}
                  </>
                )}
              </section>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background to-transparent"
            />
          </AnimatedSidebarGroupContent>
        </AnimatedSidebarGroup>
        {error && (
          <div role="alert">
            {error}
            <Button variant="ghost" onClick={() => setError("")}>
              关闭
            </Button>
          </div>
        )}
        {rename && (
          <Dialog
            title={tr("重命名会话")}
            close={() => setRename(null)}
            className="formDialog"
          >
            <h2>{tr("重命名会话")}</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await p.act({ action: "rename", session: rename.id, name });
                  setRename(null);
                } catch (error) {
                  setError(String(error));
                }
              }}
            >
              <Input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label={tr("会话名称")}
                required
              />
              <footer>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setRename(null)}
                >
                  {tr("取消")}
                </Button>
                <Button variant="primary" type="submit">
                  {tr("保存")}
                </Button>
              </footer>
            </form>
          </Dialog>
        )}
      </AnimatedSidebarContent>
    </AnimatedSidebar>
  );
}
