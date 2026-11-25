import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ImageGeneration } from "@thindesk/ui";
import type { Components } from "react-markdown";
import type { ElementContent } from "hast";
import { AttachmentViewer } from "./AttachmentViewer";
import { FileLink } from "../panels/DocumentPreview";

export const ProjectImageSession = createContext("");
const InsideLink = createContext(false);

function imagePath(url: string) {
  if (!url || /^(?:[a-z][\w+.-]*:|\/\/|\/(?:assets|api)\/|#)/i.test(url)) return;
  try {
    const path = decodeURIComponent(url.split(/[?#]/, 1)[0]);
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return path;
  } catch { /* Incomplete Markdown link during streaming. */ }
}

function useProjectImage(url: string) {
  const session = useContext(ProjectImageSession);
  const path = imagePath(url);
  if (!session || !path) return;
  const src = "/api/project-image?" + new URLSearchParams({ session, path });
  return { id: src, src, alt: path.split("/").pop()! };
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
          <AttachmentViewer images={[image]} />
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
      (child.tagName === "img" || (child.tagName === "a" && !!imagePath(String(child.properties.href ?? ""))) || child.children.some(containsPreview));
    return node?.children.some(containsPreview) ? (
      <div>{children}</div>
    ) : (
      <p>{children}</p>
    );
  },
} satisfies Pick<Components, "a" | "img" | "p">;
