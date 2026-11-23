import { useEffect, useRef, useState } from "react";
import { ImageGeneration } from "@thindesk/ui";
import type { Components } from "react-markdown";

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
  img: ({ src, alt }) =>
    typeof src === "string" && src ? (
      <ChatImage src={src} alt={alt ?? ""} />
    ) : null,
  p: ({ node, children }) => {
    type Child = NonNullable<typeof node>["children"][number];
    const containsImage = (child: Child): boolean =>
      child.type === "element" &&
      (child.tagName === "img" || child.children.some(containsImage));
    return node?.children.some(containsImage) ? (
      <div>{children}</div>
    ) : (
      <p>{children}</p>
    );
  },
} satisfies Pick<Components, "img" | "p">;
