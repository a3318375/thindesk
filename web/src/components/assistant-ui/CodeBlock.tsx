import { memo } from "react";
import { ChatCodeBlock } from "@yoyodesk/ui";
import { copyText } from "../clipboard";
import type { SyntaxHighlighterProps } from "@assistant-ui/react-markdown";

const grammars = {
  bash: "bash",
  sh: "bash",
  shell: "bash",
  diff: "diff",
  json: "json",
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  jsx: "jsx",
  py: "python",
  python: "python",
} as const;

export const CodeBlock = memo(function CodeBlock({
  code,
  language,
  streaming = false,
}: Pick<SyntaxHighlighterProps, "code" | "language"> & {
  streaming?: boolean;
}) {
  const grammar = Object.hasOwn(grammars, language)
    ? grammars[language as keyof typeof grammars]
    : "text";
  return (
    <div className="chatCodeBlock">
      <ChatCodeBlock
        code={code}
        language={grammar}
        filename={
          grammar === "text" && language !== "text" ? language : undefined
        }
        showLineNumbers
        status={streaming ? "streaming" : "complete"}
        onCopy={() => copyText(code)}
        labels={{
          writing: "输出中",
          ready: "就绪",
          copy: "复制代码",
          copied: "已复制",
        }}
      />
    </div>
  );
});
