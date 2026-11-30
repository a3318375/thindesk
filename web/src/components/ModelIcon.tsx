import { SquareTerminal, Pi } from "lucide-react";
import type { AgentId } from "../../../shared/models";

export function ModelIcon({ agent, provider }: { agent: AgentId; provider?: string }) {
  return (
    <span className="modelIcon" data-agent={agent} aria-hidden="true">
      {provider ? provider.slice(0, 2).toUpperCase() : agent === "codex" ? <SquareTerminal size={16} /> : <Pi size={16} />}
    </span>
  );
}
