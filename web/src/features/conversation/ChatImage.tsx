import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ImageGeneration } from "@thindesk/ui";
import type { Components } from "react-markdown";
import type { ElementContent } from "hast";
import { ProjectImageViewer } from "./AttachmentViewer";
import { projectImagePath } from "../../../../shared/image-path";
import { FileLink } from "../panels/DocumentPreview";

export const ProjectImageSession = createContext("");
export const ReplyImageMessage = createContext("");
const InsideLink = createContext(false);

function useProjectImage(url: string) {
  const session = useContext(ProjectImageSession);
  const message = useContext(ReplyImageMessage);
  const path = projectImagePath(url);
  if (!session || !path) return;
  const params = new URLSearchParams({ session, path });
  if (message) params.set("message", message);
  const src = "/api/project-image?" + params;
  return { id: src, src, alt: path.split("/").pop()! };
}

function containsImage(child: ElementContent): boolean {
  return child.type === "element" && (child.tagName === "img" || child.children.some(containsImage));
}

type ImageProps = { src: string; alt: string; size?: "compact" | "fluid"; zoomable?: boolean };

function LoadedImage({ src, alt, size, zoomable }: ImageProps) {
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>();
  const [failed, setFailed] = useState(false);
  const card = (
    <ImageGeneration
      size={size}
      className={failed ? "[&_[role=img]]:hidden" : undefined}
      status={failed ? "error" : dimensions ? "complete" : "generating"}
      prompt={zoomable ? undefined : alt || undefined}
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
  return zoomable ? (
    <ProjectImageViewer src={src} alt={alt} dimensions={dimensions}>{card}</ProjectImageViewer>
  ) : card;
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
  a: function ChatLink({ href, children, node, ...props }) {
    const image = useProjectImage(href ?? "");
    if (image) {
      if (node?.children.some(containsImage)) return (
        <InsideLink.Provider value={true}>
          <a {...props} href={image.src} target="_blank" rel="noopener noreferrer">{children}</a>
        </InsideLink.Provider>
      );
      return (
        <div className="projectImage">
          <ChatImage src={image.src} alt={image.alt} size="fluid" zoomable />
          <a {...props} href={image.src} target="_blank" rel="noopener noreferrer">{children}</a>
        </div>
      );
    }
    return <InsideLink.Provider value={true}><FileLink {...props} href={href}>{children}</FileLink></InsideLink.Provider>;
  },
  img: function MarkdownImage({ src, alt }) {
    const image = useProjectImage(typeof src === "string" ? src : "");
    const insideLink = useContext(InsideLink);
    if (typeof src !== "string" || !src) return null;
    const card = <ChatImage src={image?.src ?? src} alt={alt ?? ""} />;
    return image && !insideLink
      ? <a href={image.src} target="_blank" rel="noopener noreferrer">{card}</a>
      : card;
  },
  p: ({ node, children }) => {
    const containsPreview = (child: ElementContent): boolean =>
      child.type === "element" &&
      (child.tagName === "img" || (child.tagName === "a" && !!projectImagePath(String(child.properties.href ?? ""))) || child.children.some(containsPreview));
    return node?.children.some(containsPreview) ? (
      <div>{children}</div>
    ) : (
      <p>{children}</p>
    );
  },
} satisfies Pick<Components, "a" | "img" | "p">;
