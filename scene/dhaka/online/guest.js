// guest passes for online play. a pass is a random guest id and a public
// driver name, signed by the worker with GUEST_TOKEN_KEY. no email, ip address
// or account is involved. the browser keeps the pass in an httponly cookie.
//
// identify() is the only thing /drive needs from this layer: { account, name }.
// a later google or github sign-in can replace it without touching the relay.

import { checkName } from "../deck/dhaka-names.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const algorithm = { name: "HMAC", hash: "SHA-256" };
export const passSeconds = 30 * 24 * 3600;
export const cookieName = secure => (secure ? "__Host-dhaka-guest" : "dhaka-guest");
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const keys = new Map();

function base64url(bytes) {
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function unbase64url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((text.length + 3) % 4);
  try {
    return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function key(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw Error("GUEST_TOKEN_KEY must be at least 32 characters");
  if (!keys.has(secret)) {
    keys.set(secret, crypto.subtle.importKey("raw", encoder.encode(secret), algorithm, false, ["sign", "verify"]));
  }
  return keys.get(secret);
}

export const newGuestId = () => crypto.randomUUID();

// v1.<payload>.<mac>. the payload is public, so it carries nothing private.
export async function signPass(secret, { id, name }, now = Date.now(), seconds = passSeconds) {
  if (!uuid.test(id)) throw Error("bad guest id");
  const checked = checkName(name);
  if (!checked.ok) throw Error("bad guest name");
  const body = base64url(encoder.encode(JSON.stringify({ s: id, n: checked.name, e: Math.floor(now / 1000) + seconds })));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), encoder.encode("v1." + body)));
  return "v1." + body + "." + base64url(mac);
}

// returns { id, name, expires } or null. a previous key keeps passes alive across a rotation.
export async function verifyPass(secrets, token, now = Date.now()) {
  if (typeof token !== "string" || token.length > 512) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const mac = unbase64url(parts[2]);
  const body = unbase64url(parts[1]);
  if (!mac || mac.length !== 32 || !body) return null;
  let valid = false;
  for (const secret of [secrets].flat()) {
    if (typeof secret !== "string" || secret.length < 32) continue;
    if (await crypto.subtle.verify("HMAC", await key(secret), mac, encoder.encode("v1." + parts[1]))) {
      valid = true;
      break;
    }
  }
  if (!valid) return null;
  let payload;
  try {
    payload = JSON.parse(decoder.decode(body));
  } catch {
    return null;
  }
  const { s: id, n: name, e: expires } = payload ?? {};
  if (!uuid.test(id) || !Number.isSafeInteger(expires) || expires * 1000 <= now) return null;
  // a name that a newer filter rejects stops working at the next join.
  if (!checkName(name).ok) return null;
  return { id, name, expires };
}

export function secretsOf(env) {
  return [env.GUEST_TOKEN_KEY, env.GUEST_TOKEN_KEY_PREVIOUS].filter(Boolean);
}

export function readCookie(request) {
  const secure = new URL(request.url).protocol === "https:";
  const start = cookieName(secure) + "=";
  const cookies = (request.headers.get("Cookie") || "").split(/;\s*/);
  return cookies.find(item => item.startsWith(start))?.slice(start.length) ?? null;
}

export function passCookie(request, token, seconds = passSeconds) {
  const secure = new URL(request.url).protocol === "https:";
  return cookieName(secure) + "=" + token + "; Path=/; HttpOnly; SameSite=Strict" +
    (secure ? "; Secure" : "") + "; Max-Age=" + seconds;
}

export const clearCookie = request => passCookie(request, "", 0);

// the swappable identity hook. returns { account, name } or null.
export async function identify(request, env) {
  const pass = await verifyPass(secretsOf(env), readCookie(request));
  return pass && { account: pass.id, name: pass.name };
}
