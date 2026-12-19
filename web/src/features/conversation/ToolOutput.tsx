import { useEffect, useState } from "react";
import { TerminalBlock } from "../../components/assistant-ui/elements/terminal-block";
import { copyText } from "../../components/clipboard";
import { FileDiff, type FileDiffLine } from "@yoyodesk/ui";
import { CodeBlock } from "../../components/assistant-ui/CodeBlock";
import { Button } from "../../components/ui";
import { messageRequest } from "../../api/desk";
import type { ActivityEntry, Message } from "../../../../shared/workspace";

function patchLines(patch: string): FileDiffLine[] {
  const lines: FileDiffLine[] = [];
  let oldLine: number | undefined;
  let newLine: number | undefined;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      continue;
    }
    if (
      line === "" ||
      (oldLine === undefined && /^(diff |index |--- |\+\+\+ )/.test(line))
    )
      continue;
    const type = line.startsWith("+")
      ? "added"
      : line.startsWith("-")
        ? "removed"
        : "context";
    const numbered = /^[+ -]/.test(line);
    lines.push({
      id: String(lines.length),
      type,
      content: numbered ? line.slice(1) : line,
      oldLine: numbered && type !== "added" ? oldLine : undefined,
      newLine: numbered && type !== "removed" ? newLine : undefined,
    });
    if (numbered && oldLine !== undefined && type !== "added") oldLine++;
    if (numbered && newLine !== undefined && type !== "removed") newLine++;
  }
  return lines;
}

export function ToolOutput({
  message,
  entry,
  file,
}: {
  message: Message;
  entry: ActivityEntry;
  file?: string;
}) {
  const [output, setOutput] = useState(
    entry.output ??
      (entry.id === "legacy-command" ? message.command : undefined),
  );
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const session = location.hash.slice(1);
  useEffect(() => {
    const initial =
      entry.output ??
      (entry.id === "legacy-command" ? message.command : undefined);
    if (initial !== undefined) {
      setOutput(initial);
      return;
    }
    const controller = new AbortController();
    setError("");
    void messageRequest(session, message.id, controller.signal)
      .then((result) => {
        setOutput(
          entry.id === "legacy-command"
            ? result.command || ""
            : result.activity?.find((item) => item.id === entry.id)?.output ||
                "暂无执行输出",
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(String(error));
      });
    return () => controller.abort();
  }, [
    entry.id,
    entry.output,
    entry.outputVersion,
    message.id,
    message.command,
    message.commandVersion,
    session,
    attempt,
  ]);
  if (error)
    return (
      <p role="status">
        {error}{" "}
        <Button onClick={() => retry((value) => value + 1)}>重试</Button>
      </p>
    );
  if (output === undefined)
    return (
      <p role="status" className="muted">
        正在加载执行记录…
      </p>
    );
  if (entry.toolType === "terminal" || entry.command) {
    const lines = output.split("\n");
    return (
      <div className="commandRecord">
        <TerminalBlock
          variant="log"
          command={entry.command || entry.label}
          lines={lines}
          visibleCount={lines.length}
          done={entry.status !== "running"}
          exitCode={entry.exitCode}
          failed={entry.status === "error"}
          durationMs={entry.durationMs}
          truncated={entry.truncated}
          maxCollapsedLines={10}
        />
      </div>
    );
  }
  if (entry.toolType === "diff") {
    try {
      const changes = JSON.parse(output) as { path: string; diff: string }[];
      return (
        <div className="activityDiffs">
          {changes
            .filter((change) => !file || change.path === file)
            .map((change, index) => {
              const lines = patchLines(change.diff || "");
              return (
                <div key={change.path + index} data-slot="code-diff">
                  <FileDiff
                    file={change.path}
                    lines={lines}
                    language="text"
                    onCopy={() => copyText(change.diff)}
                    defaultOpen
                    labels={{
                      applied: "已有变更",
                      changes: "文件变更",
                      copy: "复制差异",
                      copied: "已复制",
                    }}
                  />
                </div>
              );
            })}
        </div>
      );
    } catch {
      /* Older transcripts may have plain-text output. */
    }
  }
  return (
    <div className="commandRecord">
      <CodeBlock language="text" code={output || "暂无执行输出"} />
    </div>
  );
}
