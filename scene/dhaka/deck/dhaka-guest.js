// the browser half of a guest pass: ask the worker for one, forget it, and the
// plain-language privacy notice shown beside the name picker. no rendering here,
// so it can be tested without a scene. see scene/dhaka/online/guest.js.

import { nameProblems } from "./dhaka-names.js";

const nameKey = "dhaka-online-name";

// browser storage can throw in private windows. it only remembers the last name.
export const remembered = {
  get() {
    try {
      return localStorage.getItem(nameKey) || "";
    } catch {
      return "";
    }
  },
  set(name) {
    try {
      localStorage.setItem(nameKey, name);
    } catch {
      // the picker simply starts empty next time.
    }
  },
  clear() {
    try {
      localStorage.removeItem(nameKey);
    } catch {
      // nothing stored.
    }
  },
};

// a native host or a file has no relay behind it.
export const onlineSupported = () => typeof location !== "undefined" && /^https?:$/.test(location.protocol) &&
  typeof WebSocket === "function" && typeof fetch === "function";


export const privacyNotice = {
  en: [
    "Online play is optional. Solo driving never connects to the relay; the website only sends the anonymous " +
      "health report described below.",
    "While you are online we send the guest name you choose, a random ID kept in a cookie on this browser, " +
      "your car, its paint and your live position. Your position is hidden while you are paused, flying or in " +
      "another tab. On transit (a water taxi, the MRT or a bus) others see you on board, not your car.",
    "“Drive with friends” makes a room code that lasts 24 hours. Anyone with the code sees you anywhere in the " +
      "city; the code is signed, not stored.",
    "Nearby drivers see your name, car and position. The server keeps this in memory only while you are " +
      "connected. Nothing is saved to a database, and there are no ads or trackers. Online play adds no analytics " +
      "of its own: the anonymous health report counts only how many players are online, never who.",
    "We never ask for an email address or an account. Cloudflare briefly uses your connection's IP address " +
      "to limit abuse; we do not store it. “Forget me” deletes the cookie and the remembered name.",
  ],
  bn: "অনলাইন খেলা ঐচ্ছিক। অনলাইনে থাকার সময় আমরা পাঠাই: আপনার বাছাই করা নাম, এই ব্রাউজারের কুকিতে রাখা একটি " +
    "এলোমেলো আইডি, আপনার গাড়ি, রং ও চলমান অবস্থান। বিরতি বা উড়ানের সময় অবস্থান লুকানো থাকে। " +
    "বন্ধুদের রুমের কোড যার কাছে আছে, সে আপনাকে শহরের যেকোনো জায়গায় দেখবে। " +
    "এগুলো শুধু সংযুক্ত থাকা অবধি সার্ভারের মেমোরিতে থাকে। " +
    "কোনো ডেটাবেস, অ্যানালিটিক্স বা ইমেইল নেই।",
};

// ---- guest pass -----------------------------------------------------------

export const unavailable = "unavailable";

// returns { name } or { error }. a static server (the local 127.0.0.1:8815 build)
// answers 404 or 405, which reads as "online play isn't available here".
export async function requestPass(name, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(new URL("/api/guest", location.href), {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
  } catch {
    return { error: unavailable };
  }
  const type = response.headers.get("Content-Type") || "";
  const body = type.startsWith("application/json") ? await response.json().catch(() => null) : null;
  if (response.ok && typeof body?.name === "string") return { name: body.name };
  if (response.status === 400 && nameProblems[body?.error]) return { error: body.error };
  if (response.status === 429) return { error: "rate" };
  return { error: unavailable };
}

export async function forgetPass() {
  try {
    await fetch(new URL("/api/guest", location.href), { method: "DELETE", credentials: "same-origin" });
  } catch {
    // the cookie expires on its own.
  }
}

// ---- drive with friends -----------------------------------------------------

// a room code as people type it: XXXX-XXXX-XXXX in crockford base32.
export function roomCode(input) {
  if (typeof input !== "string" || input.length > 32) return null;
  const text = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(text) ? text.match(/.{4}/g).join("-") : null;
}

// the room in this page's link (?room=XXXX-XXXX-XXXX), if any.
export const linkedRoom = () => (typeof location === "undefined" ? null : roomCode(new URLSearchParams(location.search).get("room") || ""));

// a shareable link to this page that opens the same room.
export function roomLink(code) {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("room", code);
  return url.href;
}

// returns { code, expires } or { error }.
export async function createRoom(fetcher = fetch) {
  try {
    const response = await fetcher(new URL("/api/room", location.href), { method: "POST", credentials: "same-origin" });
    const body = await response.json().catch(() => null);
    if (response.ok && roomCode(body?.code)) return { code: roomCode(body.code), expires: body.expires };
    return { error: response.status === 429 ? "rate" : response.status === 401 ? "pass" : unavailable };
  } catch {
    return { error: unavailable };
  }
}

// a code is checked by the worker alone, without touching the relay.
export async function checkRoom(code, fetcher = fetch) {
  try {
    const url = new URL("/api/room", location.href);
    url.searchParams.set("code", code);
    const response = await fetcher(url, { credentials: "same-origin" });
    return response.ok ? "ok" : response.status === 404 ? "expired" : unavailable;
  } catch {
    return unavailable;
  }
}

// after a failed connection: "ok" (try again), "full", "quota" or "offline".
export async function relayStatus(fetcher = fetch) {
  try {
    const response = await fetcher(new URL("/api/online", location.href), { credentials: "same-origin" });
    if (response.ok) return "ok";
    const body = await response.json().catch(() => null);
    return ["full", "quota"].includes(body?.error) ? body.error : "offline";
  } catch {
    return "offline";
  }
}

// reconnect delays: 1, 2, 4, 8, 16, then 30 s, each with up to a third of jitter,
// so a relay restart is not met by every browser at the same instant.
export function backoff(failures, random = Math.random) {
  const base = Math.min(30_000, 1000 * 2 ** failures);
  return Math.round(base * (1 - random() / 3));
}

// bilingual reasons the game falls back to solo.
export const soloReasons = {
  quota: ["Online play is full for today. Keep driving solo.", "আজ অনলাইন খেলা পূর্ণ। একা চালিয়ে যান।"],
  full: ["Online is full right now. Keep driving solo and try later.", "এখন অনলাইন পূর্ণ। একা চালান, পরে চেষ্টা করুন।"],
  offline: ["Can't reach the server. Keep driving solo.", "সার্ভারে পৌঁছানো যাচ্ছে না। একা চালিয়ে যান।"],
  expired: ["That room code has expired or is wrong.", "রুম কোডটি মেয়াদোত্তীর্ণ বা ভুল।"],
  implausible: ["Disconnected for impossible driving.", "অসম্ভব চালনার জন্য সংযোগ বিচ্ছিন্ন।"],
};
