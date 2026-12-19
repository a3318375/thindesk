import { deskEnv } from "./environment.ts";
import { recordSubagent } from "./codex-subagents.ts";
import { codexInteraction } from "./interactions.ts";
import { fileChangeStats } from "../shared/activities.ts";
import { CodexProcess } from "./codex-process.ts";
import { archiveGeneratedImage } from "./reply-images.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { agents } from "./agents.ts";
import type { ActivityEntry } from "../shared/workspace.ts";
import { steerProgress, type AgentTurnOptions, type AgentControl, type SteerCallback, type SteerInput } from "./agent-turn.ts";

export function runCodex(o: AgentTurnOptions, runDirectory: string, previous?: CodexProcess, park?: (process: CodexProcess) => void) {
  const binary =
    deskEnv("CODEX") ||
    agents.find((a) => a.name === "Codex CLI")?.executable;
  if (!binary) throw Error("服务器未找到 Codex CLI");
  const requested = o.model || "";
  const go = requested.startsWith("opencode-go/");
  const model = go ? requested.slice("opencode-go/".length) : requested || undefined;
  const providerArgs: string[] = [];
  if (go) {
    const pi = deskEnv("PI") || agents.find(agent => agent.name === "Pi CLI")?.executable;
    if (!pi) throw Error("OpenCode Go 需要通过 Pi 读取已配置的凭据");
    providerArgs.push(
      "-c", 'model_provider="opencode-go"',
      "-c", 'model_providers.opencode-go.name="OpenCode Go"',
      "-c", 'model_providers.opencode-go.base_url="https://opencode.ai/inference/go/openai/v1"',
      "-c", 'model_providers.opencode-go.wire_api="responses"',
      "-c", "model_providers.opencode-go.auth.command=" + JSON.stringify(pi),
      "-c", 'model_providers.opencode-go.auth.args=["auth","print-api-key","--provider","opencode-go"]',
    );
  }
  const sandbox =
    o.permission === "完全权限"
      ? "danger-full-access"
      : o.permission === "工作区内修改"
        ? "workspace-write"
        : "read-only";
  const key = JSON.stringify([binary, providerArgs, o.cwd, o.permission]);
  const reuse = previous && !previous.lifetime.signal.aborted && previous.thread === o.thread && previous.key === key &&
    (!model || model === previous.model) && (!o.effort || o.effort === previous.effort);
  if (!reuse) previous?.close();
  const connection = reuse ? previous : new CodexProcess(binary, [...providerArgs, "-c", "features.default_mode_request_user_input=true", "-c", "features.multi_agent_v2=true", "app-server", "--listen", "stdio://"], o.cwd, key);
  const child = connection.child;
  const initId = ++connection.sequence, threadId = ++connection.sequence, startId = ++connection.sequence;
  let thread = o.thread,
    turn = "",
    closed = false,
    cancelled = false;
  let interruptId: number | undefined;
  let compacting = false;
  let timer: NodeJS.Timeout | undefined,
    temp = "";
  const items = new Map<string, { text: string; phase?: string; complete?: boolean }>();
  const interruptedMessages = new Set<string>();
  const activity = new Map<string, ActivityEntry>();
  const imageWrites: Promise<void>[] = [];
  let canResumeMissingThread = !!reuse;
  const steering = new Map<number, (accepted: boolean, note?: string) => void>();
  const replyText = (completeOnly = false) => [...items.values()]
    .filter(item => item.phase !== "commentary" && (!completeOnly || item.complete))
    .map(item => item.text).join("\n\n");
  function updateText() {
    for (const [id, item] of items) {
      if (item.phase === "commentary" && activity.get(id)?.kind !== "question")
        activity.set(id, {
          id,
          kind: "commentary",
          label: item.text.split("\n", 1)[0].slice(0, 100),
          text: item.text,
        });
    }
    o.onActivity([...activity.values()]);
    o.onText(replyText());
  }
  const send = (object: object) => {
    if (!closed && !child.stdin.destroyed)
      child.stdin.write(JSON.stringify(object) + "\n");
  };
  const request = (id: number, method: string, params: object) =>
    send({ id, method, params });
  function reportModel(actual: string, effort?: string, provider?: string) {
    const fromGo = provider ? provider === "opencode-go" : go;
    // Go models have no Codex effort catalog. A native fallback effort is not a user selection.
    connection.model = actual;
    connection.effort = effort;
    o.onModel(fromGo ? "opencode-go/" + actual : actual, fromGo ? undefined : effort);
  }
  function finish(notice?: string, completed = false) {
    if (closed) return;
    if (compacting) o.onCompaction?.("error", notice || "CLI 已结束本轮，上下文整理未完成");
    for (const done of steering.values()) done(false, "本轮已结束，保留在下一轮队列");
    steering.clear();
    closed = true;
    clearTimeout(timer);
    connection.onLine = undefined;
    connection.onFailure = undefined;
    if (completed && !notice && !cancelled && park && thread && !connection.lifetime.signal.aborted) {
      connection.thread = thread;
      connection.lastTurn = turn;
      park(connection);
    } else connection.close();
    if (temp) rmSync(temp, { recursive: true, force: true });
    const end = () => o.onEnd(cancelled ? "已停止生成。" : notice);
    if (imageWrites.length) void Promise.all(imageWrites).then(end);
    else end();
  }
  function startTurn() {
    const input: object[] = [];
    const text = (value: string) =>
      input.push({ type: "text", text: value, text_elements: [] });
    if (!o.thread && o.history.length) {
      text(
        "以下是本会话此前在网页中显示的对话记录。\n" +
          o.history
            .map((m) => (m.role === "user" ? "用户" : "助手") + "：" + m.text)
            .join("\n\n"),
      );
    }
    if (o.prompt) text(o.prompt);
    if (o.files.length) temp = mkdtempSync(join(tmpdir(), "yoyodesk-input-"));
    o.files.forEach((file, index) => {
      const path = join(
        temp,
        index + "-" + basename(file.name).replaceAll("\0", "_"),
      );
      writeFileSync(path, file.bytes, { mode: 0o600 });
      if (/^\.(png|jpe?g|webp|gif)$/i.test(extname(path)))
        input.push({ type: "localImage", path });
      else text("本轮附件 " + file.name + " 的本地路径：" + path);
    });
    request(startId, "turn/start", {
      threadId: thread,
      input,
      ...(o.fastMode !== undefined ? { serviceTierForTurn: o.fastMode ? "priority" : "default" } : {}),
      ...(model ? { model } : {}),
      ...(o.effort ? { effort: o.effort } : {}),
    });
  }
  function cancel() {
    if (closed || cancelled) return;
    cancelled = true;
    if (!turn) return finish();
    interruptId = ++connection.sequence;
    request(interruptId, "turn/interrupt", { threadId: thread, turnId: turn });
    clearTimeout(timer);
    timer = setTimeout(() => finish(), 3000);
  }
  function openThread() {
    request(threadId, thread ? "thread/resume" : "thread/start", {
      ...(thread ? { threadId: thread } : {}),
      model, modelProvider: go ? "opencode-go" : undefined,
      ...(o.effort ? { config: { model_reasoning_effort: o.effort } } : {}),
      cwd: o.cwd, sandbox,
      approvalPolicy: o.permission === "完全权限" ? "never" : "on-request",
    });
  }
  function handleLine(line: string) {
    try {
      const e = JSON.parse(line),
        p = e.params || {};
      const eventTurn = p.turnId || p.turn?.id;
      if (eventTurn && (eventTurn === connection.lastTurn || (turn && eventTurn !== turn && p.threadId === thread))) return;
      if (!e.method && steering.has(e.id)) {
        const done = steering.get(e.id)!; steering.delete(e.id);
        done(!e.error, e.error ? "CLI 当前无法接收，保留在下一轮队列" : undefined);
        return;
      }
      if (e.method && e.id != null) {
        const interaction = codexInteraction(e.method, String(e.id), p);
        if (interaction && o.onRequest) {
          o.onRequest(interaction.request, response => {
            send({ id: e.id, result: interaction.result(response) });
            o.onResolved?.(String(e.id));
          });
          return;
        }
        send({
          id: e.id,
          error: { code: -32601, message: "当前网页未启用此交互请求" },
        });
      } else if (e.error && e.id === startId && canResumeMissingThread && /thread.*(not found|not loaded)/i.test(e.error.message || "")) {
        // This request was rejected before a turn started. Reopen the saved native thread once.
        canResumeMissingThread = false;
        openThread();
      } else if (e.error) {
        if ([initId, threadId, startId, interruptId].includes(e.id)) finish(e.error.message || "Codex 请求失败");
      } else if (e.id === initId) {
        send({ method: "initialized", params: {} });
        openThread();
      } else if (e.id === threadId) {
        thread = e.result.thread.id;
        o.onThread(thread!);
        if (e.result.model || model) reportModel(e.result.model || model, e.result.reasoningEffort ?? o.effort, e.result.modelProvider);
        startTurn();
      } else if (e.id === startId) {
        turn = e.result.turn.id;
        clearTimeout(timer);
      } else if (e.method === "serverRequest/resolved") {
        o.onResolved?.(String(p.requestId));
      } else if (p.threadId && p.threadId !== thread && activity.has("agent:" + p.threadId)) {
        // Child notifications may share this connection. Only their final report belongs on the card.
        if (e.method === "item/completed" && p.item?.type === "agentMessage" &&
            p.item.phase !== "commentary" && p.item.text) {
          const child = activity.get("agent:" + p.threadId)!;
          activity.set(child.id, { ...child, output: p.item.text });
          o.onActivity([...activity.values()]);
        }
      } else if (thread && p.threadId === thread) {
        if ((e.method === "item/started" || e.method === "item/completed") && p.item?.type === "imageGeneration") {
          const item = p.item;
          const setImage = (status: ActivityEntry["status"], label: string, imageFile?: string) => {
            activity.set(item.id, { id: item.id, kind: "image", status, label, imageFile });
            o.onActivity([...activity.values()]);
          };
          if (e.method === "item/started") setImage("running", "正在生成图片");
          else if (item.failure || ["failed", "error", "cancelled", "incomplete"].includes(item.status)) {
            setImage("error", item.failure?.type === "usageLimitExceeded" ? "图片生成额度已用完" : "图片生成失败");
          } else {
            if (!activity.has(item.id)) setImage("running", "正在准备图片");
            imageWrites.push(archiveGeneratedImage(runDirectory, thread, item)
              .catch(() => undefined)
              .then(file => setImage("complete", file ? "图片已生成" : "图片已生成，预览不可用", file)));
          }
          return;
        }
        if ((e.method === "item/started" || e.method === "item/completed") &&
            (!turn || !p.turnId || p.turnId === turn) && p.item && recordSubagent(activity, p.item)) {
          o.onActivity([...activity.values()]);
          return;
        }
        if (e.method === "thread/settings/updated" && p.threadSettings?.model) {
          reportModel(p.threadSettings.model, p.threadSettings.effort ?? undefined, p.threadSettings.modelProvider);
          return;
        }
        if (e.method === "model/rerouted" && p.toModel && p.turnId === turn) {
          reportModel(p.toModel);
          return;
        }
        if ((e.method === "item/started" || e.method === "item/completed") && p.item?.type === "contextCompaction") {
          compacting = e.method === "item/started";
          o.onCompaction?.(compacting ? "running" : "complete");
          return;
        }
        if (e.method === "thread/compacted") { compacting = false; o.onCompaction?.("complete"); return; }
        if (e.method === "thread/tokenUsage/updated") {
          o.onUsage(p.tokenUsage);
          return;
        }
        if (e.method === "item/commandExecution/outputDelta") {
          const old = activity.get(p.itemId);
          const output = (old?.output || "") + p.delta;
          activity.set(p.itemId, {
            ...old,
            id: p.itemId,
            kind: "tool",
            label: old?.label || "执行命令",
            toolType: "terminal",
            output: output.slice(-8000),
            truncated: old?.truncated || output.length > 8000,
            status: "running",
          });
          o.onActivity([...activity.values()]);
          return;
        }
        if (e.method === "turn/plan/updated") {
          activity.set("execution-plan", {
            id: "execution-plan",
            kind: "plan",
            label: "执行计划",
            text: p.explanation || undefined,
            plan: p.plan,
          });
          o.onActivity([...activity.values()]);
          return;
        }
        if (e.method === "item/agentMessage/delta") {
          if (interruptedMessages.has(p.itemId)) return;
          const item = items.get(p.itemId) || { text: "" };
          items.set(p.itemId, { ...item, text: item.text + p.delta });
        } else if (
          (e.method === "item/started" || e.method === "item/completed") &&
          p.item?.type === "agentMessage"
        ) {
          if (interruptedMessages.has(p.item.id)) return;
          if (p.item.delivery === "async" && p.item.questions?.length && (!turn || !p.turnId || p.turnId === turn)) {
            const questions = p.item.questions.map((q: { title: string; options?: string[] }, index: number) => ({
              id: String(index), question: q.title, options: q.options?.map(label => ({ label })),
              allowCustom: true,
            }));
            activity.set(p.item.id, { id: p.item.id, kind: "question", label: questions[0].question, questions, text: p.item.text });
          }
          items.set(p.item.id, {
            text: p.item.text || items.get(p.item.id)?.text || "",
            phase: p.item.phase ?? items.get(p.item.id)?.phase,
            complete: e.method === "item/completed",
          });
        } else if (e.method === "item/reasoning/summaryTextDelta") {
          const old = activity.get(p.itemId);
          activity.set(p.itemId, {
            id: p.itemId,
            kind: "reasoning",
            label: "思考",
            text: (old?.text || "") + p.delta,
          });
          o.onActivity([...activity.values()]);
          return;
        } else if (
          (e.method === "item/started" || e.method === "item/completed") &&
          [
            "commandExecution",
            "fileChange",
            "mcpToolCall",
            "webSearch",
          ].includes(p.item?.type)
        ) {
          const item = p.item,
            done = e.method === "item/completed";
          const label =
            item.command ||
            item.tool ||
            (item.type === "webSearch" ? "搜索网页" : "修改文件");
          const rawOutput =
            typeof item.aggregatedOutput === "string"
              ? item.aggregatedOutput
              : activity.get(item.id)?.output ||
                (item.result ? JSON.stringify(item.result) : "");
          const output = String(rawOutput).slice(-8000);
          activity.set(item.id, {
            id: item.id,
            kind: "tool",
            toolName: item.type === "mcpToolCall" ? [item.server, item.tool].filter(Boolean).join("/") : item.type,
            label:
              item.type === "fileChange"
                ? "修改文件 · " +
                  (item.changes || [])
                    .map((change: { path: string }) =>
                      change.path.split("/").pop(),
                    )
                    .join("、")
                : String(label).slice(0, 200),
            action:
              item.type === "commandExecution"
                ? "run"
                : item.type === "fileChange"
                  ? "edit"
                  : item.type === "webSearch"
                    ? "search"
                    : "tool",
            files:
              item.type === "fileChange" && done && item.status === "completed"
                ? fileChangeStats(item.changes || [])
                : undefined,
            toolType:
              item.type === "commandExecution"
                ? "terminal"
                : item.type === "fileChange"
                  ? "diff"
                  : "tool",
            command: item.command || activity.get(item.id)?.command,
            commandActions: item.commandActions?.length ? item.commandActions : activity.get(item.id)?.commandActions,
            target: item.type === "webSearch" ? item.query || activity.get(item.id)?.target : undefined,
            exitCode:
              typeof item.exitCode === "number" ? item.exitCode : undefined,
            durationMs:
              typeof item.durationMs === "number" ? item.durationMs : undefined,
            truncated:
              String(rawOutput).length > 8000 ||
              activity.get(item.id)?.truncated,
            output:
              item.type === "fileChange"
                ? JSON.stringify(item.changes || [])
                : output,
            status:
              item.status === "failed" || item.status === "declined"
                ? "error"
                : done
                  ? "complete"
                  : "running",
          });
          o.onActivity([...activity.values()]);
          return;
        } else if (e.method === "turn/completed") {
          finish(
            p.turn.status === "failed"
              ? p.turn.error?.message || "Codex 回答失败。"
              : p.turn.status === "interrupted"
                ? "已停止生成。"
                : undefined,
            p.turn.status === "completed",
          );
          return;
        } else return;
        updateText();
      }
    } catch (e) {
      finish(e instanceof Error ? e.message : "Codex 响应无效");
    }
  }
  timer = setTimeout(() => finish("Codex 启动超时。"), 90000);
  connection.onLine = handleLine;
  connection.onFailure = finish;
  if (reuse) {
    o.onThread(thread!);
    if (connection.model) reportModel(connection.model, connection.effort);
    startTurn();
  } else request(initId, "initialize", {
    clientInfo: { name: "codex", title: "YoyoDesk", version: "1" },
  });
  const control: AgentControl = Object.assign(cancel, {
    steer(input: SteerInput, done: SteerCallback) {
      if (closed || cancelled || !turn) return done(false, "当前没有可接收补充的活动轮次");
      const id = ++connection.sequence;
      const parts: object[] = [{ type: "text", text: input.text, text_elements: [] }];
      if (input.files.length) temp ||= mkdtempSync(join(tmpdir(), "yoyodesk-input-"));
      for (const [index, file] of input.files.entries()) {
        const path = join(temp, `steer-${id}-${index}-` + basename(file.name).replaceAll("\0", "_"));
        writeFileSync(path, file.bytes, { mode: 0o600 });
        parts.push(/^\.(png|jpe?g|webp|gif)$/i.test(extname(path))
          ? { type: "localImage", path }
          : { type: "text", text: "附件 " + file.name + " 的本地路径：" + path, text_elements: [] });
      }
      const priorItems = [...items.keys()];
      const progress = steerProgress(replyText(input.answeringQuestion), [...activity.values()]);
      steering.set(id, (accepted, note) => {
        if (accepted) {
          for (const messageId of priorItems) {
            const entry = activity.get(messageId);
            if (entry?.kind === "question") continue;
            if (entry?.kind === "commentary") activity.set(messageId, { ...entry, beforeSteer: true });
            interruptedMessages.add(messageId);
            items.delete(messageId);
          }
          updateText();
        }
        done(accepted, note, progress);
      });
      request(id, "turn/steer", { threadId: thread, expectedTurnId: turn, input: parts, clientUserMessageId: input.id });
    },
  });
  return control;
}
