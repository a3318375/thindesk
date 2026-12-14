import type { MessageQueueProps, QueueEntry } from "../../components/assistant-ui/elements/message-queue";
import { messageBody } from "../../../../shared/workspace";
import { useModels } from "../../api/models";
import type { OutgoingMessage, OutboxRow } from "../../api/messageOutbox";
import type { AgentId, ModelSelection } from "../../../../shared/models";
import {
  AssistantRuntimeProvider,
  WebSpeechDictationAdapter,
  useExternalStoreRuntime,
  type AttachmentAdapter,
  type AppendMessage,
  type ExternalThreadQueueAdapter,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { Message, Session } from "../../../../shared/workspace";

const attachments: AttachmentAdapter = {
  accept: "*",
  async add({ file }) {
    return {
      id: Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
      name: file.name,
      type: file.type.startsWith("image/") ? "image" : "file",
      contentType: file.type,
      file,
      status: { type: "requires-action", reason: "composer-send" },
    };
  },
  async remove() {},
  async send(attachment) {
    return { ...attachment, status: { type: "complete" }, content: [] };
  },
};
function convertMessage(message: Message): ThreadMessageLike {
  return {
    id: message.id,
    role: message.role,
    content: [{ type: "text", text: messageBody(message) }],
    createdAt: message.createdAt ? new Date(message.createdAt) : undefined,
  };
}
type Options = {
  mode: string;
  permission: string;
  agent: AgentId;
  model: string;
  effort?: string;
  fastMode?: boolean;
};
const OptionsContext = createContext<{
  options: Options;
  configure: (value: Options) => void;
  selectionReady: boolean;
  draftScope: { current: string | null };
} | null>(null);
export function useComposerOptions() {
  const context = useContext(OptionsContext);
  if (!context) throw Error("缺少会话运行环境");
  return context;
}
const PendingQueueContext = createContext<MessageQueueProps>({ paused: false, entries: [], resume: () => {} });
export const usePendingQueue = () => useContext(PendingQueueContext);
export function AssistantProvider({
  session,
  outgoingQueue,
  retryOutgoing,
  discardOutgoing,
  workspace,
  lastSelection,
  selectionReady,
  scope,
  defaultPermission,
  send,
  stop,
  queueAction,
  children,
}: {
  session?: Session;
  outgoingQueue: OutboxRow[];
  retryOutgoing: (item: OutgoingMessage) => void;
  discardOutgoing: (id: string) => void;
  workspace: string;
  lastSelection?: ModelSelection;
  selectionReady: boolean;
  scope: string;
  defaultPermission: string;
  children: ReactNode;
  send: (
    text: string,
    files: File[],
    mode: string,
    permission: string,
    agent: AgentId,
    model: string,
    immediate?: boolean,
    effort?: string,
    fastMode?: boolean,
  ) => Promise<boolean>;
  stop: () => void;
  queueAction: (operation: Record<string, unknown>) => Promise<void>;
}) {
  const draftScope = useRef<string | null>(null);
  const [mode, setMode] = useState("标准模式");
  const [permission, setPermission] = useState(defaultPermission);
  useEffect(() => setPermission(defaultPermission), [defaultPermission]);
  const [legacySelection] = useState<ModelSelection | undefined>(() => {
    try {
      const value = JSON.parse(localStorage.getItem("agent-selection") || "null");
      if ((value?.agent === "pi" || value?.agent === "codex") && typeof value.model === "string")
        return value;
    } catch { /* Older browsers may not have a saved selection. */ }
  });
  const [override, setOverride] = useState<ModelSelection>();
  const [previousScope, setPreviousScope] = useState(scope);
  if (previousScope !== scope) {
    setPreviousScope(scope);
    setOverride(undefined);
  }
  const queued = session?.queue?.at(-1);
  const selection = override || (session
    ? { agent: session.agent || (session.piSession ? "pi" : "codex"), model: session.model || "", effort: session.effort,
        fastMode: queued && queued.agent === session.agent && queued.model === session.model ? queued.fastMode : session.fastMode }
    : lastSelection || legacySelection);
  const agent = selection?.agent || "codex";
  const { groups: catalog } = useModels();
  const needDefault = selectionReady && !selection?.model && !session?.codexThread && !session?.piSession;
  const model = selection?.model || (needDefault ? catalog.find(group => group.id === agent)?.defaultModel : "") || "";
  const codex = agent === "codex" ? catalog.find(group => group.id === "codex") : undefined;
  const supportsFast = codex?.models.some(entry => entry.id === (model || codex.defaultModel) && entry.supportsFast);
  const options: Options = {
    mode, agent, model, effort: selection?.effort,
    fastMode: supportsFast ? selection?.fastMode === true : undefined,
    permission: agent === "pi" && permission === "工作区内修改" ? "仅可查看" : permission,
  };
  function configure(value: Options) {
    if (value.agent !== agent || value.model !== model || value.effort !== options.effort || value.fastMode !== options.fastMode)
      setOverride({ agent: value.agent, model: value.model, effort: value.effort, fastMode: value.fastMode });
    setPermission(value.permission);
    setMode(value.mode);
  }
  const dictation = useMemo(
    () =>
      WebSpeechDictationAdapter.isSupported()
        ? new WebSpeechDictationAdapter({ language: "zh-CN", continuous: true })
        : undefined,
    [],
  );
  function dispatch(message: AppendMessage, immediate = false) {
    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    const files =
      message.attachments?.flatMap((attachment) =>
        attachment.file ? [attachment.file] : [],
      ) ?? [];
    if (draftScope.current && sessionStorage.getItem(draftScope.current) === text)
      sessionStorage.removeItem(draftScope.current);
    void send(text, files, options.mode, options.permission, options.agent, options.model, immediate, options.effort, options.fastMode)
      .then(accepted => {
        if (accepted) setOverride(current => current === override ? undefined : current);
      });
  }
  function act(operation: Record<string, unknown>) {
    void queueAction(operation).catch(() => {});
  }
  const entries: QueueEntry[] = (session?.queue ?? []).map(item => ({
    id: item.id, text: item.text || item.attachments.map(file => file.name).join("、"),
    locked: item.steering, note: item.steering ? "正在交给 CLI…" : item.steeringNote,
  }));
  for (const item of outgoingQueue) {
    entries.push({
      id: item.id, text: item.text || item.files.map(file => file.name).join("、"),
      local: true, locked: !item.error,
      note: item.waiting ? "等待前一条消息处理" : item.error ? undefined : "发送中…",
      failure: item.error ? { message: item.error, retry: () => retryOutgoing(item) } : undefined,
    });
  }
  const queue: ExternalThreadQueueAdapter = {
    items: entries.map(({ id, text }) => ({ id, prompt: text, parts: [{ type: "text", text }] })),
    steerItems: [],
    enqueue: (message) => {
      void dispatch(message);
    },
    // Normal sends enter FIFO; explicit steer asks the CLI without interrupting.
    steer: (message) => {
      void dispatch(message, message.steer === true);
    },
    move: (id, placement) => act({ action: "queue-move", id, placement }),
    remove: (id) => {
      const local = outgoingQueue.find(item => item.id === id);
      if (!local) act({ action: "queue-remove", id });
      else if (local.error) discardOutgoing(id);
    },
    edit: (id, message) =>
      act({
        action: "queue-edit",
        id,
        text: message.content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n"),
      }),
  };
  const runtime = useExternalStoreRuntime({
    messages: session?.messages ?? [],
    convertMessage,
    isRunning: !!session?.running,
    isSendDisabled: !selectionReady || !workspace,
    onCancel: async () => stop(),
    adapters: { attachments, dictation },
    onNew: async message => dispatch(message),
    queue,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <PendingQueueContext.Provider
        value={{
          paused: !!session?.queuePaused,
          entries,
          error: session?.queueError,
          resume: () => act({ action: "queue-resume" }),
        }}
      >
        <OptionsContext.Provider value={{ options, configure, draftScope, selectionReady }}>
          {children}
        </OptionsContext.Provider>
      </PendingQueueContext.Provider>
    </AssistantRuntimeProvider>
  );
}
