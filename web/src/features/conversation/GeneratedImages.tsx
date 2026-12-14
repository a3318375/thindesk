import { useContext } from "react";
import { ImageGeneration } from "@thindesk/ui";
import type { Message } from "../../../../shared/workspace";
import { AttachmentViewer } from "./AttachmentViewer";
import { ProjectImageSession } from "./ChatImage";

export function GeneratedImages({ message, running }: { message: Message; running: boolean }) {
  const session = useContext(ProjectImageSession);
  const entries = message.activity?.filter(entry => entry.kind === "image") ?? [];
  const photos = entries.flatMap((entry, index) => {
    if (!entry.imageFile) return [];
    const alt = entries.length === 1 ? "生成的图片" : "生成的图片 " + (index + 1);
    const src = "/api/generated-image?" + new URLSearchParams({ session, message: message.id, item: entry.id });
    return [{ id: entry.id, src, alt, filename: alt + entry.imageFile.slice(entry.imageFile.lastIndexOf(".")) }];
  });
  return <>
    {entries.filter(entry => !entry.imageFile).map(entry => {
      const active = running && entry.status === "running";
      return <ImageGeneration
        key={entry.id}
        size="fluid"
        className={active ? "max-w-sm" : "[&_[role=img]]:hidden"}
        status={active ? "generating" : entry.status === "complete" ? "complete" : "error"}
        statusText={entry.status === "running" && !running ? "图片生成未完成" : entry.label}
        aspectRatio="4 / 3"
        resolution=""
      />;
    })}
    {photos.length > 0 && <AttachmentViewer images={photos} replyGallery />}
  </>;
}
