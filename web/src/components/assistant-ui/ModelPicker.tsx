import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from "@yoyodesk/ui";
import {
  Search,
  Check,
  ChevronDown,
  Code2,
  Sparkles,
} from "lucide-react";
import { useEffect, useState, type RefObject, type KeyboardEvent } from "react";
import { useAui } from "@assistant-ui/react";
import { MotionButton } from "@yoyodesk/ui";
import { useComposerOptions } from "../../features/conversation/AssistantProvider";
import type {
  AgentId,
  AgentModel,
} from "../../../../shared/models";

import { readModels, useModels } from "../../api/models";
import { ModelIcon } from "../ModelIcon";
import { modelChoices, readVisibleModels, unavailableGoModel } from "../../features/settings/modelVisibility";

export function ModelPicker({
  triggerRef, preference,
}: {
  preference?: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { options, configure, selectionReady } = useComposerOptions();
  const aui = useAui();
  const { groups, loading, error } = useModels();
  const [open, setOpen] = useState(false);
  const [stageOverride, setStage] = useState<AgentId | null>(null);
  const stage = stageOverride ?? options.agent;
  const [query, setQuery] = useState("");
  const selected = groups.find((group) => group.id === options.agent);
  const model = selected?.models.find((model) => model.id === options.model);
  const runner = options.agent === "pi" ? "Pi" : "Codex";
  const modelLabel = !selectionReady
    ? "读取会话模型…"
    : ((options.model && model?.name) ||
        options.model ||
        (groups.length ? "CLI 默认模型" : "读取模型…")) +
      (unavailableGoModel(options.model, selected) ? "（当前目录不可用）" : "");
  const label = selectionReady ? runner + " · " + modelLabel : modelLabel;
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
  const allowed = readVisibleModels(preference, groups)[stage];
  const models = current?.available ? modelChoices(current) : [];
  if (current?.available && options.agent === stage && options.model && !options.model.startsWith("opencode-go/") && !models.some(model => model.id === options.model))
    models.unshift({ id: options.model, name: options.model });
  const visible = models.filter(model => allowed.includes(model.id));
  const matches = visible.filter(model =>
    [model.name, model.id, model.provider].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  function choose(model: AgentModel) {
    configure({
      ...options,
      agent: stage,
      fastMode: stage === options.agent && model.id === options.model ? options.fastMode : undefined,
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
        if (value) void readModels().catch(() => {});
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
          <span className="truncate">{selectionReady && <span className="runnerLabel">{runner} · </span>}{modelLabel}</span>
          <ChevronDown size={12} />
        </MotionButton>
      </MorphPopoverTrigger>

      <MorphPopoverContent
        className="w-[min(21rem,calc(100vw-24px))] p-2"
        radius={12}
        shadow={false}
        side="top"
        align="end"
        sideOffset={8}
      >
        <div
          className="modelPicker flex max-h-[min(460px,50dvh)] flex-col overflow-hidden"
          role="menu"
          aria-label="选择运行器和模型"
          onKeyDown={navigateMenu}
        >
          <div className="modelRunners">
            {groups.map(group => (
              <button type="button" role="menuitem" key={group.id} aria-label={group.name}
                aria-current={stage === group.id || undefined} disabled={!group.available}
                onClick={() => { setStage(group.id); setQuery(""); }}>
                {group.id === "pi" ? <Sparkles size={14} /> : <Code2 size={14} />}
                {group.name}
              </button>
            ))}
          </div>
          <label className="modelFilter">
            <Search size={15} />
            <input autoFocus aria-label={"搜索 " + (current?.name ?? "") + " 模型"} placeholder="搜索模型…"
              value={query} onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  event.currentTarget.closest(".modelPicker")?.querySelector<HTMLElement>(".modelChoices button")?.focus();
                } else if (event.key === "Escape") {
                  setOpen(false);
                  setStage(null);
                  setQuery("");
                  triggerRef.current?.focus();
                }
                event.stopPropagation();
              }} />
          </label>
          <div className="modelChoices">
            {matches.map(model => {
              const checked = options.agent === stage && options.model === model.id;
              const detail = [model.provider, model.id === current?.defaultModel ? "CLI 默认" : undefined].filter(Boolean).join(" · ");
              return (
                <button type="button" role="menuitem" className={itemClass + " modelOption"}
                  key={model.id} aria-current={checked || undefined} aria-label={model.id || "默认 " + current?.name}
                  onClick={() => choose(model)}>
                  <ModelIcon agent={stage} provider={model.provider} />
                  <span className="modelOptionName">{model.name}{detail && <small>{detail}</small>}</span>
                  {checked && <Check size={15} />}
                </button>
              );
            })}
            {!matches.length && <p role="status" className="menuLabel">{error || (loading ? "正在获取模型…" : !current?.available ? "运行器不可用" : query ? "没有匹配的模型" : "在「设置 → 模型」添加常用模型")}</p>}
          </div>
          {current?.error && <p className="menuLabel">{current.error}</p>}
        </div>
      </MorphPopoverContent>
    </MorphPopover>
  );
}
