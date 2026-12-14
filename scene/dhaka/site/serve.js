// The Worker only answers the paths wrangler.jsonc routes to it: chunked media
// (the trailer videos) reassembled from /_parts/ with byte ranges, which Safari
// needs for video, the anonymous session-health beacon (/api/t, telemetry.js)
// and online play. Everything else is a static asset.
import { serveMedia } from "../../../hosting/media.js";
import { TELEMETRY_PATH, handleTelemetry } from "./telemetry.js";

// an hour in the browser, then a cheap etag revalidation: each Worker call counts
// against the free plan's daily requests, so repeat visits should not re-download.
const headers = {
  "Cache-Control": "public, max-age=3600, must-revalidate, no-transform",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export function createWorker(media) {
  return {
    async fetch(request, env) {
      const { pathname } = new URL(request.url);
      if (pathname === TELEMETRY_PATH) return handleTelemetry(request, env);
      if (Object.hasOwn(media, pathname)) {
        // per connection address, so one client cannot spend the daily Worker
        // allowance on the big files. the binding is optional for local previews.
        const address = request.headers.get("CF-Connecting-IP");
        if (address && env.MEDIA_REQUESTS?.limit && !(await env.MEDIA_REQUESTS.limit({ key: "media:" + address })).success) {
          return new Response("Too many requests", {
            status: 429,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60", "Cache-Control": "no-store" },
          });
        }
        const response = await serveMedia(request, env.ASSETS, media[pathname]);
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
        return response;
      }
      // parts are internal: only reachable through the manifest above.
      if (pathname.startsWith("/_parts/") || /%2f|%5c|%25/i.test(pathname)) {
        return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
      return env.ASSETS.fetch(request);
    },
  };
}
