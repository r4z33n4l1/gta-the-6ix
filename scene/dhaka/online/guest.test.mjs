import { expect, test } from "bun:test";
import { checkName, normalizeName } from "../deck/dhaka-names.js";
import { clearCookie, cookieName, identify, passCookie, readCookie, signPass, verifyPass } from "./guest.js";

const secret = "test-secret-".padEnd(48, "x");
const other = "another-secret-".padEnd(48, "y");
const id = "3f0c9a52-8a1d-4c2b-9e57-1b2c3d4e5f60";

test("a signed pass verifies and round-trips the guest id and name", async () => {
  const token = await signPass(secret, { id, name: "Rickshaw Rani" });
  expect(token).toMatch(/^v1\.[\w-]+\.[\w-]{43}$/);
  const pass = await verifyPass([secret], token);
  expect(pass.id).toBe(id);
  expect(pass.name).toBe("Rickshaw Rani");
  expect(pass.expires * 1000).toBeGreaterThan(Date.now() + 29 * 24 * 3600e3);
});

test("bangla names survive signing", async () => {
  const token = await signPass(secret, { id, name: "ঢাকা রাইডার" });
  expect((await verifyPass(secret, token)).name).toBe("ঢাকা রাইডার");
});

test("tampered, foreign, expired and malformed passes are rejected", async () => {
  const token = await signPass(secret, { id, name: "Banani_7" });
  const [v, body, mac] = token.split(".");
  const forged = JSON.parse(atob(body.replaceAll("-", "+").replaceAll("_", "/")));
  forged.n = "Gulshan_9";
  const swapped = btoa(JSON.stringify(forged)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  expect(await verifyPass([secret], [v, swapped, mac].join("."))).toBeNull();
  expect(await verifyPass([secret], token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA"))).toBeNull();
  expect(await verifyPass([other], token)).toBeNull();
  const old = await signPass(secret, { id, name: "Banani_7" }, Date.now() - 31 * 24 * 3600e3);
  expect(await verifyPass([secret], old)).toBeNull();
  for (const bad of [null, "", "v1", "v2.a.b", "v1..", "v1.%%%.abc", "x".repeat(600)]) {
    expect(await verifyPass([secret], bad)).toBeNull();
  }
});

test("a previous key keeps passes valid through a rotation", async () => {
  const token = await signPass(other, { id, name: "Old Key" });
  expect(await verifyPass([secret], token)).toBeNull();
  expect((await verifyPass([secret, other], token)).name).toBe("Old Key");
});

test("signing refuses short keys, bad ids and bad names", async () => {
  expect(signPass("short", { id, name: "Fine name" })).rejects.toThrow();
  expect(signPass(secret, { id: "not-a-uuid", name: "Fine name" })).rejects.toThrow();
  expect(signPass(secret, { id, name: "x" })).rejects.toThrow();
});

test("the pass travels in a strict httponly cookie, secure on https", async () => {
  const token = await signPass(secret, { id, name: "Cookie Driver" });
  const https = new Request("https://dhaka.example/api/guest");
  const cookie = passCookie(https, token);
  expect(cookie).toStartWith(cookieName(true) + "=" + token + ";");
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("SameSite=Strict");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("Path=/");
  expect(clearCookie(https)).toContain("Max-Age=0");
  const http = new Request("http://127.0.0.1:8815/api/guest");
  expect(passCookie(http, token)).not.toContain("Secure");
  const back = new Request("https://dhaka.example/drive", { headers: { Cookie: "a=b; " + cookie.split(";")[0] } });
  expect(readCookie(back)).toBe(token);
  expect(await identify(back, { GUEST_TOKEN_KEY: secret })).toEqual({ account: id, name: "Cookie Driver" });
  expect(await identify(back, { GUEST_TOKEN_KEY: other })).toBeNull();
  expect(await identify(new Request("https://dhaka.example/drive"), { GUEST_TOKEN_KEY: secret })).toBeNull();
});

test("names are tidied, length-limited and limited to latin and bangla", () => {
  expect(normalizeName("  Rani   of  Gulshan ")).toBe("Rani of Gulshan");
  expect(checkName("  Rani   of  Gulshan ")).toEqual({ ok: true, name: "Rani of Gulshan" });
  for (const good of ["Abc", "Banani_7", "Mirpur-10", "dr.rahman", "রিকশা চালক", "Lake Drive 2", "Iqbal", "Magic Mike",
    "Peacock", "Grapes", "Kalabagan", "Balance Driver"]) {
    expect(checkName(good).ok, good).toBe(true);
  }
  const reasons = {
    short: ["", "ab", "  a  "],
    long: ["x".repeat(21), "ক".repeat(21)],
    chars: ["no<script>", "emoji 🚗", "Ωmega", "Кирилл", "___", "a__b", "tab​zero"],
    marks: ["ক" + "ি".repeat(4)],
    reserved: ["Admin", "a.d.m.i.n", "Moderator", "GUEST"],
    blocked: ["fuckface", "FuuuCK", "sh1thead", "b1tch", "khanki", "Madarchod99", "বাল", "রেন্ডি মামা", "big dick"],
  };
  for (const [reason, names] of Object.entries(reasons)) {
    for (const name of names) expect(checkName(name), JSON.stringify(name)).toEqual({ ok: false, reason });
  }
  expect(checkName(42)).toEqual({ ok: false, reason: "type" });
});
