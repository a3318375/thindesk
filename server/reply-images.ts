import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, link, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import type { Nodes } from "mdast";
import { projectImagePath } from "../shared/image-path.ts";
import { imageExtension, insideDirectory, openImage } from "./project-image.ts";

function replyImageRoots() {
  const state = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return [join(state, "yoyodesk", "visual"), join(state, "thindesk", "visual"), tmpdir()];
}

export function replyImageRoot(workspace: string, path: string) {
  if (!isAbsolute(path) || insideDirectory(workspace, path)) return;
  return replyImageRoots().find(root => insideDirectory(root, path));
}

export async function replyImageLinks(workspace: string, text: string) {
  const paths = new Map<string, string>();
  if (!replyImageRoots().some(root => text.includes(root)) && !text.includes("%")) return paths;
  const { fromMarkdown } = await import("mdast-util-from-markdown");
  const definitions = new Map<string, string>();
  const references = new Set<string>();
  function add(url: string) {
    const path = projectImagePath(url);
    if (!path) return;
    const root = replyImageRoot(workspace, path);
    if (root) paths.set(path, root);
  }
  function visit(node: Nodes) {
    if (node.type === "link" || node.type === "image") add(node.url);
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if (node.type === "linkReference" || node.type === "imageReference") references.add(node.identifier);
    if ("children" in node) node.children.forEach(visit);
  }
  visit(fromMarkdown(text));
  for (const id of references) add(definitions.get(id) ?? "");
  return paths;
}

// Each run keeps its published images alongside its snapshot. Concurrent readers and the
// finishing worker can claim the same copy; a partially written file is never served.
export async function archiveReplyImage(run: string, source: string, root: string) {
  const directory = join(run, "reply-images");
  const name = createHash("sha256").update(source).digest("hex") + extname(source).toLowerCase();
  const archived = join(directory, name);
  try { await access(archived); return archived; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const image = await openImage(root, source, true);
  if (!image) return;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const partial = join(directory, randomUUID() + ".tmp");
    try {
      await copyFile("/proc/self/fd/" + image.file.fd, partial, constants.COPYFILE_EXCL);
      try { await link(partial, archived); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    } finally { await rm(partial, { force: true }); }
    return archived;
  } finally { await image.file.close(); }
}

// Each accepted segment can refer to a different version of the same temporary path.
export function progressImageDirectory(run: string, inputId: string) {
  return join(run, "progress-images", createHash("sha256").update(inputId).digest("hex"));
}

export async function archiveReplyImages(run: string, workspace: string, text: string) {
  for (const [path, root] of await replyImageLinks(workspace, text)) {
    try { await archiveReplyImage(run, path, root); }
    catch { /* Other linked images and the reply still finish if this file is missing. */ }
  }
}

export async function archiveGeneratedImage(run: string, thread: string, item: { savedPath?: string; result?: string }) {
  const root = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "generated_images");
  if (item.savedPath && /^[\w-]+$/.test(thread) && dirname(item.savedPath) === join(root, thread)) {
    try {
      const archived = await archiveReplyImage(run, item.savedPath, root);
      if (archived) return basename(archived);
    } catch { /* Codex may also supply the image inline. */ }
  }
  if (typeof item.result !== "string" || !item.result || item.result.length > 64 * 1024 * 1024) return;
  const bytes = Buffer.from(item.result, "base64");
  const extension = imageExtension(bytes);
  if (!extension) return;
  const name = createHash("sha256").update(bytes).digest("hex") + extension;
  const directory = join(run, "reply-images");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const partial = join(directory, randomUUID() + ".tmp");
  try {
    await writeFile(partial, bytes, { mode: 0o600, flag: "wx" });
    await rename(partial, join(directory, name));
  } finally { await rm(partial, { force: true }); }
  return name;
}
