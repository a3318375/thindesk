import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from "@thindesk/ui";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Code2,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { useEffect, useState, type RefObject, type KeyboardEvent } from "react";
import { useAui } from "@assistant-ui/react";
import { MotionButton } from "@thindesk/ui";
import { useComposerOptions } from "../../features/conversation/AssistantProvider";
import type {
  AgentId,
  AgentModel,
  AgentModels,
} from "../../../../shared/models";

import { readModels } from "../../api/models";

export function ModelPicker({
  triggerRef,
}: {
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { options, configure, selectionReady } = useComposerOptions();
  const aui = useAui();
  const [groups, setGroups] = useState<AgentModels[]>([]);
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<AgentId | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!groups.length)
      void readModels()
        .then(setGroups)
        .catch((error) => setError(String(error)));
  }, [open, groups.length]);
  const selected = groups.find((group) => group.id === options.agent);
  const model = selected?.models.find((model) => model.id === options.model);
  const label = !selectionReady
    ? "读取会话模型…"
    : (options.agent === "pi" ? "Pi" : "Codex") +
      " · " +
      ((options.model && model?.name) ||
        options.model ||
        (groups.length ? "CLI 默认模型" : "读取模型…"));
  useEffect(
    () =>
      aui.modelContext.register({
        getModelContext: () => ({
          config: { modelName: options.model || undefined },
        }),
      }),
    [aui, options.model],
  );
  const current = groups.find((group) => group.id === stage);
  const models = current
    ? current.models.filter((model) => model.id || !current.defaultModel)
    : [];
  if (
    current &&
    options.agent === stage &&
    options.model &&
    !models.some((model) => model.id === options.model)
  )
    models.unshift({ id: options.model, name: options.model });
  function choose(model: AgentModel) {
    configure({
      ...options,
      agent: stage!,
      effort:
        stage === options.agent && model.id === options.model
          ? options.effort
          : undefined,
      model: model.id || current?.defaultModel || "",
      permission:
        stage === "pi" && options.permission === "工作区内修改"
          ? "仅可查看"
          : options.permission,
    });
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
    setStage(null);
    setQuery("");
  }
  function navigateMenu(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)',
      ),
    );
    if (!buttons.length) return;
    event.preventDefault();
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (i + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
            buttons.length;
    buttons[next].focus();
  }
  const itemClass =
    "flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted disabled:opacity-50";
  return (
    <MorphPopover
      className="min-w-0"
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) {
          setStage(null);
          setQuery("");
        }
      }}
    >
      <MorphPopoverTrigger>
        <MotionButton
          size="sm"
          ref={triggerRef}
          variant="ghost"
          className="modelTrigger h-8 min-w-0 max-w-52 gap-1.5 rounded-xl px-2 text-[13px] font-normal"
          aria-label={"选择运行器和模型，当前：" + label}
          title={label}
          disabled={!selectionReady}
        >
          {options.agent === "pi" ? (
            <Sparkles size={14} />
          ) : (
            <Code2 size={14} />
          )}
          <span className="truncate">{label}</span>
          <ChevronDown size={12} />
        </MotionButton>
      </MorphPopoverTrigger>

      <MorphPopoverContent
        className="w-[min(18rem,calc(100vw-24px))] p-1.5"
        radius={12}
        shadow={false}
        side="top"
        align="start"
        sideOffset={8}
      >
        <div
          className="modelPicker flex max-h-[min(460px,50dvh)] flex-col overflow-hidden"
          role="menu"
          aria-label="选择运行器和模型"
          onKeyDown={navigateMenu}
        >
          {!stage ? (
            <>
              <div className="px-2.5 py-1 text-xs text-muted-foreground">
                选择运行器
              </div>
              {groups.length ? (
                groups.map((group) => (
                  <button
                    type="button"
                    role="menuitem"
                    className={itemClass}
                    key={group.id}
                    aria-label={group.name}
                    disabled={!group.available}
                    onClick={(event) => {
                      event.preventDefault();
                      setStage(group.id);
                    }}
                  >
                    {group.id === "pi" ? (
                      <Sparkles size={16} />
                    ) : (
                      <Code2 size={16} />
                    )}
                    <span>{group.name}</span>
                    <small className="ml-auto text-[11px]">
                      {group.available
                        ? group.models.length - 1 + " 个模型"
                        : "未安装"}
                    </small>
                    <ChevronRight size={14} />
                  </button>
                ))
              ) : (
                <div role="status" className="menuLabel">
                  {error || "正在读取 CLI 模型…"}
                </div>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className={itemClass + " modelBack"}
                aria-label="返回运行器"
                onClick={(event) => {
                  event.preventDefault();
                  setStage(null);
                  setQuery("");
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(
                        '.modelPicker [role="menuitem"]',
                      )
                      ?.focus(),
                  );
                }}
              >
                <ArrowLeft size={14} />
                {current?.name} 模型
              </button>
              <input
                className="modelSearch mx-1 my-1 h-8 shrink-0 rounded-lg border-0 bg-muted px-2 text-sm outline-none"
                autoFocus
                aria-label={"搜索 " + current?.name + " 模型"}
                placeholder="搜索模型…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setOpen(false);
                    setStage(null);
                    setQuery("");
                    triggerRef.current?.focus();
                  } else if (event.key === "ArrowDown") {
                    event.preventDefault();
                    event.currentTarget.parentElement
                      ?.querySelector<HTMLElement>(
                        ".modelChoices [role=menuitem]",
                      )
                      ?.focus();
                  }
                  event.stopPropagation();
                }}
              />
              <div className="modelChoices">
                {models
                  .filter((model) =>
                    (model.name + model.id)
                      .toLowerCase()
                      .includes(query.toLowerCase()),
                  )
                  .map((model) => (
                    <button
                      type="button"
                      role="menuitem"
                      className={itemClass + " modelOption"}
                      key={model.id}
                      aria-label={model.id || "默认 " + current?.name}
                      onClick={() => choose(model)}
                    >
                      <span>
                        {model.name}
                        <small>
                          {model.id === current?.defaultModel
                            ? "CLI 默认"
                            : model.provider ||
                              (!model.id
                                ? "CLI 默认"
                                : model.id !== model.name
                                  ? model.id
                                  : "")}
                        </small>
                      </span>
                      {options.agent === stage &&
                        options.model === model.id && <Check size={14} />}
                    </button>
                  ))}
              </div>
              {current?.error && <p className="menuLabel">{current.error}</p>}
            </>
          )}
        </div>
      </MorphPopoverContent>
    </MorphPopover>
  );
}
