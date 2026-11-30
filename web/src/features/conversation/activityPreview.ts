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
  if (name === "rg" || name === "grep") {
    const options = args.findIndex(arg => !/^-[nilwFsSHh]+$/.test(arg));
    const pattern = args[options] === "-e" || args[options] === "--" ? args[options + 1] : args[options];
    return pattern && !pattern.startsWith("-") ? "搜索「" + pattern + "」" : "搜索文本";
  }
  if (name === "ls" || name === "find") {
    const target = args.findLast(arg => arg && !arg.startsWith("-"));
    const action = name === "ls" ? "查看目录" : "查找文件";
    return target ? action + " " + basename(target) : action;
  }
  if (name === "go" && args[0] === "list" && args.includes("-m")) {
    const module = args.at(-1);
    return module && !module.startsWith("-") ? "查询 Go 模块 " + basename(module) : "查询 Go 模块信息";
  }
  if (name === "node" && args.includes("--test")) return "运行测试";
  if (/^(?:python[23]?|node|bash|sh)$/.test(name) && args[0] && /^[\w./-]+\.(?:py|[cm]?js|ts|sh)$/.test(args[0])) return "运行脚本 " + basename(args[0]);
  if (name === "git" && args[0] === "ls-remote") return "查询远程仓库引用";
  if (name === "pwd") return "查看当前目录";
  if (name === "command" && args[0] === "-v") return "检查命令 " + (args[1] || "");
  if (name === "gh" && args[0] === "api") return "查询 GitHub 接口";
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

// Split only literal shell syntax. Unsupported scripts keep their verbatim details.
function shellActions(source: string): string[] {
  if (!source || source.length > 8000) return ["执行命令"];
  try {
    const tokens = parse(source, key => "$" + key);
    const [shell, flag, script] = tokens;
    if (tokens.length === 3 && typeof shell === "string" && ["sh", "bash", "zsh", "dash"].includes(basename(shell))
      && (flag === "-lc" || flag === "-c") && typeof script === "string") source = script;
    if (/[$`<>]/.test(source)) {
      if (/^\s*(?:python[23]?|node|bash|sh)\s+(?:-\s+)?<</.test(source)) return ["运行脚本"];
      return ["执行命令"];
    }
    // shell-quote treats newlines as whitespace. A newline inside quotes belongs to the argument.
    let normalized = "", quote = "", escaped = false;
    for (const ch of source.trim()) {
      normalized += ch === "\n" && !quote && !escaped ? ";" : ch;
      if (escaped) escaped = false;
      else if (ch === "\\" && quote !== "'") escaped = true;
      else if (quote === ch) quote = "";
      else if (!quote && (ch === "'" || ch === '"')) quote = ch;
    }
    if (quote || escaped) return ["执行命令"];
    const actions: string[] = [];
    let words: string[] = [];
    for (const token of parse(normalized)) {
      if (typeof token === "string") words.push(token);
      else if ("op" in token && token.op === "glob") words.push(token.pattern);
      else if ("op" in token && ["|", "&&", "||", ";"].includes(token.op)) {
        if (words.length) actions.push(programLabel(words[0], words.slice(1)));
        words = [];
      } else return ["执行命令"];
    }
    if (words.length) actions.push(programLabel(words[0], words.slice(1)));
    return actions.length ? actions : ["执行命令"];
  } catch {
    return ["执行命令"];
  }
}

export function commandSteps(entry: ActivityEntry): string[] {
  if (entry.commandActions?.length) return entry.commandActions.flatMap(action => {
    const target = action.path || action.name;
    if (action.type === "read") return target ? "读取 " + basename(target) : "读取文件";
    if (action.type === "listFiles") return target ? "查看目录 " + basename(target) : "查看目录";
    if (action.type === "search") return action.query ? "搜索「" + action.query + "」" : "搜索文本";
    return shellActions(action.command || entry.command || "");
  });
  return shellActions(entry.command || entry.label || "");
}

export function activityStepLabel(entry: ActivityEntry) {
  if (entry.command || entry.toolType === "terminal" || entry.action === "run") {
    const steps = commandSteps(entry);
    return steps.length > 1 ? steps[0] + " 等 " + steps.length + " 项操作" : steps[0];
  }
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
  if (entry.action === "search") return entry.target ? "搜索网页「" + entry.target + "」" : "搜索网页";
  if (entry.toolType === "diff") return target ? "修改 " + target : "修改文件";
  if (entry.toolName) return "调用扩展工具";
  return /^[\u3400-\u9fff]/.test(entry.label) ? entry.label : "执行工具";
}

export function recentToolSteps(entries: readonly ActivityEntry[]) {
  const limit = 5;
  const tools = entries.filter(entry => entry.kind === "tool");
  const visible = new Set(tools.filter(entry => entry.status === "running").slice(-limit));
  for (let i = tools.length - 1; i >= 0 && visible.size < limit; i--) visible.add(tools[i]);
  return tools.filter(entry => visible.has(entry));
}
