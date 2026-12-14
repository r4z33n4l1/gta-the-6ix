// "drive with friends": a short room code that puts guests in a private room
// where everyone sees everyone else at any distance in the city.
//
// codes are stateless, so nothing is stored. twelve crockford base32 characters
// (60 bits) carry the hour the room expires (16 bits), a random nonce (20 bits)
// and a truncated hmac of both under GUEST_TOKEN_KEY (24 bits). guessing a
// valid code takes about 2^24 tries per live hour, far beyond the join limits.
// a code shows as XXXX-XXXX-XXXX and works for 24 hours.

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const encoder = new TextEncoder();
const epoch = Date.UTC(2026, 0, 1);
export const roomHours = 24;
export const roomCap = 12;
const keys = new Map();

async function key(secret) {
  if (typeof secret !== "string" || secret.length < 32) throw Error("GUEST_TOKEN_KEY must be at least 32 characters");
  if (!keys.has(secret)) {
    keys.set(secret, crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]));
  }
  return keys.get(secret);
}

async function mac(secret, hour, nonce) {
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", await key(secret), encoder.encode("room1." + hour + "." + nonce)));
  return (bytes[0] << 16) | (bytes[1] << 8) | bytes[2];
}

function encode(value) {
  let text = "";
  for (let i = 11; i >= 0; i--) text += alphabet[Number((value >> BigInt(i * 5)) & 31n)];
  return text;
}

// accept what a person types: any case, dashes or spaces, o for 0, i or l for 1.
export function normalizeCode(input) {
  if (typeof input !== "string" || input.length > 32) return null;
  const text = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(text) ? text : null;
}

export const formatCode = code => code.match(/.{4}/g).join("-");

export async function createRoom(secret, now = Date.now(), random = crypto.getRandomValues(new Uint32Array(1))[0]) {
  const hour = Math.floor((now - epoch) / 3600e3) + roomHours + 1;
  if (hour < 0 || hour >= 65536) throw Error("clock out of range");
  const nonce = random & 0xfffff;
  const tag = await mac(secret, hour, nonce);
  const code = encode((BigInt(hour) << 44n) | (BigInt(nonce) << 24n) | BigInt(tag));
  return { code, expires: epoch + hour * 3600e3 };
}

// returns { code, key, expires } for a live code, or null. a previous signing
// key keeps codes working through a rotation.
export async function verifyRoom(secrets, input, now = Date.now()) {
  const code = normalizeCode(input);
  if (!code) return null;
  let value = 0n;
  for (const c of code) value = (value << 5n) | BigInt(alphabet.indexOf(c));
  const hour = Number(value >> 44n);
  const nonce = Number((value >> 24n) & 0xfffffn);
  const tag = Number(value & 0xffffffn);
  const expires = epoch + hour * 3600e3;
  // expired, or further ahead than any code this worker could have issued.
  if (expires <= now || expires > now + (roomHours + 2) * 3600e3) return null;
  for (const secret of [secrets].flat()) {
    if (typeof secret !== "string" || secret.length < 32) continue;
    if (await mac(secret, hour, nonce) === tag) return { code, key: "dhaka:room:" + code, expires };
  }
  return null;
}
