// online play for the dhaka site worker. mount with:
//
//   import { handleOnline, isOnlinePath } from "../online/worker.js";
//   export { DhakaDriveRooms, DhakaDriveDistrict } from "../online/worker.js";
//   if (isOnlinePath(url.pathname)) return handleOnline(request, env, ctx);
//
// routes:
//   GET    /api/guest  the current guest pass's public name, or 401
//   POST   /api/guest  { name } -> issue or rename a guest pass (httponly cookie)
//   DELETE /api/guest  forget the pass and drop any live seat
//   GET    /drive      websocket upgrade to the relay, with a valid pass
//   GET    /drive?room=CODE  the same, into a private "drive with friends" room
//   POST   /api/room   a new room code, valid for 24 hours (needs a pass)
//   GET    /api/room?code=CODE  200 while the code is live, else 404
//   GET    /api/online after a failed upgrade: 200, or 503 { error: full | quota | offline }
//
// the worker stores nothing. names, seats and positions live in durable object
// memory only while a driver is online. see INTEGRATION.md and the privacy note
// in scene/dhaka/deck/dhaka-online.js.

import { checkName } from "../deck/dhaka-names.js";
import { driveKey, shardCount } from "./districts.js";
import { createRoom, formatCode, verifyRoom } from "./invite.js";
import { clearCookie, identify, newGuestId, passCookie, readCookie, secretsOf, signPass, verifyPass } from "./guest.js";

export { DhakaDriveRooms, DhakaDriveDistrict } from "./rooms.js";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
};
const local = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const isOnlinePath = path => path === "/api/guest" || path === "/drive" || path === "/api/room" ||
  path === "/api/online";

function reply(status, body, extra = {}) {
  const init = { status, headers: { ...headers, ...extra } };
  if (body === undefined) return new Response(null, init);
  init.headers["Content-Type"] = "application/json; charset=utf-8";
  return new Response(JSON.stringify(body), init);
}

const shard = (env, account) => env.DHAKA_DRIVES.getByName(driveKey(account, shardCount(env)));

// cloudflare refuses durable object calls once the free plan's daily requests
// are spent. the client cannot read a failed websocket upgrade, so it asks
// /api/online, which names the reason and lets the game fall back to solo.
export function failure(error) {
  const text = String(error?.message ?? error);
  return /exceeded|quota|free tier|limit|overloaded|too many/i.test(text) ? "quota" : "offline";
}

// cloudflare rate limit bindings are optional, so local runs work without them.
// the key goes to cloudflare's counter only; this worker never stores it.
async function limited(binding, key) {
  if (!binding?.limit) return false;
  try {
    return !(await binding.limit({ key })).success;
  } catch {
    return false;
  }
}

async function guest(request, env) {
  const url = new URL(request.url);
  const current = await verifyPass(secretsOf(env), readCookie(request));
  if (request.method === "GET" || request.method === "HEAD") {
    return current ? reply(200, { name: current.name, expires: current.expires }) : reply(401, { error: "none" });
  }
  // only the game page on this origin may issue or clear a pass.
  if (request.headers.get("Origin") !== url.origin) return reply(403, { error: "origin" });
  if (request.method === "DELETE") {
    if (current) {
      try {
        await shard(env, current.id).fetch("https://relay/leave", {
          method: "POST", headers: { "X-Player-Id": current.id },
        });
      } catch {
        // the seat expires on its own within 25 seconds of silence.
      }
    }
    return reply(204, undefined, { "Set-Cookie": clearCookie(request) });
  }
  if (request.method !== "POST") return reply(405, { error: "method" }, { Allow: "GET, POST, DELETE" });
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    return reply(415, { error: "type" });
  }
  const text = await request.text();
  if (text.length > 512) return reply(413, { error: "size" });
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400, { error: "type" });
  }
  const checked = checkName(body?.name);
  if (!checked.ok) return reply(400, { error: checked.reason });
  // new passes are limited per connection address, renames per guest.
  const key = current ? "rename:" + current.id : "issue:" + (request.headers.get("CF-Connecting-IP") || "local");
  if (await limited(current ? env.GUEST_RENAMES : env.GUEST_ISSUES, key)) return reply(429, { error: "rate" });
  const id = current?.id ?? newGuestId();
  const token = await signPass(env.GUEST_TOKEN_KEY, { id, name: checked.name });
  if (current && current.name !== checked.name) {
    try {
      await shard(env, id).fetch("https://relay/rename", {
        method: "POST", headers: { "X-Player-Id": id, "X-Driver-Name": encodeURIComponent(checked.name) },
      });
    } catch {
      // the next join carries the new name.
    }
  }
  return reply(200, { name: checked.name }, { "Set-Cookie": passCookie(request, token) });
}

