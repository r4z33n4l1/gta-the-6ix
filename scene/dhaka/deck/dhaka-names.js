// guest driver names for online play. the browser checks a name before it
// asks for a guest pass and the worker checks it again before signing one.
// names are public to nearby drivers, so keep them short, printable and civil.

export const nameMin = 3;
export const nameMax = 20;

// latin letters, digits, the bengali block, spaces and a few joiners. no other
// scripts, so look-alike letters and stacked accents cannot spoof a roster row.
const allowed = /^[A-Za-z0-9ঀ-৿ _.\-]+$/;
const bengaliMark = /[ঁ-ঃ়া-ৄেৈো-্ৗৢৣ]/;

// names a guest may not take, compared without spaces, case or punctuation.
const reserved = ["admin", "administrator", "moderator", "mod", "staff", "system", "server", "official",
  "support", "police", "gta", "rockstar", "you", "guest", "anonymous", "null", "undefined"];

// a short blocklist of slurs and obscenities in english, romanised bangla and
// bangla script, matched after folding look-alike digits and symbols.
const blocked = [
  // english
  "fuck", "fuk", "fck", "phuck", "shit", "bitch", "cunt", "dick", "cock", "pussy", "whore", "slut", "bastard",
  "asshole", "arsehole", "nigger", "nigga", "faggot", "fag", "retard", "rape", "rapist", "nazi", "hitler", "porn",
  "penis", "vagina", "boob", "tits", "wank", "twat", "jizz", "cum", "dildo", "blowjob", "handjob", "pedo", "paedo",
  "molest", "incest", "kys", "chink", "spic", "kike", "paki", "tranny", "coon", "wetback", "hoe", "anal", "sex",
  "horny", "nude", "milf", "bdsm", "jihadi",
  // romanised bangla
  "khanki", "khankir", "magi", "magir", "chudi", "chod", "choda", "chudir", "chodna", "bokachoda", "banchod",
  "bainchod", "bhenchod", "madarchod", "madarchud", "maderchod", "bal", "baal", "haramjada", "haramzada", "harami",
  "shuorer", "suorer", "shuor", "kuttarbaccha", "kuttarbachcha", "laura", "lauda", "lewra", "dhon", "gud", "randi",
  "beshya", "bessha", "putki", "pod", "voda", "bhoda", "nunu", "chutiya", "chutia", "jaroj", "tormaire",
  // bangla script
  "খানকি", "মাগি", "মাগী", "চুদি", "চোদা", "চুদ", "চোদ", "বাল", "হারামজাদা", "হারামি", "শুয়োর", "শুওর", "কুত্তার",
  "বেশ্যা", "মাদারচোদ", "বোকাচোদা", "বাইনচোদ", "ধোন", "গুদ", "রেন্ডি", "পুটকি", "পোঁদ", "ভোদা", "নুনু",
  "জারজ", "লেওড়া", "ল্যাওড়া", "বাঁড়া", "চুতিয়া", "মাগীর", "খানকির",
];
// short roots only match a whole word, longer ones anywhere in the name.
const wordOnly = new Set(["fag", "cum", "bal", "baal", "gud", "dhon", "magi", "laura", "rape", "fuk", "fck",
  "tits", "boob", "dick", "cock", "chod", "hoe", "anal", "sex", "coon", "spic", "paki", "kys", "pod", "nunu", "voda", "nude",
  "বাল", "গুদ", "ধোন", "চুদ", "চোদ", "নুনু"]);

const leet = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g", "@": "a", $: "s", "!": "i" };

// bangla spellings vary: decompose, drop the nukta, chandrabindu, hasanta and
// anusvara, and fold long vowels onto short ones before matching.
const bnFold = { "\u09C0": "\u09BF", "\u09C2": "\u09C1", "\u0988": "\u0987", "\u098A": "\u0989", "\u09CE": "\u09A4" };

function fold(text) {
  return text.toLowerCase().normalize("NFD").replace(/[\u09BC\u0981\u09CD\u0982]/g, "")
    .replace(/[\u09C0\u09C2\u0988\u098A\u09CE]/g, c => bnFold[c])
    .replace(/[01345789@$!]/g, c => leet[c] ?? c)
    // collapse doubled letters so "fuuuck" and "shiiit" fold to a known root.
    .replace(/([a-z])\1+/g, "$1");
}

// tidy whitespace and compose bengali marks so equal names compare equal.
export function normalizeName(input) {
  if (typeof input !== "string") return "";
  return input.normalize("NFC").replace(/\s+/g, " ").trim();
}

// returns { ok: true, name } or { ok: false, reason } where reason is one of
// type, short, long, chars, marks, reserved or blocked.
export function checkName(input) {
  if (typeof input !== "string") return { ok: false, reason: "type" };
  const name = normalizeName(input);
  const length = [...name].length;
  if (length < nameMin) return { ok: false, reason: "short" };
  if (length > nameMax) return { ok: false, reason: "long" };
  if (!allowed.test(name)) return { ok: false, reason: "chars" };
  // at least one letter or digit, never only punctuation.
  if (!/[A-Za-z0-9অ-হৎড়-য়০-৯]/.test(name)) return { ok: false, reason: "chars" };
  if (/[ _.\-]{2,}/.test(name)) return { ok: false, reason: "chars" };
  // a real syllable carries at most a few marks. a long run is a rendering exploit.
  let run = 0;
  for (const c of name) {
    run = bengaliMark.test(c) ? run + 1 : 0;
    if (run > 3) return { ok: false, reason: "marks" };
  }
  const plain = fold(name);
  const squashed = plain.replace(/[ _.\-]/g, "");
  if (reserved.includes(squashed)) return { ok: false, reason: "reserved" };
  const words = plain.split(/[ _.\-]+/);
  for (const word of blocked) {
    const root = fold(word);
    if (wordOnly.has(word) ? words.includes(root) || squashed === root : squashed.includes(root)) {
      return { ok: false, reason: "blocked" };
    }
  }
  return { ok: true, name };
}

// bilingual messages for the name picker.
export const nameProblems = {
  type: ["Enter a driver name.", "একটি নাম লিখুন।"],
  short: [`Use at least ${nameMin} characters.`, `কমপক্ষে ${nameMin}টি অক্ষর।`],
  long: [`Use at most ${nameMax} characters.`, `সর্বোচ্চ ${nameMax}টি অক্ষর।`],
  chars: ["Use letters, numbers, spaces, - _ or . only.", "শুধু অক্ষর, সংখ্যা, স্পেস, - _ বা ."],
  marks: ["That name doesn't display cleanly.", "নামটি ঠিকমতো দেখা যায় না।"],
  reserved: ["That name is reserved.", "এই নামটি সংরক্ষিত।"],
  blocked: ["Please choose a different name.", "অন্য একটি নাম বেছে নিন।"],
};
