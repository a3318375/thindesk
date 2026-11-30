import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ImageGeneration } from "@thindesk/ui";
import type { Components } from "react-markdown";
import type { ElementContent } from "hast";
import { AttachmentViewer, type Photo } from "./AttachmentViewer";
import { projectImagePath } from "../../../../shared/image-path";
import { isReplyImageLink } from "./replyImageGallery";
import { FileLink } from "../panels/DocumentPreview";

export const ProjectImageSession = createContext("");
export const ReplyImageMessage = createContext("");
const InsideLink = createContext(false);

function projectImage(url: string, session: string, message: string) {
  const path = projectImagePath(url);
  if (!session || !path) return;
  const params = new URLSearchParams({ session, path });
  if (message) params.set("message", message);
  const src = "/api/project-image?" + params;
  return { id: src, src, alt: path.split("/").pop()! };
}

function replyPhoto(url: string, alt: string, session: string, message: string): Photo {
  const source = projectImage(url, session, message);
  const src = source?.src ?? url;
  const filename = source?.alt ?? url.split(/[?#]/)[0].split("/").pop();
  return { id: src, src, alt: alt || filename || "图片", filename };
}

function containsImage(child: ElementContent): boolean {
  return child.type === "element" && (child.tagName === "img" || child.children.some(containsImage));
}

type ImageProps = { src: string; alt: string; size?: "compact" | "fluid" };

function LoadedImage({ src, alt, size }: ImageProps) {
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>();
  const [failed, setFailed] = useState(false);
  return (
    <ImageGeneration
      size={size}
      className={failed ? "[&_[role=img]]:hidden" : undefined}
      status={failed ? "error" : dimensions ? "complete" : "generating"}
      prompt={alt || undefined}
      aspectRatio={
        dimensions ? dimensions.width / dimensions.height : undefined
      }
      resolution={
        dimensions ? `${dimensions.width} × ${dimensions.height}` : ""
      }
      labels={{
        generating: "正在加载图片",
        complete: "图片已就绪",
        error: "图片加载失败",
        quotedPrompt: "{prompt}",
      }}
    >
      <img
        src={src}
        alt={alt}
        onLoad={(event) =>
          setDimensions({
            width: event.currentTarget.naturalWidth,
            height: event.currentTarget.naturalHeight,
          })
        }
        onError={() => setFailed(true)}
      />
    </ImageGeneration>
  );

}

export function ChatImage(props: ImageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setVisible(true);
        }
      },
      { rootMargin: "200px" },
    );
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={holder} className="min-h-px w-full">
      {visible && <LoadedImage key={props.src} {...props} />}
    </div>
  );
}

// An image card contains block elements. Keep Markdown paragraphs valid when an
// image is wrapped inside a Markdown link or inline formatting.
export const imageComponents = {
  figure: function ReplyGallery({ node, children }) {
    const session = useContext(ProjectImageSession);
    const message = useContext(ReplyImageMessage);
    const images = node?.children.flatMap((child, index) => {
      if (child.type !== "element" || child.tagName !== "img" || !child.properties.src) return [];
      const url = String(child.properties.src);
      const photo = replyPhoto(url, String(child.properties.alt || ""), session, message);
      return [{ ...photo, id: index + ":" + photo.id }];
    });
    return images?.length ? <AttachmentViewer images={images} replyGallery /> : <figure>{children}</figure>;
  },
  a: function ChatLink({ href, children, node, ...props }) {
    const session = useContext(ProjectImageSession);
    const message = useContext(ReplyImageMessage);
    const linkedImage = node?.children.length === 1 && node.children[0];
    if (linkedImage && linkedImage.type === "element" && linkedImage.tagName === "img" && linkedImage.properties.src) {
      const photo = replyPhoto(String(linkedImage.properties.src), String(linkedImage.properties.alt || ""), session, message);
      const original = projectImage(href ?? "", session, message);
      return (
        <div className="projectImage">
          <AttachmentViewer images={[photo]} replyGallery />
          {original
            ? <a {...props} href={original.src} target="_blank" rel="noopener noreferrer">打开链接原图</a>
            : <FileLink {...props} href={href}>访问图片链接</FileLink>}
        </div>
      );
    }
    const original = projectImage(href ?? "", session, message);
    if (href && isReplyImageLink(href) && !node?.children.some(containsImage)) {
      const photo = replyPhoto(href, String(node?.children.filter(child => child.type === "text").map(child => child.value).join("") || ""), session, message);
      return (
        <div className="projectImage">
          <AttachmentViewer images={[photo]} replyGallery />
          <a {...props} href={photo.src} target="_blank" rel="noopener noreferrer">{children}</a>
        </div>
      );
    }
    return <InsideLink.Provider value={true}>{original
      ? <a {...props} href={original.src} target="_blank" rel="noopener noreferrer">{children}</a>
      : <FileLink {...props} href={href}>{children}</FileLink>}</InsideLink.Provider>;
  },
  img: function MarkdownImage({ src, alt }) {
    const session = useContext(ProjectImageSession);
    const message = useContext(ReplyImageMessage);
    const insideLink = useContext(InsideLink);
    if (typeof src !== "string" || !src) return null;
    const photo = replyPhoto(src, alt ?? "", session, message);
    if (insideLink) return <img className="linkedReplyImage" loading="lazy" src={photo.src} alt={photo.alt} />;
    return <AttachmentViewer images={[photo]} replyGallery />;
  },
  p: ({ node, children }) => {
    const containsPreview = (child: ElementContent): boolean =>
      child.type === "element" &&
      (child.tagName === "img" || (child.tagName === "a" && isReplyImageLink(String(child.properties.href ?? ""))) || child.children.some(containsPreview));
    return node?.children.some(containsPreview) ? (
      <div>{children}</div>
    ) : (
      <p>{children}</p>
    );
  },
} satisfies Pick<Components, "a" | "img" | "p" | "figure">;
