import { attachmentLimitError } from "../../../../shared/attachment-limits";
import { DelegateTask } from "./DelegateTask";
import { EffortPicker } from "../../components/assistant-ui/EffortPicker";
import { MessageQueue } from "../../components/assistant-ui/elements/message-queue";
import { ModelPicker } from "../../components/assistant-ui/ModelPicker";
import { ComposerAttachments } from "../../components/assistant-ui/ComposerAttachments";
import { MotionButton, PromptInput } from "@yoyodesk/ui";
import { Button as ActionButton, SectionTitle, Textarea } from "@endfield-ui/react";
import { ArrowUpRight, Plus, Square, Mic, Zap } from "lucide-react";
import { useSkin } from "../../app/skin";
import { ComposerPrimitive, useAui, useAuiState } from "@assistant-ui/react";
import { useComposerOptions, usePendingQueue } from "../conversation/AssistantProvider";
import { IconButton, Button } from "../../components/ui";
import { useText } from "../../app/locale/text";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { CommandMenu, matchingCommands } from "./CommandMenu";
import type { Popover, MenuItem } from "../../components/Overlay";
import s from "./Composer.module.css";
const permissionIcons: Record<string, string> = {
  仅可查看: "shield-check",
  工作区内修改: "shield-edit",
  完全权限: "permission",
};

type Props = {
  discardedDraftScope: { current: string | null };
  modelPreference?: string;
  workspace: string;
  projectName: string;
  reasoningTokens?: number;
  session: string;
  hero: boolean;
  running: boolean;
  pick: (anchor: HTMLElement) => void;
  downloadLog: () => void;
  personal: boolean;
  personalName?: string;
  popupLayout?: Popover["layout"];
  menu: (
    el: HTMLElement,
    items: MenuItem[],
    layout?: Popover["layout"],
  ) => void;
};
function EndfieldSubmit({ disabled, label, queued }: { disabled: boolean; label: string; queued: boolean }) {
  const tr = useText();
  return (
    <ActionButton type="submit" variant="action" size="sm" className={s.send}
      disabled={disabled} aria-label={label} title={label}>
      <span>{tr(queued ? "排队发送" : "发送")}</span>
      <ArrowUpRight size={17} aria-hidden />
    </ActionButton>
  );
}

