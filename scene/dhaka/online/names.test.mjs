// the public name filter: english and bangla (both scripts) profanity, spelled
// loosely, without catching ordinary dhaka names and places.
import { expect, test } from "bun:test";
import { checkName } from "../deck/dhaka-names.js";

const blocked = name => expect(checkName(name), name).toEqual({ ok: false, reason: "blocked" });
const fine = name => expect(checkName(name).ok, name).toBe(true);

test("english profanity and slurs are refused, however they are spelled", () => {
  for (const name of ["Fuuuck Boy", "sh1t driver", "B1tch_Queen", "Mother Fucker", "phuck it", "D1ld0 Man",
    "Pedo Bear", "Paki Basher", "Big Dick", "kys now", "Anal Racer", "Sex God", "BlowJob99"]) blocked(name);
});

test("romanised bangla insults are refused", () => {
  for (const name of ["Khankir Pola", "Magir Gari", "bokachoda", "Bainchod", "Tor Maire", "Kuttar Bachcha",
    "putki mara", "Chudir Bhai", "Chutiya", "Bal Saal", "Haramzada99", "Shuorer Baccha", "Voda Raja"]) blocked(name);
});

test("bangla script insults are refused, with spelling variants", () => {
  for (const name of ["খানকির পোলা", "মাগীর গাড়ি", "চোদা ড্রাইভার", "বাল ছেঁড়া", "শুয়োরের বাচ্চা",
    "শুওরের বাচ্চা", "হারামজাদা", "বাইনচোদ", "পুটকি", "ভোদা", "চুতিয়া", "লেওড়া", "জারজ সন্তান",
    // long vowels and chandrabindu dropped or added still match.
    "মাগির রাজা", "খানকী"]) blocked(name);
});

test("ordinary names, places and words that contain a short root still pass", () => {
  for (const name of ["Gulshan Ghost", "Banani Bolt", "Baldwin", "Essex Driver", "Dhanmondi",
    "Gudda Rider", "Analytic", "Cockatoo", "Mohakhali", "Podma Rider", "Sussex", "Magic Mile", "Laurel",
    "রিকশা রানী", "লেক রাইডার", "বালিকা", "গুলশান ঘোস্ট", "ধানমন্ডি", "শালবন", "চোখের তারা"]) fine(name);
});

test("the filter stays light", async () => {
  const text = await Bun.file(new URL("../deck/dhaka-names.js", import.meta.url)).text();
  expect(text.length).toBeLessThan(8000);
  const started = performance.now();
  for (let i = 0; i < 2000; i++) checkName("Gulshan Ghost " + (i % 10));
  expect(performance.now() - started).toBeLessThan(500);
});
