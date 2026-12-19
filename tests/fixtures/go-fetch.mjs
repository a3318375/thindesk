import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const originalFetch = globalThis.fetch;
const fixtureKey = randomUUID();
process.env.YOYODESK_FIXTURE_GO_KEY = fixtureKey;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://opencode.ai/")) return originalFetch(url, options);
  if (options?.headers?.Authorization !== "Bearer " + fixtureKey) return new Response(null, { status: 401 });
  if (String(url).endsWith("/go/v1/models")) {
    const data = JSON.parse(await readFile(join(process.env.YOYODESK_DATA, "go-models.json"), "utf8"));
    return Response.json({ data });
  }
  return Response.json({ usage: {} });
};
