import media from "./.build/media.json";
import { createWorker } from "./serve.js";
import { TELEMETRY_PATH } from "./telemetry.js";
import { handleOnline, isOnlinePath } from "../online/worker.js";
// Durable Object classes must be exported from the Worker's main module.
export { DhakaDriveRooms, DhakaDriveDistrict } from "../online/worker.js";

const site = createWorker(media);

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    // the session-health beacon is answered by the site (serve.js), ahead of online play.
    if (pathname === TELEMETRY_PATH) return site.fetch(request, env, ctx);
    if (isOnlinePath(pathname)) return handleOnline(request, env, ctx);
    return site.fetch(request, env, ctx);
  },
};
