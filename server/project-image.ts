import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { basename, extname, relative, resolve, isAbsolute, sep } from "node:path";
import { pipeline } from "node:stream/promises";

const types: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif",
};

function inside(root: string, path: string) {
  const part = relative(root, path);
  return part !== ".." && !part.startsWith(".." + sep) && !isAbsolute(part);
}

export async function serveProjectImage(res: ServerResponse, workspace: string, path: string, head: boolean) {
  const type = types[extname(path).toLowerCase()];
  if (!type) return false;
  const root = await realpath(workspace);
  const target = await realpath(resolve(workspace, path));
  if (!inside(root, target)) return false;
  const file = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !inside(root, await realpath("/proc/self/fd/" + file.fd))) return false;
    const header = Buffer.alloc(12);
    await file.read(header, 0, header.length, 0);
    const valid = type === "image/png" ? header.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      : type === "image/jpeg" ? header.readUIntBE(0, 3) === 0xffd8ff
      : type === "image/gif" ? /^GIF8[79]a/.test(header.toString("ascii", 0, 6))
      : header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP";
    if (!valid) return false;
    res.writeHead(200, {
      "Content-Type": type, "Content-Length": stat.size,
      "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(basename(path)),
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache",
    });
    if (head) res.end();
    else await pipeline(file.createReadStream({ autoClose: false }), res);
    return true;
  } finally {
    await file.close();
  }
}