export function Composer(p: Props) {
  const tr = useText();
  const second = useSkin() === "endfield-ii";
  const aui = useAui();
  const draft = useAuiState((s) => s.composer.text);
  const files = useAuiState((s) => s.composer.attachments);
  const attachmentError = attachmentLimitError(files.length, files.reduce((sum, f) => sum + (f.file?.size ?? 0), 0));
  const canSend = useAuiState((s) => s.composer.canSend);
  const { options, configure, draftScope } = useComposerOptions();
  const queue = usePendingQueue();
  const { mode, permission, agent } = options;
  const setMode = (mode: string) => configure({ ...options, mode });
  const setPermission = (permission: string) =>
    configure({ ...options, permission });
  const dictating = useAuiState((state) => state.composer.dictation != null);
  const speechSupported = useAuiState(
    (state) => state.thread.capabilities.dictation,
  );
  const [commandQuery, setCommandQuery] = useState<string | null>(null);
  const [delegateDraft, setDelegateDraft] = useState<string | null>(null);
  const card = useRef<HTMLFormElement>(null);
  const rows =
    commandQuery === null
      ? []
      : matchingCommands(commandQuery, agent === "codex");
  const commandsOpen = rows.length > 0;

  const permissionButton = useRef<HTMLButtonElement>(null);
  const modelButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null);
  const key = "draft/" + p.workspace + "/" + p.session;
  useEffect(() => {
    if (draftScope.current !== key) {
      const discarded = p.discardedDraftScope.current;
      p.discardedDraftScope.current = null;
      if (discarded && !p.session && draftScope.current === key + discarded) {
        sessionStorage.removeItem(draftScope.current);
      } else {
        aui.composer.reset();
        aui.composer.setText(sessionStorage.getItem(key) || "");
      }
      draftScope.current = key;
    }
    setCommandQuery(null);
    setDelegateDraft(null);
  }, [key, aui, draftScope, p.session, p.discardedDraftScope]);
  useEffect(() => {
    sessionStorage.setItem(key, draft);
  }, [draft, key]);
  function change(value: string) {
    aui.composer.setText(value);
    sessionStorage.setItem(key, value);
  }
  function chooseCommand(command: string) {
    setCommandQuery(null);
    const remaining = draft.replace(/^\/\S*$/, "");
    if (command === "delegate") {
      setDelegateDraft(remaining);
      return;
    }
    if (["file", "permission", "model", "export"].includes(command)) {
      if (remaining !== draft) change(remaining);
      if (command === "export") p.downloadLog();
      if (command === "file") file.current?.click();
      if (command === "permission") permissionButton.current?.click();
      if (command === "model") modelButton.current?.click();
      return;
    }
    change("/" + command + " " + remaining);
    input.current?.focus();
  }
  return (
    <div className={s.stack + " " + (p.hero ? s.hero : "")}>
      {p.hero && (
        <>
          {second ? (
            <SectionTitle variant="band" level={1} className={s.banner}
              subtitle={p.personal ? "Personal" : "Workspace"}>
              {p.personalName || tr("新建会话")}
            </SectionTitle>
          ) : <header className={s.headline}>
            <h1>{p.personalName || "有什么可以帮你？"}</h1>
          </header>}
          {!p.personal && (
            <div className={s.choices}>
              <Button variant="ghost" onClick={(e) => p.pick(e.currentTarget)}>
                <Icon name="folder" />
                <span className={s.projectLabel}>
                  {p.workspace ? p.projectName : "选择项目"}
                </span>
                <Icon name="down" size={12} />
              </Button>
              <Button
                variant="ghost"
                aria-label={tr("选择新任务使用的 Agent 预设")}
                onClick={(e) =>
                  p.menu(
                    e.currentTarget,
                    ["标准模式", "PTC 模式", "极简模式", "创造模式"].map(
                      (label) => ({
                        label,
                        selected: mode === label,
                        action: () => setMode(label),
                      }),
                    ),
                  )
                }
              >
                <Icon name="mode" />
                {tr(mode)}
                <Icon name="down" size={14} />
              </Button>
            </div>
          )}
        </>
      )}
      {delegateDraft !== null && agent === "codex" && (
        <DelegateTask
          draft={delegateDraft}
          close={() => setDelegateDraft(null)}
          apply={(value) => {
            change(value);
            setDelegateDraft(null);
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
      <MessageQueue {...queue} />
      {!p.workspace && !p.hero && (
        <Button
          variant="ghost"
          aria-label={tr("选择项目")}
          onClick={(e) => p.pick(e.currentTarget)}
        >
          {tr("选择一个项目开始")}
        </Button>
      )}
      <PromptInput
        inputComponent={second ? Textarea : undefined}
        submitComponent={second ? EndfieldSubmit : undefined}
        value={draft}
        disabled={!p.workspace}
        minRows={1}
        maxRows={4}
        textareaRef={input}
        aria-label={tr("消息")}
        placeholder={p.workspace ? tr("发送消息…") : tr("选择一个项目开始")}
        labels={{
          send: tr(p.running ? "追加提问" : "发送消息"),
          stop: tr("停止生成"),
        }}
        loading={p.running}
        queueWhileLoading
        canSubmit={canSend && !attachmentError}
        onStop={() => aui.thread.cancelRun()}
        onSubmit={() => aui.composer.send()}
        onValueChange={(value) => {
          change(value);
          setCommandQuery(/^\/\S*$/.test(value) ? value.slice(1) : null);
        }}
        formProps={{
          ref: card,
          "aria-label": "消息输入框",
          onDragOver: (e) => e.preventDefault(),
          onDrop: (e) => {
            e.preventDefault();
            if (p.workspace)
              for (const dropped of Array.from(e.dataTransfer.files))
                void aui.composer.addAttachment(dropped);
          },
        }}
        className={s.card}
        onPaste={(e) => {
          const images = Array.from(e.clipboardData.files).filter((file) =>
            file.type.startsWith("image/"),
          );
          if (!images.length) return;
          // Keep ordinary text paste native; screenshots become attachments.
          e.preventDefault();
          for (const file of images) void aui.composer.addAttachment(file);
        }}
        aria-controls={commandsOpen ? "composer-commands" : undefined}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
            e.stopPropagation();
            return;
          }
          if (commandsOpen) {
            if (e.key === "Escape") {
              e.preventDefault();
              setCommandQuery(null);
              return;
            }
            if (["ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
              e.preventDefault();
              return;
            }
          }
          if (e.key === "Enter" && attachmentError && (!e.shiftKey || e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            return;
          }
          if (e.key === "Enter" && e.shiftKey && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            aui.composer.send({ steer: true });
            return;
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            aui.composer.send();
          }
        }}
        aboveInput={
          <>
            {commandsOpen && (
              <CommandMenu
                rows={rows}
                anchor={card}
                close={() => setCommandQuery(null)}
                choose={chooseCommand}
              />
            )}
            {files.length > 0 && <ComposerAttachments files={files} />}
            {attachmentError && <p role="alert" className="text-sm text-destructive">{tr(attachmentError)}</p>}
          </>
        }
        leadingAction={
          <>
            <input
              type="file"
              multiple
              hidden
              ref={file}
              onChange={(e) => {
                const selected = Array.from(e.target.files || []);
                for (const file of selected)
                  void aui.composer.addAttachment(file);
                e.target.value = "";
              }}
            />
            <MotionButton
              variant="ghost"
              size="icon"
              className="shrink-0 rounded-full"
              aria-label={tr("添加文件或调用指令")}
              disabled={!p.workspace}
              aria-haspopup="listbox"
              aria-expanded={commandsOpen}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setCommandQuery(commandsOpen ? null : "");
                input.current?.focus();
              }}
            >
              <Plus size={16} />
            </MotionButton>
            {p.workspace && (
              <MotionButton size="sm"
                variant="ghost"
                ref={permissionButton}
                className={s.permission}
                aria-haspopup="menu"
                aria-expanded={p.popupLayout === "permission"}
                aria-label={"访问模式，当前：" + permission}
                title={permission}
                onClick={(e) =>
                  p.menu(
                    e.currentTarget,
                    Object.entries(permissionIcons)
                      .filter(
                        ([label]) => agent !== "pi" || label !== "工作区内修改",
                      )
                      .map(([label, icon]) => ({
                        label,
                        icon,
                        selected: label === permission,
                        action: () => setPermission(label),
                      })),
                    "permission",
                  )
                }
              >
                <Icon
                  name={permissionIcons[permission] || "permission"}
                  size={16}
                />
                <span>{tr(permission)}</span>
                <Icon name="down" size={12} />
              </MotionButton>
            )}
          </>
        }
        trailingActions={
          <>
            {options.fastMode !== undefined && (
              <IconButton
                type="button"
                icon={Zap}
                className={s.fastMode}
                aria-label={tr("快速模式")}
                aria-pressed={options.fastMode}
                title={tr(options.fastMode ? "快速模式已开启，点击切回标准速度" : "开启快速模式，消耗更多额度")}
                onClick={() => configure({ ...options, fastMode: !options.fastMode })}
              />
            )}
            <EffortPicker spent={p.reasoningTokens} />
            <ModelPicker triggerRef={modelButton} preference={p.modelPreference} />
            {dictating ? (
              <ComposerPrimitive.StopDictation asChild>
                <IconButton icon={Square} aria-label="停止语音输入" />
              </ComposerPrimitive.StopDictation>
            ) : (
              <ComposerPrimitive.Dictate asChild>
                <IconButton
                  icon={Mic}
                  aria-label="语音输入"
                  title={
                    speechSupported ? "语音输入" : "当前浏览器不支持语音输入"
                  }
                  disabled={!speechSupported || !p.workspace}
                />
              </ComposerPrimitive.Dictate>
            )}
          </>
        }
      />
    </div>
  );
}
