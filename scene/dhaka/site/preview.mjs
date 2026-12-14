// Serve the staged site on loopback with the real Worker code (serve.js) and a
// small stand-in for the static-assets binding. Lighter than `wrangler dev`, and
// what trailer.mjs records against.
//
//   bun scene/dhaka/site/preview.mjs        -> http://127.0.0.1:8817/
//
// The beacon (/api/t) has no Analytics Engine here. DHAKA_TELEMETRY_LOG=1 adds a
// stand-in binding that prints each data point the Worker would write as a
// `telemetry {...}` line. The game sends nothing on loopback, so reach the preview
// under another name to see one (check.mjs-style runs map a test host to 127.0.0.1).
import { extname, join, normalize } from "node:path";
import { createWorker } from "./serve.js";

const here = import.meta.dir;
export const PORT = Number(process.env.DHAKA_SITE_PORT ?? 8817);

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8",
  ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".hdr": "application/octet-stream",
  ".woff2": "font/woff2", ".mp4": "video/mp4", ".bin": "application/octet-stream", ".gz": "application/gzip", ".plan": "application/octet-stream",
};

/** Mimic the binding: auto-trailing-slash HTML, 404 for anything missing, Range on plain files. */
export function directoryAssets(root) {
  return {
    async fetch(input) {
      const request = input instanceof Request ? input : new Request(input);
      const url = new URL(request.url);
      let path = decodeURIComponent(url.pathname);
      if (path.endsWith("/")) path += "index.html";
      const name = normalize(path).replace(/^\/+/, "");
      if (name.startsWith("..") || name === "_headers") return new Response("Not found", { status: 404 });
      const file = Bun.file(join(root, name));
      if (!(await file.exists())) {
        const folder = Bun.file(join(root, name, "index.html"));
        if (await folder.exists()) return Response.redirect(url.origin + url.pathname + "/", 307);
        return new Response("Not found", { status: 404 });
      }
      const headers = { "Content-Type": TYPES[extname(name)] ?? "application/octet-stream", "Accept-Ranges": "bytes" };
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("Range") ?? "");
      if (range) {
        const start = Number(range[1]);
        const end = range[2] ? Math.min(Number(range[2]), file.size - 1) : file.size - 1;
        return new Response(file.slice(start, end + 1), {
          status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${file.size}` },
        });
      }
      return new Response(file, { headers });
    },
  };
}

/** A stand-in for the Analytics Engine binding that prints what it is given. */
export function loggingDataset(log = (line) => console.log(line)) {
  return { writeDataPoint: (point) => log("telemetry " + JSON.stringify(point)) };
}

export async function startPreview({ port = PORT, build = join(here, ".build") } = {}) {
  const media = await Bun.file(join(build, "media.json")).json().catch(() => {
    throw Error("stage the site first: bun scene/dhaka/site/stage.mjs");
  });
  const env = { ASSETS: directoryAssets(join(build, "assets")) };
  if (process.env.DHAKA_TELEMETRY_LOG) env.TELEMETRY = loggingDataset();
  const worker = createWorker(media);
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    idleTimeout: 60,
    fetch: (request) => worker.fetch(request, env),
  });
}

if (import.meta.main) {
  const server = await startPreview();
  console.log("GTA: The Dhaka site preview  " + server.url + "  (game at " + server.url + "play/)");
}
