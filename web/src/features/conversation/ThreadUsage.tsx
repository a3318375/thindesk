import { MorphPopover, MorphPopoverContent, MorphPopoverTrigger, MotionButton } from "@yoyodesk/ui";
import { isRunReply, type Session } from "../../../../shared/workspace";
import { Icon } from "../../components/Icon";
import { compact, tokensOf, turnOutputRate, turnsOf } from "../usage";
import { AccountQuota } from "./AccountQuota";

const rateNumber = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 3 });
const detailNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });

function OutputRate({ session }: { session: Session }) {
  const rate = turnOutputRate(session);
  const value = rate ? rateNumber.format(rate.perSecond) : "—";
  const label = rate?.sample ? "示例输出速度" : "本轮平均输出速度";
  return (
    <MorphPopover>
      <MorphPopoverTrigger>
        <MotionButton size="sm" variant="ghost" className="px-2 text-xs tabular-nums text-muted-foreground"
          aria-label={label + " " + value + " tok/s"} title={label}>
          {rate?.sample ? "示例 " : ""}{value} tok/s
        </MotionButton>
      </MorphPopoverTrigger>
      <MorphPopoverContent radius={12} className="w-64 max-w-[calc(100vw-24px)] space-y-1 p-3 text-xs">
        <p className="font-medium">{label}</p>
        {rate ? (
          <p className="tabular-nums">{detailNumber.format(rate.tokens)} 个输出 token ÷ {detailNumber.format(rate.seconds)} 秒</p>
        ) : <p>{session.running ? "等待本轮用量回执。" : "这轮缺少输出用量或有效耗时。"}</p>}
        <p className="text-muted-foreground">
          {rate?.sample ? "示例按回复 token 和回复耗时计算。" : "从本轮开始处理算起，包含工具执行和等待时间，只计输出 token。"}
          {session.running && "运行中随回执更新。"}
        </p>
      </MorphPopoverContent>
    </MorphPopover>
  );
}

export function ContextUsageButton({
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
    session.messages.filter(isRunReply).length;
  const usage = session.sampleUsage;
  const actual = session.tokenUsage;
  const tokens = actual?.total.totalTokens ?? tokensOf(session);
  const cached = actual?.total.cachedInputTokens ?? usage?.cached ?? 0;
  const input = actual?.total.inputTokens ?? tokens;
  const hit = input ? Math.round((100 * cached) / input) : 0;
  return (
    <div role="group" className="threadUsage" aria-label="会话统计">
      <details name="thread-stat">
        <summary>
          <Icon name="gauge" size={16} />
          {turns} 轮 {steps} 步
        </summary>
        <p>
          {turns} 轮对话，{steps} 个助手步骤。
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
      <AccountQuota />
      <OutputRate session={session} />
    </div>
  );
}
