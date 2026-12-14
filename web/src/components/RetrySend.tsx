import { CircleAlert } from "lucide-react";
import { useText } from "../app/locale/text";

export function RetrySend({ error, retry }: { error: string; retry: () => void }) {
  const tr = useText();
  const label = tr("发送失败，点击重试");
  return <button type="button" className="inline-flex items-center gap-1 rounded text-xs text-destructive"
    aria-label={label} title={error} onClick={retry}>
    <CircleAlert size={15} aria-hidden="true" />{label}
  </button>;
}
