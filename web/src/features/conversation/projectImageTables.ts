import type { Paragraph, PhrasingContent, Root, Table } from "mdast";

export function projectImagePath(url: string) {
  if (!url || /^(?:[a-z][\w+.-]*:|\/\/|\/(?:assets|api)\/|#)/i.test(url)) return;
  try {
    const path = decodeURIComponent(url.split(/[?#]/, 1)[0]);
    if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return path;
  } catch { /* Incomplete Markdown link during streaming. */ }
}

function imageSubject(parts: PhrasingContent[]) {
  const content = parts.filter(part => part.type !== "text" || part.value.trim());
  if (content.length !== 1) return false;
  const item = content[0];
  return item.type === "image" || (item.type === "link" &&
    (!!projectImagePath(item.url) || item.children.some(child => child.type === "image")));
}

function pictureRows(table: Table): Paragraph[] | undefined {
  const [header, ...rows] = table.children;
  if (!rows.length || !rows.every(row => row.children.length === header.children.length &&
    row.children[0] && imageSubject(row.children[0].children))) return;
  return rows.flatMap(row => row.children.flatMap((cell, i): Paragraph[] => {
    if (!cell.children.length) return [];
    const heading = header.children[i].children;
    const children: PhrasingContent[] = i && heading.length
      ? [{ type: "strong", children: heading }, { type: "text", value: "　" }, ...cell.children]
      : cell.children;
    return [{ type: "paragraph", children }];
  }));
}

// Reflow a comparison whose subjects are pictures. Leave ordinary data tables intact.
export function remarkProjectImageTables() {
  return (tree: Root) => {
    tree.children = tree.children.flatMap((node): Root["children"] =>
      node.type === "table" ? pictureRows(node) ?? [node] : [node]);
  };
}
