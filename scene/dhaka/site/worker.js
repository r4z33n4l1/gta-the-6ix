import media from "./.build/media.json";
import { createWorker } from "./serve.js";
import { handleOnline, isOnlinePath } from "../online/worker.js";
// Durable Object classes must be exported from the Worker's main module.
export { DhakaDriveRooms, DhakaDriveDistrict } from "../online/worker.js";

const site = createWorker(media);

export default {
  async fetch(request, env, ctx) {
    if (isOnlinePath(new URL(request.url).pathname)) return handleOnline(request, env, ctx);
    return site.fetch(request, env, ctx);
  },
};
