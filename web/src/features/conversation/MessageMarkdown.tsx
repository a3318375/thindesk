import { imageComponents } from "./ChatImage";
import { rehypeReplyImageGallery } from "./replyImageGallery";
import { remarkProjectImageTables } from "./projectImageTables";
import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { MarkdownText } from "../../components/assistant-ui/elements/markdown-text";
const remarkPlugins = [remarkGfm, remarkMath, remarkProjectImageTables];
const rehypePlugins = [rehypeReplyImageGallery, rehypeKatex];
export const AssistantMarkdown = memo(MarkdownText);
export const MessageMarkdown = memo(function MessageMarkdown({
  children,
}: {
  children: string;
}) {
  return (
    <div className="markdown aui-md">
      <ReactMarkdown
        components={imageComponents}
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
