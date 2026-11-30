import { useState, type ReactNode } from "react";
import { Download, ExternalLink } from "lucide-react";
import {
  ImageViewer,
  ImageViewerGallery,
  ImageViewerThumbnail,
  ImageViewerContent,
  ImageViewerCounter,
  ImageViewerClose,
  useImageViewer,
} from "@thindesk/ui";

export type Photo = { id: string; src: string; alt: string; filename?: string };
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

function ViewerHeader({ photos, openOriginal }: { photos?: Photo[]; openOriginal?: boolean }) {
  const { image } = useImageViewer();
  return (
    <>
      <ImageViewerCounter />
      <div className="flex items-center gap-2">
        {image && openOriginal && (
          <a href={image.src} target="_blank" rel="noopener noreferrer" aria-label="打开原图" title="打开原图"
            className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20">
            <ExternalLink aria-hidden="true" size={18} />
          </a>
        )}
        {image && (
          <a
            href={image.src}
            download={photos?.find(photo => photo.id === image.id)?.filename || image.alt}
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

function ReplyThumbnail({ image }: { image: Photo }) {
  const [failed, setFailed] = useState(false);
  return (
    <ImageViewerThumbnail
      imageId={image.id}
      className="replyThumbnail"
      imageClassName={failed ? "hidden" : undefined}
      onErrorCapture={() => setFailed(true)}
      disabled={failed}
    >
      {failed && <span role="status">图片加载失败</span>}
    </ImageViewerThumbnail>
  );
}

export function AttachmentViewer({
  images,
  children,
  replyGallery = false,
}: {
  images: Photo[];
  replyGallery?: boolean;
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
  const single = images.length === 1;
  return (
    <ImageViewer images={items} label={replyGallery ? "回复图片" : "图片附件"} labels={labels}>
      <div
        className={replyGallery ? "replyGallery" : "contents"}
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
        {replyGallery && (
          <div className="replyGalleryHeading">
            <span className="replyGalleryTitle">{single ? images[0].alt : "图片预览"}</span>
            <span className="replyGalleryCount">{images.length} 张图片</span>
          </div>
        )}
        <ImageViewerGallery
          data-count={images.length}
          className={
            replyGallery ? "replyImageStrip" : children
              ? "aui-composer-attachments"
              : columns + " items-start gap-2"
          }
        >
          {children ??
            images.map((image) => replyGallery ? (
              <ReplyThumbnail key={image.id} image={image} />
            ) : (
              <ImageViewerThumbnail
                key={image.id}
                imageId={image.id}
                imageClassName="max-h-60 object-contain"
              />
            ))}
        </ImageViewerGallery>
        {replyGallery && (
          <div className="replyGalleryHint">{single ? "点击图片可放大查看" : "点击放大，滑动或使用方向键切换图片"}</div>
        )}
        <ImageViewerContent header={<ViewerHeader photos={images} openOriginal={replyGallery} />} />
      </div>
    </ImageViewer>
  );
}
