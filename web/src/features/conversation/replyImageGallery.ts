import type { Element, ElementContent, Root, RootContent } from "hast";
import { projectImagePath } from "../../../../shared/image-path";

export function isReplyImageLink(href: string) {
  return Boolean(projectImagePath(href)) || /^https?:\/\/[^?#]+\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(href);
}

// Work on resolved Markdown so reference links and inline links follow the same rules.
function pictures(node: RootContent): Element[] | undefined {
  if (node.type === "text" && /^[\s·•|、]*$/.test(node.value)) return [];
  if (node.type !== "element") return;
  if (node.tagName === "br") return [];
  if (node.tagName === "img" && node.properties.src) return [node];
  if (node.tagName === "a") {
    const href = String(node.properties.href ?? "");
    if (!isReplyImageLink(href)) return;
    if (!node.children.every(child => child.type === "text")) return;
    const alt = node.children.map(child => child.value).join("");
    return [{ type: "element", tagName: "img", properties: { src: href, alt }, children: [] }];
  }
  if (!["p", "li", "ul", "ol", "em", "strong"].includes(node.tagName)) return;
  const result: Element[] = [];
  for (const child of node.children) {
    const items = pictures(child);
    if (!items) return;
    result.push(...items);
  }
  return result;
}

export function rehypeReplyImageGallery() {
  return (root: Root) => {
    const result: RootContent[] = [];
    let original: RootContent[] = [];
    let images: ElementContent[] = [];
    function flush() {
      if (images.length > 1) result.push({ type: "element", tagName: "figure", properties: {}, children: images });
      else result.push(...original);
      original = [];
      images = [];
    }
    for (const node of root.children) {
      const items = pictures(node);
      if (items && (items.length || node.type === "text")) {
        original.push(node);
        images.push(...items);
      } else {
        flush();
        result.push(node);
      }
    }
    flush();
    root.children = result;
  };
}
