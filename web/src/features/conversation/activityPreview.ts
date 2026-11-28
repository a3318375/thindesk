import { parse } from "shell-quote";
import type { ActivityEntry } from "../../../../shared/workspace";

function basename(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path;
}

function fileNames(paths: string[]) {
  const first = basename(paths[0]);
  if (paths.length === 1) return first;
  if (paths.length === 2) return first + "、" + basename(paths[1]);
  return first + " 等 " + paths.length + " 个文件";
}

function programLabel(program: string, args: string[]) {
  const name = basename(program);
  let paths: string[] = [];
  if (name === "cat") paths = args;
  if (name === "sed" && args[0] === "-n" && /^\d+(?:,\d+)?p$/.test(args[1])) paths = args.slice(2);
  if (paths[0] === "--") paths = paths.slice(1);
  if (paths.length && paths.every(path => path && !path.startsWith("-"))) return "读取 " + fileNames(paths);
  if (name === "rg" && args.includes("--files")) return "查找文件";
  if (name === "rg" || name === "grep") return "搜索文本";
  if (name === "ls") return "查看目录";
  if (name === "git" && args[0] === "status") return "查看 Git 状态";
  if (name === "git" && args[0] === "diff") return "查看 Git 差异";
  if (name === "npm") {
    const script = args[0] === "run" ? args[1] : undefined;
    if (script === "build") return "构建项目";
    if (script === "test" || args[0] === "test") return "运行测试";
    if (script && /^[\w:.-]+$/.test(script)) return "运行脚本 " + script;
  }
  return /^[\w.+-]+$/.test(name) ? "运行 " + name : "执行命令";
}

function commandLabel(command: string) {
  // Only describe literal arguments. Keep redirections, shell expansions and scripts in the full log.
  if (!command || command.length > 2000 || /[\r\n$`]/.test(command)) return "执行命令";
  try {
    let tokens = parse(command);
    const [shell, flag, script] = tokens;
    if (tokens.length === 3 && typeof shell === "string" && ["sh", "bash", "zsh", "dash"].includes(basename(shell))
      && (flag === "-lc" || flag === "-c") && typeof script === "string") {
      tokens = parse(script);
    }
    const words: string[] = [];
    let compound = false;
    for (const token of tokens) {
      if (typeof token === "string") {
        if (!compound) words.push(token);
      } else if ("op" in token && ["|", "&&", "||", ";"].includes(token.op)) {
        compound = true;
      } else {
        return "执行命令";
      }
    }
    if (!words.length) return "执行命令";
    const [program, ...args] = words;
    return programLabel(program, args) + (compound ? "等操作" : "");
  } catch {
    return "执行命令";
  }
}

export function activityStepLabel(entry: ActivityEntry) {
  if (entry.command || entry.toolType === "terminal") return commandLabel(entry.command || entry.label);
  const paths = entry.target ? [entry.target] : entry.files?.map(file => file.path);
  const target = paths?.length ? fileNames(paths) : "";
  switch (entry.toolName) {
    case "ls": return target ? "查看目录 " + target : "查看目录";
    case "find": return target ? "查找文件 " + target : "查找文件";
    case "grep": return target ? "搜索文本 " + target : "搜索文本";
    case "write": return target ? "写入 " + target : "写入文件";
  }
  if (entry.action === "read") return target ? "读取 " + target : "读取文件";
  if (entry.action === "edit" && target) return "修改 " + target;
  if (entry.action === "search") return "搜索网页";
  if (entry.toolType === "diff") return entry.label;
  return entry.toolName ? "调用 " + entry.toolName : entry.label || "执行工具";
}

export function recentToolSteps(entries: readonly ActivityEntry[]) {
  const limit = 5;
  const tools = entries.filter(entry => entry.kind === "tool");
  const visible = new Set(tools.filter(entry => entry.status === "running").slice(-limit));
  for (let i = tools.length - 1; i >= 0 && visible.size < limit; i--) visible.add(tools[i]);
  return tools.filter(entry => visible.has(entry));
}
