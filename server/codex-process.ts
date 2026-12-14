import { spawn } from "node:child_process";

// This connection is owned by one web chat's worker. Only the active turn holds callbacks.
export class CodexProcess {
  readonly child;
  readonly key: string;
  readonly lifetime = new AbortController();
  thread?: string;
  lastTurn?: string;
  model?: string;
  effort?: string;
  onLine?: (line: string) => void;
  onFailure?: (message: string) => void;
  sequence = 0;

  constructor(binary: string, args: string[], cwd: string, key: string) {
    this.key = key;
    const child = this.child = spawn(binary, args, { cwd, stdio: ["pipe", "pipe", "ignore"] });
    const fail = (message: string) => {
      this.lifetime.abort();
      this.onFailure?.(message);
    };
    child.on("error", error => fail(error.message));
    child.stdin.on("error", () => fail("Codex 连接已关闭。"));
    child.on("close", () => fail("Codex 进程提前退出。"));
    // JSONL is delimited by LF only; readline also splits valid U+2028/U+2029 text.
    let buffer = "";
    child.stdout.setEncoding("utf8").on("data", chunk => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (line.trim()) this.onLine?.(line);
      }
    });
  }

  close() {
    if (this.child.killed || this.child.exitCode !== null || this.child.signalCode !== null) return;
    this.lifetime.abort();
    this.child.stdin.end();
    this.child.kill("SIGTERM");
    const force = setTimeout(() => {
      if (this.child.exitCode === null && this.child.signalCode === null) this.child.kill("SIGKILL");
    }, 3000);
    force.unref();
  }
}
