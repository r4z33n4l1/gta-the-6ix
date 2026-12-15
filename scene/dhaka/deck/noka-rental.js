// hiring a noka from a majhi at a ghat: rent one to row yourself, or ride
// while he rows you to another ghat. pure rules over haggle.js's bargain, so
// the same ghat, seed and offers always give the same lines and price.
import { createHaggle, personalities } from "./haggle.js";
import { unit } from "./fares.js";
import { VARIANTS } from "./noka-physics.js";

const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);
const digits = "০১২৩৪৫৬৭৮৯";
const bn = (n) => String(n).replace(/[0-9]/g, (d) => digits[d]);

const names = [
  ["Abdul Majhi", "আব্দুল মাঝি"], ["Hanif", "হানিফ"], ["Mokbul", "মকবুল"], ["Sattar", "সাত্তার"],
  ["Rafiq", "রফিক"], ["Joynal", "জয়নাল"], ["Kader", "কাদের"], ["Ershad", "এরশাদ"],
];
const traits = Object.keys(personalities);

// the majhi who keeps the boats at a ghat; the same at every visit.
export function majhiFor(ghat, salt = 0) {
  const id = 500 + [...ghat.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 997 + salt;
  const [name, nameBn] = names[Math.floor(unit(id, 12) * names.length)];
  return { id, kind: "noka", personality: traits[Math.floor(unit(id, 11) * traits.length)], name, nameBn };
}

// a boatman's lines: short, polite, the way people talk at a ghat.
export const lines = {
  hail: { en: "Majhi bhai, nouka paoa jabe?", bn: "মাঝি ভাই, নৌকা পাওয়া যাবে?" },
  offer: { en: "Ashen, uthen. Nije baiben, na ami baibo?", bn: "আসেন, উঠেন। নিজে বাইবেন, না আমি বাইবো?" },
  ask: [
    (p) => ({ en: `${p} taka lagbe, bhai.`, bn: `${bn(p)} টাকা লাগবে, ভাই।` }),
    (p) => ({ en: `Bhara ${p} taka. Nouka notun rong kora.`, bn: `ভাড়া ${bn(p)} টাকা। নৌকা নতুন রং করা।` }),
    (p) => ({ en: `${p} taka diyen, ghurai ani.`, bn: `${bn(p)} টাকা দিয়েন, ঘুরাই আনি।` }),
  ],
  counter: [
    (p) => ({ en: `${p}-er niche pari na, bhai.`, bn: `${bn(p)}-এর নিচে পারি না, ভাই।` }),
    (p) => ({ en: `Accha, ${p} den.`, bn: `আচ্ছা, ${bn(p)} দেন।` }),
    (p) => ({ en: `Batash uthse, ${p} lagbe.`, bn: `বাতাস উঠছে, ${bn(p)} লাগবে।` }),
  ],
  last: (p) => ({ en: `Shesh kotha ${p}.`, bn: `শেষ কথা ${bn(p)}।` }),
  deal: (p) => ({ en: `Thik ache, ${p}. Shabdhane uthen.`, bn: `ঠিক আছে, ${bn(p)}। সাবধানে উঠেন।` }),
  leave: { en: "Eto kome hoy na, bhai. Onno nouka dekhen.", bn: "এত কমে হয় না, ভাই। অন্য নৌকা দেখেন।" },
  walk: { en: "Accha, abar ashben.", bn: "আচ্ছা, আবার আসবেন।" },
  broke: { en: "Taka kom? Thik ache, arek din.", bn: "টাকা কম? ঠিক আছে, আরেক দিন।" },
  noCourse: { en: "Oi ghate ei pani diye jaoa jay na.", bn: "ওই ঘাটে এই পানি দিয়ে যাওয়া যায় না।" },
  chat: [
    { en: "Ei jheel-e ager din-e machh dhortam.", bn: "এই ঝিলে আগের দিনে মাছ ধরতাম।" },
    { en: "Bridge-er niche matha nicha koren.", bn: "ব্রিজের নিচে মাথা নিচা করেন।" },
    { en: "Pani-r niche onek kichu dube ache.", bn: "পানির নিচে অনেক কিছু ডুবে আছে।" },
    { en: "Shondhay batash thanda hoy.", bn: "সন্ধ্যায় বাতাস ঠান্ডা হয়।" },
  ],
  arrive: { en: "Ghat-e eshe gechi, bhai.", bn: "ঘাটে এসে গেছি, ভাই।" },
};

// the two hires: an hour with the boat to yourself, or a ride across.
export const MODES = {
  self: { en: "Row it yourself", bn: "নিজে বাইবেন" },
  ride: { en: "Majhi rows you", bn: "মাঝি বাইবে" },
};
// what each boat adds to the hire.
const EXTRA = { oars: 0, chhoi: 20, pole: 10, motor: 70 };

// the opening ask and the least the majhi takes. metres: the course, for a ride.
export function rentQuote({ ghat, variant, mode, metres = 0, seed = 0 }) {
  if (!VARIANTS[variant]) throw Error("no noka " + variant);
  const majhi = majhiFor(ghat);
  // a new wallet's 500 taka covers any hire with change for the street.
  const fair = mode === "self" ? 100 + EXTRA[variant] : 40 + EXTRA[variant] * 0.6 + metres * 0.08;
  const p = personalities[majhi.personality];
  const mood = 0.95 + 0.1 * unit(seed, majhi.id);
  return { fair: round10(fair), ask: round10(fair * p.markup * mood), floor: round10(fair * p.floor) };
}

// one bargain for one boat: haggle.js's rules with a majhi's lines.
export function createRental({ ghat, variant, mode, metres = 0, seed = 0 }) {
  const quote = rentQuote({ ghat, variant, mode, metres, seed });
  const talk = createHaggle({ driver: majhiFor(ghat), ask: quote.ask, floor: quote.floor, seed, say: lines });
  talk.variant = variant;
  talk.mode = mode;
  talk.paid = false;
  return talk;
}

// pay the agreed hire up front, once. false when short or not yet agreed.
export function payRental(wallet, talk, ghat) {
  if (talk.state !== "deal" || talk.paid || !wallet.canPay(talk.price)) return false;
  const what = talk.mode === "self" ? "Noka hire" : "Noka ride";
  if (!wallet.pay(talk.price, `${what} at ${ghat.name}`)) return false;
  talk.paid = true;
  return true;
}
