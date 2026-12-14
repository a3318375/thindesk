import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { defaultCodexIdleMinutes, validCodexIdleMinutes } from "../shared/codex-idle.ts";

const settingFile = "codex-idle-minutes";
const ready = "codex-ready";
const prefix = "codex-next-";
const discard = "codex-release";
// Older workers do not archive images referenced by accepted progress segments.
const workerProtocol = 4;

// Archiving or deleting a chat also prevents its finishing turn from parking afterwards.
export function releaseChatProcess(data: string, runId?: string) {
  if (!runId) return;
  const directory = join(data, "runs", runId);
  if (existsSync(directory)) writeFileSync(join(directory, discard), "", { mode: 0o600 });
}

export function readCodexIdle(data: string) {
  try {
    const value = JSON.parse(readFileSync(join(data, settingFile), "utf8"));
    return validCodexIdleMinutes(value) ? value : defaultCodexIdleMinutes;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaultCodexIdleMinutes;
    throw error;
  }
}

export function writeCodexIdle(data: string, minutes: number) {
  const file = join(data, settingFile);
  const temporary = file + "." + randomUUID();
  writeFileSync(temporary, String(minutes), { mode: 0o600 });
  renameSync(temporary, file);
}

// A completed run offers exactly one worker. Renaming the offer also names the next run.
// If a worker died while idle, withdraw the unconsumed offer and start cold.
export function offerNextRun(previous: string, directory: string, sessionId: string, startCold: () => void) {
  const next = join(previous, prefix + basename(directory));
  let pid: number;
  try {
    const offer = JSON.parse(readFileSync(join(previous, ready), "utf8"));
    if (sessionId !== offer.owner || !Number.isSafeInteger(offer.pid) || offer.pid <= 0) return false;
    if (offer.protocol !== workerProtocol) {
      renameSync(join(previous, ready), join(previous, discard));
      return false;
    }
    pid = offer.pid;
    const minutes = readCodexIdle(dirname(dirname(previous)));
    if (minutes >= 0 && Date.now() - offer.since >= minutes * 60_000) return false;
    process.kill(pid, 0);
    renameSync(join(previous, ready), next);
  } catch { return false; }
  setTimeout(() => {
    if (existsSync(join(directory, "snapshot.json"))) return;
    try {
      renameSync(next, join(previous, discard));
    } catch {
      // A worker that already claimed the turn may still be starting it.
      try { process.kill(pid, 0); return; } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") return;
      }
      if (existsSync(join(directory, "snapshot.json"))) return;
    }
    startCold();
  }, 1500).unref();
  return true;
}

// This runs in the independent worker. The web service may restart while it is waiting.
export function waitForNextRun(directory: string, owner: string, signal: AbortSignal): Promise<string | undefined> {
  const data = dirname(dirname(directory));
  const since = Date.now();
  return new Promise(resolve => {
    let ended = false;
    let timer: NodeJS.Timeout | undefined;
    const watchers: ReturnType<typeof watch>[] = [];
    function finish(next?: string) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      watchers.forEach(w => w.close());
      signal.removeEventListener("abort", retire);
      resolve(next);
    }
    function takeNext() {
      const name = readdirSync(directory).find(name => name.startsWith(prefix));
      if (!name) return false;
      try { unlinkSync(join(directory, name)); } catch { return false; }
      finish(join(dirname(directory), name.slice(prefix.length)));
      return true;
    }
    function retire() {
      if (ended) return;
      try {
        // A successful rename by the Web wins even if expiry and delivery coincide.
        try { unlinkSync(join(directory, ready)); } catch { if (takeNext()) return; }
      } catch { /* The run directory may have been removed. */ }
      finish();
    }
    function schedule() {
      clearTimeout(timer);
      const minutes = readCodexIdle(data);
      if (minutes === -1) return;
      const remaining = minutes * 60_000 - (Date.now() - since);
      if (remaining <= 0) retire();
      else timer = setTimeout(retire, remaining);
    }
    try {
      if (signal.aborted || existsSync(join(directory, discard)) || !readCodexIdle(data)) return finish();
      watchers.push(watch(directory, (_event, name) => {
        if (ended) return;
        try {
          if (!name || name.startsWith(prefix)) takeNext();
          if (name === discard || !existsSync(directory)) retire();
        } catch { retire(); }
      }));
      watchers.push(watch(data, (_event, name) => {
        if (!ended && (!name || name === settingFile)) {
          try { schedule(); } catch { retire(); }
        }
      }));
      for (const watcher of watchers) watcher.on("error", retire);
      signal.addEventListener("abort", retire, { once: true });
      writeFileSync(join(directory, ready), JSON.stringify({ pid: process.pid, owner, since, protocol: workerProtocol }), { mode: 0o600 });
      if (existsSync(join(directory, discard))) retire();
      else schedule();
    } catch { retire(); }
  });
}