// a fresh room code for a guest with a pass. nothing is stored: the code is signed.
async function room(request, env) {
  const url = new URL(request.url);
  // a friend's link: is the code live? answered here, without the relay.
  if (request.method === "GET" && [...url.searchParams.keys()].join() === "code") {
    const checked = await verifyRoom(secretsOf(env), url.searchParams.get("code"));
    return checked ? reply(200, { code: formatCode(checked.code), expires: checked.expires }) : reply(404, { error: "room" });
  }
  if (request.method !== "POST") return reply(405, { error: "method" }, { Allow: "GET, POST" });
  if (request.headers.get("Origin") !== url.origin) return reply(403, { error: "origin" });
  const driver = await identify(request, env);
  if (!driver) return reply(401, { error: "none" });
  if (await limited(env.GUEST_RENAMES, "room:" + driver.account)) return reply(429, { error: "rate" });
  const { code, expires } = await createRoom(env.GUEST_TOKEN_KEY);
  return reply(200, { code: formatCode(code), expires });
}

// after a failed upgrade: one request to the guest's socket host says whether
// the relay is full, out of daily quota, or simply unreachable.
async function status(request, env) {
  if (request.method !== "GET") return reply(405, { error: "method" }, { Allow: "GET" });
  const driver = await identify(request, env);
  if (!driver) return reply(401, { error: "none" });
  try {
    const answer = await shard(env, driver.account).fetch("https://relay/probe");
    if (answer.ok) return reply(200, { ok: true });
    return reply(503, { error: answer.status === 503 ? "full" : "offline" });
  } catch (error) {
    return reply(503, { error: failure(error) });
  }
}

async function drive(request, env) {
  const url = new URL(request.url);
  const params = [...url.searchParams.keys()];
  if (request.method !== "GET" || request.headers.get("Origin") !== url.origin ||
      params.some(key => key !== "room") || params.length > 1 ||
      request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return reply(403);
  const driver = await identify(request, env);
  if (!driver) return reply(401);
  let roomKey = null;
  if (params.length) {
    const checked = await verifyRoom(secretsOf(env), url.searchParams.get("room"));
    if (!checked) return reply(404, { error: "room" });
    roomKey = checked.key;
  }
  if (await limited(env.GUEST_JOINS, "join:" + driver.account)) return reply(429);
  const forward = new Headers({
    "X-Player-Id": driver.account, "X-Driver-Name": encodeURIComponent(driver.name),
  });
  if (roomKey) forward.set("X-Room", roomKey);
  for (const name of ["Upgrade", "Connection", "Sec-WebSocket-Key", "Sec-WebSocket-Version"]) {
    if (request.headers.has(name)) forward.set(name, request.headers.get(name));
  }
  try {
    return await shard(env, driver.account).fetch(url.origin + "/drive", { headers: forward });
  } catch (error) {
    return reply(failure(error) === "quota" ? 429 : 503, { error: failure(error) });
  }
}

export async function handleOnline(request, env, ctx) {
  const url = new URL(request.url);
  if (url.protocol !== "https:" && !local.has(url.hostname)) return reply(403);
  // without a signing key or the relay bindings, online play is simply off.
  if (!env.GUEST_TOKEN_KEY || env.GUEST_TOKEN_KEY.length < 32 || !env.DHAKA_DRIVES || !env.DHAKA_DISTRICTS) {
    return reply(503, { error: "offline" });
  }
  try {
    if (url.pathname === "/api/guest") return await guest(request, env, ctx);
    if (url.pathname === "/drive") return await drive(request, env, ctx);
    if (url.pathname === "/api/room") return await room(request, env, ctx);
    if (url.pathname === "/api/online") return await status(request, env, ctx);
  } catch (error) {
    return reply(503, { error: failure(error) });
  }
  return reply(404);
}
