import { useState } from "react";
import { ChatImage } from "./ChatImage";
import { Download, X } from "lucide-react";
import type { Message } from "../../../../shared/workspace";
import { MessageAttachments } from "../../components/assistant-ui/elements/message-attachment";
import { Dialog } from "../../components/Overlay";
import { IconButton } from "../../components/ui";
import { FilePreview } from "../panels/Inspector";

type File = { id: string; name: string };
export function StoredAttachments({
  attachments,
}: {
  attachments: NonNullable<Message["attachments"]>;
}) {
  const [selected, select] = useState<File>();
  const files = attachments.filter(
    (file): file is File => typeof file !== "string",
  );
  const images = files.filter((file) =>
    /\.(png|jpe?g|gif|webp)$/i.test(file.name),
  );
  const documents = files.filter((file) => !images.includes(file));
  if (!attachments.length) return null;
  return (
    <div className="storedAttachments">
      {images.map((file) => (
        <a
          key={file.id}
          href={"/api/files/" + file.id}
          aria-label={"预览 " + file.name}
          onClick={(event) => {
            event.preventDefault();
            select(file);
          }}
        >
          <ChatImage src={"/api/files/" + file.id} alt={file.name} />
        </a>
      ))}
      {documents.length > 0 && (
        <MessageAttachments
          attachments={documents.map((file) => ({
            ...file,
            size: "文件",
            kind: "document",
          }))}
          onOpen={(id) => select(documents.find((file) => file.id === id))}
        />
      )}
      <div className="storedDownloads">
        {files.map((file) => (
          <a
            key={file.id}
            href={"/api/files/" + file.id}
            download={file.name}
            aria-label={"下载 " + file.name}
            title={"下载 " + file.name}
          >
            <Download size={12} />
            {file.name}
          </a>
        ))}
      </div>
      {attachments
        .filter((file) => typeof file === "string")
        .map((file, index) => (
          <span key={index}>{file}</span>
        ))}
      {selected && (
        <Dialog
          title={"预览 " + selected.name}
          close={() => select(undefined)}
          className="attachmentPreview storedAttachmentPreview"
        >
          <header>
            <strong>附件预览</strong>
            <IconButton
              icon={X}
              aria-label="关闭预览"
              onClick={() => select(undefined)}
            />
          </header>
          <FilePreview file={selected} />
        </Dialog>
      )}
    </div>
  );
}
