import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { basename, extname, relative, resolve, isAbsolute, sep } from "node:path";
import { pipeline } from "node:stream/promises";

const types: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif",
};

export function insideDirectory(root: string, path: string) {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(".." + sep) && !isAbsolute(part);
}

export function imageExtension(header: Buffer) {
  if (header.length < 12) return;
  if (header.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return ".png";
  if (header.readUIntBE(0, 3) === 0xffd8ff) return ".jpg";
  if (/^GIF8[79]a/.test(header.toString("ascii", 0, 6))) return ".gif";
  if (header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP") return ".webp";
}

export async function openImage(workspace: string, path: string, direct = false) {
  const type = types[extname(path).toLowerCase()];
  if (!type) return;
  const root = await realpath(workspace);
  const requested = resolve(workspace, path);
  const target = await realpath(requested);
  if (!insideDirectory(root, target) || (direct && target !== requested)) return;
  const file = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    const opened = await realpath("/proc/self/fd/" + file.fd);
    if (stat.isFile() && insideDirectory(root, opened) && (!direct || (opened === requested && stat.nlink === 1))) {
      const header = Buffer.alloc(12);
      await file.read(header, 0, header.length, 0);
      const extension = imageExtension(header);
      if (extension && types[extension] === type) return { file, type, size: stat.size };
    }
  } catch (error) { await file.close(); throw error; }
  await file.close();
}

export async function serveProjectImage(res: ServerResponse, workspace: string, path: string, head: boolean, name = basename(path), direct = false) {
  const image = await openImage(workspace, path, direct);
  if (!image) return false;
  const { file, type, size } = image;
  try {
    res.writeHead(200, {
      "Content-Type": type, "Content-Length": size,
      "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(name),
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache",
    });
    if (head) res.end();
    else await pipeline(file.createReadStream({ autoClose: false }), res);
    return true;
  } finally {
    await file.close();
  }
}
