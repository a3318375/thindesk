import { MotionButton } from "@thindesk/ui";
import type { Session } from "../../../../shared/workspace";
import { Icon } from "../../components/Icon";
import { compact, tokensOf, turnsOf } from "../usage";
import { CodexQuota } from "./CodexQuota";

function ContextUsageButton({
  usage,
  onClick,
}: {
  usage: Session["tokenUsage"];
  onClick: () => void;
}) {
  const capacity = usage?.modelContextWindow;
  const tokens = usage?.last?.totalTokens;
  const percent = capacity && tokens !== undefined
    ? Math.round((tokens / capacity) * 100)
    : undefined;
  const label = percent === undefined ? "上下文占用暂无数据" : `上下文已用 ${percent}%`;
  return (
    <MotionButton
      size="sm"
      variant="ghost"
      className="gap-1.5 px-2 text-xs tabular-nums text-muted-foreground"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <i aria-hidden="true" className="contextGauge" />
      {percent === undefined ? "—" : `${percent}%`}
    </MotionButton>
  );
}

export function ThreadUsage({
  session,
  openInsights,
}: {
  session: Session;
  openInsights: () => void;
}) {
  const turns = turnsOf(session);
  const steps =
    session.stepCount ??
    session.messages.filter((m) => m.role === "assistant").length;
  const usage = session.sampleUsage;
  const actual = session.tokenUsage;
  const tokens = actual?.total.totalTokens ?? tokensOf(session);
  const rate =
    !actual && usage && usage.seconds[1] > 0
      ? Math.round(usage.tokens[7] / usage.seconds[1])
      : undefined;
  const cached = actual?.total.cachedInputTokens ?? usage?.cached ?? 0;
  const input = actual?.total.inputTokens ?? tokens;
  const hit = input ? Math.round((100 * cached) / input) : 0;
  return (
    <div role="group" className="threadUsage" aria-label="会话统计">
      <details name="thread-stat">
        <summary>
          <Icon name="gauge" size={16} />
          {turns} 轮 {steps} 步{rate !== undefined && <> · {rate} tok/s</>}
        </summary>
        <p>
          {turns} 轮对话，{steps} 个助手步骤。
          {rate !== undefined && <>示例输出速率按回复 Token 和回复耗时计算。</>}
        </p>
      </details>
      {(actual || usage) && (
        <MotionButton
          size="sm"
          variant="ghost"
          className="gap-1.5 px-2 text-xs tabular-nums text-muted-foreground"
          aria-label="查看上下文与用量"
          onClick={openInsights}
        >
          <Icon name="database" size={16} />
          {compact(tokens)} tok · 缓存命中 {hit}%
        </MotionButton>
      )}
      <ContextUsageButton usage={actual} onClick={openInsights} />
      <CodexQuota />
    </div>
  );
}
