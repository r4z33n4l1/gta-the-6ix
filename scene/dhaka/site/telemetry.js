// POST /api/t: one anonymous session-health event from the game's beacon
// (scene/dhaka/deck/telemetry.js) becomes one Workers Analytics Engine data point.
//
//   index1  sid      random per-tab session id (16 hex)
//   blob1   v        build version
//   blob2   dev      "phone" | "desktop"
//   blob3   mode     "solo" | "online"
//   blob4   fps      "" | "<15" | "15-24" | "25-29" | "30-44" | "45-59" | "60+"
//   blob5-7 err      up to three error texts, "" when none
//   double1 q        quality-governor step
//   double2 players  online player count, 0 when solo
//
// only those fields are read from the body; anything else is dropped. nothing
// from the request itself is written: no address, header, country or cookie.
// the connection address is only the rate limiter's key.
import { FPS_BUCKETS, MAX_ERRORS, MESSAGE_LENGTH, scrub } from "../deck/telemetry.js";

export const TELEMETRY_PATH = "/api/t";
// share of sessions kept (by session id, so a kept session keeps every event).
// lower it if daily writes approach the free plan's 100,000 (see README.md).
export const TELEMETRY_SAMPLE = 1.0;
export const MAX_BODY = 2048;

const FPS = new Set(["", ...FPS_BUCKETS]);
const ERROR_LENGTH = MESSAGE_LENGTH + 80;
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (status, extra = {}) => new Response(null, { status, headers: { ...headers, ...extra } });

/** The whitelisted event, or null when any known field is invalid. */
export function readEvent(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const { sid, v = "", dev, mode, fps = "", q = 0, players = 0, err = [] } = input;
  if (typeof sid !== "string" || !/^[0-9a-f]{16}$/.test(sid)) return null;
  if (typeof v !== "string" || !/^[0-9A-Za-z.+_-]{0,40}$/.test(v)) return null;
  if (dev !== "phone" && dev !== "desktop") return null;
  if (mode !== "solo" && mode !== "online") return null;
  if (typeof fps !== "string" || !FPS.has(fps)) return null;
  if (!Number.isInteger(q) || q < 0 || q > 16) return null;
  if (!Number.isInteger(players) || players < 0 || players > 100000) return null;
  if (!Array.isArray(err) || err.length > MAX_ERRORS || !err.every((e) => typeof e === "string" && e.length <= ERROR_LENGTH))
    return null;
  const errors = err.map((e) => scrub(e).slice(0, ERROR_LENGTH)).filter(Boolean);
  return { sid, v, dev, mode, fps, q, players: mode === "online" ? players : 0, err: errors };
}

/** The Analytics Engine data point for a whitelisted event. */
export function dataPoint(event) {
  const err = [...event.err, "", "", ""].slice(0, MAX_ERRORS);
  return {
    indexes: [event.sid],
    blobs: [event.v, event.dev, event.mode, event.fps, ...err],
    doubles: [event.q, event.players],
  };
}

/** Keep a session when its id falls in the sampled share. Ids are random, so this is uniform. */
export const sampled = (sid, sample) => sample >= 1 || parseInt(sid.slice(0, 8), 16) / 2 ** 32 < sample;

// the body, or null once it reaches MAX_BODY bytes.
async function readBody(request) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size >= MAX_BODY) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function limited(binding, key) {
  if (!binding?.limit) return false;
  try {
    return !(await binding.limit({ key })).success;
  } catch {
    return false;
  }
}

export async function handleTelemetry(request, env = {}, { sample = TELEMETRY_SAMPLE } = {}) {
  if (request.method !== "POST") return reply(405, { Allow: "POST" });
  // only the game page on this origin may report.
  if (request.headers.get("Origin") !== new URL(request.url).origin) return reply(403);
  if (!/^application\/json\s*(?:;|$)/i.test(request.headers.get("Content-Type") ?? "")) return reply(415);
  const declared = request.headers.get("Content-Length");
  if (declared !== null && !(Number(declared) < MAX_BODY)) return reply(413);
  // the address is the limiter's key and nothing else: it is never written.
  const address = request.headers.get("CF-Connecting-IP");
  if (address && (await limited(env.TELEMETRY_EVENTS, "t:" + address))) return reply(429, { "Retry-After": "60" });
  const text = await readBody(request);
  if (text === null) return reply(413);
  let event;
  try {
    event = readEvent(JSON.parse(text));
  } catch {
    event = null;
  }
  if (!event) return reply(400);
  if (sampled(event.sid, sample)) {
    try {
      env.TELEMETRY?.writeDataPoint(dataPoint(event));
    } catch {
      // the binding is optional (local previews) and a failed write is not the client's problem.
    }
  }
  return reply(204);
}
