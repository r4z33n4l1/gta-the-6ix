import { expect, test } from "bun:test";
import { createRoom, formatCode, normalizeCode, roomHours, verifyRoom } from "./invite.js";

const secret = "room-secret-".padEnd(48, "r");
const other = "other-secret-".padEnd(48, "o");

test("a room code is twelve unambiguous characters and verifies for a day", async () => {
  const now = Date.UTC(2026, 11, 13, 10);
  const { code, expires } = await createRoom(secret, now);
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
  expect(formatCode(code)).toMatch(/^.{4}-.{4}-.{4}$/);
  expect(expires - now).toBeGreaterThanOrEqual(roomHours * 3600e3);
  expect(expires - now).toBeLessThanOrEqual((roomHours + 1) * 3600e3);
  const room = await verifyRoom([secret], formatCode(code), now + 3600e3);
  expect(room).toEqual({ code, key: "dhaka:room:" + code, expires });
  expect(await verifyRoom([secret], code, expires)).toBeNull();
  expect(await verifyRoom([secret], code, expires - 1)).not.toBeNull();
});

test("codes are typed loosely but forged or foreign codes fail", async () => {
  const now = Date.now();
  const { code } = await createRoom(secret, now);
  expect(normalizeCode(" " + formatCode(code).toLowerCase() + " ")).toBe(code);
  expect(normalizeCode("oooo-iiii-llll")).toBe("000011111111");
  for (const bad of [null, "", "short", "U".repeat(12), "x".repeat(40)]) expect(normalizeCode(bad)).toBeNull();
  expect(await verifyRoom([other], code, now)).toBeNull();
  // flipping any character breaks the tag.
  for (let i = 0; i < 12; i++) {
    const c = code[i] === "A" ? "B" : "A";
    expect(await verifyRoom([secret], code.slice(0, i) + c + code.slice(i + 1), now)).toBeNull();
  }
  // a rotated key keeps live codes working.
  expect(await verifyRoom([other, secret], code, now)).not.toBeNull();
});

test("two rooms made in the same hour differ, and guessing is hopeless", async () => {
  const now = Date.now();
  const codes = new Set();
  for (let i = 0; i < 2000; i++) codes.add((await createRoom(secret, now)).code);
  // 24 random bits: a clash among 2000 rooms in one hour is about 1 in 8.
  expect(codes.size).toBeGreaterThanOrEqual(1999);
  // random codes in the live window: none of 2000 guesses verify.
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const prefix = [...codes][0].slice(0, 3);
  let hits = 0;
  for (let i = 0; i < 2000; i++) {
    let guess = prefix;
    for (let j = 0; j < 9; j++) guess += alphabet[Math.floor(Math.random() * 32)];
    if (await verifyRoom([secret], guess, now)) hits++;
  }
  expect(hits).toBe(0);
});

test("a code from the far future is refused", async () => {
  const later = await createRoom(secret, Date.now() + 10 * 24 * 3600e3);
  expect(await verifyRoom([secret], later.code, Date.now())).toBeNull();
});

test("the twelve-bit hour wraps safely across months", async () => {
  for (const days of [0, 170, 171, 340, 900]) {
    const now = Date.UTC(2026, 0, 1) + days * 24 * 3600e3 + 1234567;
    const { code, expires } = await createRoom(secret, now);
    expect((await verifyRoom([secret], code, now + 60_000))?.expires).toBe(expires);
    expect(await verifyRoom([secret], code, expires + 1)).toBeNull();
  }
});
