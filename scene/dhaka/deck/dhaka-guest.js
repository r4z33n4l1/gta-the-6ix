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
    "Online play is optional. Solo driving never connects to a server.",
    "While you are online we send the guest name you choose, a random ID kept in a cookie on this browser, " +
      "your car, its paint and your live position. Your position is hidden while you are paused, on transit or flying.",
    "Nearby drivers see your name, car and position. The server keeps this in memory only while you are " +
      "connected. Nothing is saved to a database, and there are no analytics, ads or trackers.",
    "We never ask for an email address or an account. Cloudflare briefly uses your connection's IP address " +
      "to limit abuse; we do not store it. “Forget me” deletes the cookie and the remembered name.",
  ],
  bn: "অনলাইন খেলা ঐচ্ছিক। অনলাইনে থাকার সময় আমরা পাঠাই: আপনার বাছাই করা নাম, এই ব্রাউজারের কুকিতে রাখা একটি " +
    "এলোমেলো আইডি, আপনার গাড়ি, রং ও চলমান অবস্থান। এগুলো শুধু সংযুক্ত থাকা অবধি সার্ভারের মেমোরিতে থাকে। " +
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
