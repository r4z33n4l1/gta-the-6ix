// after `wrangler deploy`, wait until every staged script and json is served in its
// new form, so a live check never mixes old and new modules (cloudflare's edge can
// hand out an older copy of an unchanged url for a minute or two).
//   bun scene/dhaka/site/settled.mjs [https://host] [--timeout 600]
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const args = process.argv.slice(2);
const host = (args.find((a) => a.startsWith("http")) || "https://gta-the-dhaka.r4z33n4l1-instapriv.workers.dev").replace(/\/$/, "");
const timeout = Number(args[args.indexOf("--timeout") + 1]) || 600;
const root = join(import.meta.dir, ".build/assets");
const md5 = (b) => createHash("md5").update(b).digest("hex");

async function* files(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "_parts" && e.name !== "media") yield* files(p); }
    else if (/\.(js|mjs|json|css|html)$/.test(e.name)) yield p;
  }
}
const want = new Map();
for await (const f of files(root)) want.set("/" + relative(root, f), md5(await readFile(f)));
const started = Date.now();
let pending = [...want.keys()];
while (pending.length) {
  const left = [];
  await Promise.all(pending.map(async (path) => {
    const r = await fetch(host + path, { headers: { "cache-control": "no-cache" } }).catch(() => null);
    if (!r?.ok || md5(new Uint8Array(await r.arrayBuffer())) !== want.get(path)) left.push(path);
  }));
  pending = left;
  if (!pending.length) break;
  if ((Date.now() - started) / 1000 > timeout) {
    console.error(`not settled after ${timeout}s: ${pending.length} files, e.g. ${pending.slice(0, 5).join(", ")}`);
    process.exit(1);
  }
  await Bun.sleep(10000);
}
console.log(`settled: ${want.size} files match the staged build after ${Math.round((Date.now() - started) / 1000)}s`);
