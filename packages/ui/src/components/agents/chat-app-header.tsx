import { PanelLeft } from "lucide-react";
import type { ReactNode } from "react";
import { AnimatedSidebarTrigger } from "../motion/animated-sidebar";

// Header composition from the official ChatAppExample, with product data in its slots.
export function ChatAppHeader({
  title,
  subtitle,
  stats,
  actions,
  toggleLabel,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  stats?: ReactNode;
  actions?: ReactNode;
  toggleLabel: string;
}) {
  return (
    <header data-has-stats={stats ? "" : undefined} className="threadHead flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
      <div className="mr-auto flex min-w-0 items-center gap-2.5">
        <AnimatedSidebarTrigger
          aria-label={toggleLabel}
          className="text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <PanelLeft className="size-4" />
        </AnimatedSidebarTrigger>
        <div className="min-w-0">
          <p
            data-slot="chat-title"
            className="truncate text-sm font-medium text-foreground"
          >
            {title}
          </p>
          {subtitle && (
            <p className="truncate text-[11px] text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {stats}
      <div className="flex shrink-0 items-center gap-1">{actions}</div>
    </header>
  );
}
