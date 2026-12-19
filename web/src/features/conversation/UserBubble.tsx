import { Message as ChatMessage, MessageAvatar, MessageBubble, MessageBubbleContent, MessageContent, MessageHeader } from "@yoyodesk/ui";
import { User } from "lucide-react";
import { RetrySend } from "../../components/RetrySend";
import type { OutgoingMessage } from "../../api/messageOutbox";
import { useText } from "../../app/locale/text";

export function Clock({ at }: { at?: number }) {
  if (at === undefined) return null;
  const date = new Date(at);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })}
    </time>
  );
}
export function UserBubble({ text }: { text: string }) {
  return <MessageBubble variant="solid">
    <MessageBubbleContent className="bubble whitespace-pre-wrap">{text}</MessageBubbleContent>
  </MessageBubble>;
}

export function OutgoingMessageRow({ item, personal, retry, discard }: {
  item: OutgoingMessage; personal: boolean; retry: (item: OutgoingMessage) => void; discard: (id: string) => void;
}) {
  const tr = useText();
  return (
    <ChatMessage from="user" aria-label="用户消息" className="transcriptMessage userMessage" data-message-id={item.id}>
      {personal && <MessageAvatar><User /></MessageAvatar>}
      <MessageContent>
        {personal && <MessageHeader><span>{tr("用户")}</span><Clock at={item.createdAt} /></MessageHeader>}
        {item.files.length > 0 && <div className="storedAttachments">
          {item.files.map((file, index) => <span key={index}>{file.name}</span>)}
        </div>}
        {item.text && <UserBubble text={item.text} />}
        {item.error ? (
          <div className="flex items-center gap-3">
            <RetrySend error={item.error} retry={() => retry(item)} />
            <button type="button" className="text-xs text-muted-foreground" onClick={() => discard(item.id)}>{tr("丢弃这条消息")}</button>
          </div>
        ) : <small role="status" className="text-xs text-muted-foreground">{tr("发送中…")}</small>}
      </MessageContent>
    </ChatMessage>
  );
}
