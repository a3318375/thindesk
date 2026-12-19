import { AttachmentViewer } from "../../features/conversation/AttachmentViewer";
import { ImageViewerThumbnail } from "@yoyodesk/ui";
import {
  AttachmentPrimitive,
  ComposerPrimitive,
  type Attachment,
} from "@assistant-ui/react";
import { FileText, X } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { Dialog } from "../Overlay";
import { Button } from "../ui";

const AttachmentTile = memo(function AttachmentTile({
  attachment,
  url,
}: {
  attachment: Attachment;
  url?: string;
}) {
  const [preview, setPreview] = useState(false);
  const file = attachment.file;
  const image = !!file?.type.startsWith("image/");
  return (
    <AttachmentPrimitive.Root className="aui-attachment-root">
      {image && url ? (
        <ImageViewerThumbnail
          imageId={attachment.id}
          className="aui-attachment-tile"
          aria-label={attachment.name}
          title={attachment.name}
        />
      ) : (
        <button
          type="button"
          className="aui-attachment-tile"
          disabled={image}
          aria-label={attachment.name}
          title={attachment.name}
          onClick={() => setPreview(true)}
        >
          <FileText size={25} />
        </button>
      )}
      <AttachmentPrimitive.Remove asChild>
        <button
          type="button"
          className="aui-attachment-remove"
          aria-label={"移除 " + attachment.name}
          title="移除附件"
        >
          <X size={12} />
        </button>
      </AttachmentPrimitive.Remove>
      {preview && (
        <Dialog
          title={"预览 " + attachment.name}
          close={() => setPreview(false)}
          className="attachmentPreview"
        >
          <header>
            <strong>{attachment.name}</strong>
            <Button
              variant="ghost"
              aria-label="关闭预览"
              onClick={() => setPreview(false)}
            >
              <X size={16} />
            </Button>
          </header>
          <p>
            <FileText size={32} />
            {file ? (file.size / 1024).toFixed(1) + " KiB" : "文件附件"} ·{" "}
            <a href={url} download={attachment.name}>
              下载文件
            </a>
          </p>
        </Dialog>
      )}
    </AttachmentPrimitive.Root>
  );
});
export function ComposerAttachments({
  files,
}: {
  files: readonly Pick<Attachment, "file" | "id" | "name">[];
}) {
  const cache = useRef(new Map<File, string>());
  const [urls, setUrls] = useState<ReadonlyMap<File, string>>(new Map());
  useEffect(() => {
    const current = cache.current;
    const wanted = new Set(
      files.flatMap((attachment) => (attachment.file ? [attachment.file] : [])),
    );
    let changed = false;
    for (const [file, url] of current) {
      if (wanted.has(file)) continue;
      URL.revokeObjectURL(url);
      current.delete(file);
      changed = true;
    }
    for (const file of wanted) {
      if (current.has(file)) continue;
      current.set(file, URL.createObjectURL(file));
      changed = true;
    }
    if (changed) setUrls(new Map(current));
  }, [files]);
  useEffect(() => {
    const current = cache.current;
    return () => {
      for (const url of current.values()) URL.revokeObjectURL(url);
      current.clear();
    };
  }, []);
  const images = files.flatMap((attachment) => {
    const src = attachment.file && urls.get(attachment.file);
    return src && attachment.file?.type.startsWith("image/")
      ? [{ id: attachment.id, src, alt: attachment.name }]
      : [];
  });
  return (
    <AttachmentViewer images={images}>
      <ComposerPrimitive.Attachments>
        {({ attachment }) => (
          <AttachmentTile
            attachment={attachment}
            url={attachment.file && urls.get(attachment.file)}
          />
        )}
      </ComposerPrimitive.Attachments>
    </AttachmentViewer>
  );
}
