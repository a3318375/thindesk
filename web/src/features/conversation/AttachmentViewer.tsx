import { useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import {
  ImageViewer,
  ImageViewerGallery,
  ImageViewerThumbnail,
  ImageViewerContent,
  ImageViewerCounter,
  ImageViewerClose,
  useImageViewer,
} from "@thindesk/ui";

type Photo = { id: string; src: string; alt: string };
const labels = {
  open: "预览 {alt}",
  close: "关闭预览",
  previous: "上一张",
  next: "下一张",
  loadError: "图片加载失败",
  zoomIn: "放大",
  zoomOut: "缩小",
  panHelp: "放大后可拖动图片，或在缩放按钮上使用方向键平移。",
};

function ViewerHeader() {
  const { image } = useImageViewer();
  return (
    <>
      <ImageViewerCounter />
      <div className="flex items-center gap-2">
        {image && (
          <a
            href={image.src}
            download={image.alt}
            aria-label={"下载 " + image.alt}
            title="下载原图"
            className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white"
          >
            <Download aria-hidden="true" size={18} />
          </a>
        )}
        <ImageViewerClose />
      </div>
    </>
  );
}

export function ProjectImageViewer({ src, alt, dimensions, children }: {
  src: string; alt: string; dimensions?: { width: number; height: number }; children: ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <ImageViewer images={dimensions ? [{ id: src, src, alt, ...dimensions }] : []}
      label={alt} labels={labels} value={selected} onValueChange={setSelected}>
      <div className="relative">
        {children}
        {dimensions && (
          <button type="button" className="projectImageZoom" aria-label={"预览 " + alt}
            aria-haspopup="dialog" onClick={() => setSelected(src)} />
        )}
      </div>
      <ImageViewerContent header={<ViewerHeader />} />
    </ImageViewer>
  );
}

export function AttachmentViewer({
  images,
  children,
}: {
  images: Photo[];
  children?: ReactNode;
}) {
  const [sizes, setSizes] = useState<
    Record<string, { width: number; height: number }>
  >({});
  // Older uploads store only the file ID and name. Reserve a thumbnail until its lazy image decodes.
  const items = images.map((image) => ({
    ...image,
    ...(sizes[image.src] ?? { width: 4, height: 3 }),
  }));
  const columns =
    images.length === 1
      ? "grid-cols-1 sm:grid-cols-1"
      : images.length === 2
        ? "grid-cols-2 sm:grid-cols-2"
        : "grid-cols-2 sm:grid-cols-3";
  return (
    <ImageViewer images={items} label="图片附件" labels={labels}>
      <div
        className="contents"
        onLoadCapture={(event) => {
          const img = event.target;
          if (
            !(img instanceof HTMLImageElement) ||
            !img.naturalWidth ||
            !img.naturalHeight
          )
            return;
          const src = img.getAttribute("src");
          if (!src) return;
          const width = img.naturalWidth,
            height = img.naturalHeight;
          setSizes((previous) =>
            previous[src]?.width === width && previous[src]?.height === height
              ? previous
              : { ...previous, [src]: { width, height } },
          );
        }}
      >
        <ImageViewerGallery
          className={
            children
              ? "aui-composer-attachments"
              : columns + " items-start gap-2"
          }
        >
          {children ??
            images.map((image) => (
              <ImageViewerThumbnail
                key={image.id}
                imageId={image.id}
                imageClassName="max-h-60 object-contain"
              />
            ))}
        </ImageViewerGallery>
        <ImageViewerContent header={<ViewerHeader />} />
      </div>
    </ImageViewer>
  );
}
