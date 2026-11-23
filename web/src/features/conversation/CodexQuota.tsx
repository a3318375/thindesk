import { useEffect, useState } from "react";
import { MorphPopover, MorphPopoverContent, MorphPopoverTrigger, MotionButton, PercentIndicator } from "@thindesk/ui";
import type { CodexQuotaWindow } from "../../../../shared/codex-quota";
import { useComposerOptions } from "./AssistantProvider";

const weekMinutes = 7 * 24 * 60;

function describeWindow(window: CodexQuotaWindow) {
  const minutes = window.durationMinutes;
  let label = "额度";
  if (minutes === weekMinutes) label = "周额度";
  else if (minutes) label = minutes % 60 === 0 ? `${minutes / 60} 小时额度` : `${minutes} 分钟额度`;
  return `${label}剩余 ${window.remainingPercent}%`;
}

function resetTime(window: CodexQuotaWindow) {
  if (!window.resetsAt) return "";
  const time = new Date(window.resetsAt * 1000).toLocaleString(document.documentElement.lang, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return `${time} 重置`;
}

function QuotaIndicator() {
  const [windows, setWindows] = useState<CodexQuotaWindow[]>();
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await fetch("/api/codex/quota", { signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) setWindows(data.windows);
      } catch {
        if (!controller.signal.aborted) setWindows([]);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const main = windows?.find(item => item.durationMinutes === weekMinutes) ?? windows?.[0];
  const label = main ? `Codex ${describeWindow(main)}` : windows ? "Codex 额度暂不可用" : "正在读取 Codex 额度";
  return (
    <MorphPopover>
      <MorphPopoverTrigger>
        <MotionButton size="sm" variant="ghost" className="px-2 text-xs text-muted-foreground"
          aria-label={label} title={main ? [label, resetTime(main)].filter(Boolean).join(" · ") : label}>
          {main ? <PercentIndicator value={main.remainingPercent} size={28} /> : "—"}
        </MotionButton>
      </MorphPopoverTrigger>
      <MorphPopoverContent radius={12} className="w-max max-w-[calc(100vw-24px)] space-y-2 p-3 text-xs">
        <p className="font-medium">Codex 账户额度</p>
        {windows?.length ? windows.map((item, index) => (
          <div key={index}>
            <p>{describeWindow(item)}</p>
            {item.resetsAt && <p className="text-muted-foreground">{resetTime(item)}</p>}
          </div>
        )) : <p className="text-muted-foreground">{label}</p>}
      </MorphPopoverContent>
    </MorphPopover>
  );
}

export function CodexQuota() {
  const { options, selectionReady } = useComposerOptions();
  return selectionReady && options.agent === "codex" ? <QuotaIndicator /> : null;
}
