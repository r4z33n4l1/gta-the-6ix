// hailing and haggling with a rickshaw-wallah or cng driver. pure rules: the
// same driver id, seed and offers always give the same lines and the same
// price, so a ride can be replayed and tested. no dom here; hail.js shows it.
import { expectedSeconds, modes, quote, unit } from "./fares.js";

const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);
const digits = "০১২৩৪৫৬৭৮৯";
const bn = (n) => String(n).replace(/[0-9]/g, (d) => digits[d]);

// how a driver bargains. markup: the opening ask over a fair fare; floor: the
// least they will take; give: how much of the gap they concede each round;
// rounds: counters before a last price; insult: an offer below this share of
// the floor ends the talk.
export const personalities = {
  friendly: { markup: 1.15, floor: 0.9, give: 0.5, rounds: 2, insult: 0.5 },
  sly: { markup: 1.6, floor: 0.95, give: 0.35, rounds: 3, insult: 0.55 },
  stubborn: { markup: 1.35, floor: 1.05, give: 0.2, rounds: 4, insult: 0.65 },
};
const traits = ["friendly", "sly", "stubborn"];
const names = [
  ["Karim", "করিম"], ["Selim", "সেলিম"], ["Habib", "হাবিব"], ["Mofiz", "মফিজ"], ["Rahim", "রহিম"],
  ["Jalal", "জালাল"], ["Babul", "বাবুল"], ["Shahid", "শহিদ"], ["Kashem", "কাশেম"], ["Nurul", "নুরুল"],
];

export function driverFor(id, kind) {
  const personality = traits[Math.floor(unit(id, 11) * traits.length)];
  const [name, nameBn] = names[Math.floor(unit(id, 12) * names.length)];
  return { id, kind, personality, name, nameBn };
}

// short lines in the way people talk on a dhaka street: never rude.
export const lines = {
  hail: { en: "Mama, jaben?", bn: "মামা, যাবেন?" },
  where: { en: "Jabo. Kothay jaben?", bn: "যাবো। কোথায় যাবেন?" },
  far: { en: "Na mama, eto dur jabo na.", bn: "না মামা, এত দূর যাবো না।" },
  avenue: { en: "Boro rastay rickshaw jay na, mama.", bn: "বড় রাস্তায় রিকশা যায় না, মামা।" },
  night: { en: "Raat hoye geche, garage-e firbo.", bn: "রাত হয়ে গেছে, গ্যারেজে ফিরব।" },
  flood: { en: "Na, oidike pani jomeche. Jabo na.", bn: "না, ওই দিকে পানি জমেছে। যাবো না।" },
  noRoute: { en: "Na, oidike jabo na.", bn: "না, ওই দিকে যাবো না।" },
  broke: { en: "Taka kom? Thik ache, arek din.", bn: "টাকা কম? ঠিক আছে, আরেক দিন।" },
  ask: [
    (p) => ({ en: `${p} taka lagbe, mama.`, bn: `${bn(p)} টাকা লাগবে, মামা।` }),
    (p) => ({ en: `Bhara ${p}. Rasta kharap.`, bn: `ভাড়া ${bn(p)}। রাস্তা খারাপ।` }),
    (p) => ({ en: `${p} diyen, cholen.`, bn: `${bn(p)} দিয়েন, চলেন।` }),
  ],
  counter: [
    (p) => ({ en: `${p}-er niche hobe na.`, bn: `${bn(p)}-এর নিচে হবে না।` }),
    (p) => ({ en: `Accha, ${p} den.`, bn: `আচ্ছা, ${bn(p)} দেন।` }),
    (p) => ({ en: `Jam-e boshe thakbo, ${p} lagbe.`, bn: `জ্যামে বসে থাকব, ${bn(p)} লাগবে।` }),
  ],
  last: (p) => ({ en: `Shesh dam ${p}.`, bn: `শেষ দাম ${bn(p)}।` }),
  deal: (p) => ({ en: `Thik ache, ${p}. Uthen.`, bn: `ঠিক আছে, ${bn(p)}। উঠেন।` }),
  leave: { en: "Eto kom-e hoy na, mama. Jai.", bn: "এত কমে হয় না, মামা। যাই।" },
  walk: { en: "Accha, jan tahole.", bn: "আচ্ছা, যান তাহলে।" },
  chat: [
    { en: "Jam ta dekhsen? Dhaka-r rasta, dhorjo lage.", bn: "জ্যামটা দেখছেন? ঢাকার রাস্তা, ধৈর্য লাগে।" },
    { en: "Brishti ashbe mone hoy.", bn: "বৃষ্টি আসবে মনে হয়।" },
    { en: "Cha khaben? Samne tong ache.", bn: "চা খাবেন? সামনে টং আছে।" },
    { en: "Shokal theke ek-ta bhara-o bhalo pai nai.", bn: "সকাল থেকে একটা ভাড়াও ভালো পাই নাই।" },
    { en: "Shamle boshen, mama.", bn: "সামলে বসেন, মামা।" },
  ],
  arrive: { en: "Eshe gechi, mama.", bn: "এসে গেছি, মামা।" },
};

// a ride a driver will not take, or null. ride: { kind, metres, avenue (the
// destination is on a main road), depth (floodwater at the destination), hour }.
export function refusal({ kind, metres, avenue = false, depth = 0, hour = 15, routed = true }) {
  if (!routed) return lines.noRoute;
  if (kind === "rickshaw") {
    if (hour >= 23 || hour < 5) return lines.night;
    if (metres > 2600) return lines.far;
    if (avenue) return lines.avenue;
  } else {
    if (metres > 9000) return lines.far;
    // a cng's engine sits low; rickshaws pedal through standing water.
    if (depth > 0.5) return lines.flood;
  }
  return null;
}

// the opening ask and the least the driver will take for a ride.
export function price({ driver, metres, rain = false, flood = false, hour = 15, seed = 0 }) {
  const mode = modes[driver.kind];
  const fair = quote(mode, metres, expectedSeconds(mode, metres));
  const p = personalities[driver.personality];
  const night = hour >= 21 || hour < 6;
  const weather = 1 + (rain ? 0.25 : 0) + (flood ? 0.2 : 0) + (night ? 0.3 : 0);
  const mood = 0.95 + 0.1 * unit(seed, driver.id);
  return { fair, ask: round10(fair * p.markup * weather * mood), floor: round10(fair * p.floor * weather) };
}

// one bargain. each call returns the driver's reply line; state says where it
// stands: "open", "deal" (price agreed) or "gone" (they rode off). say holds
// the lines to bargain with: the street's by default, a majhi's at a ghat.
export function createHaggle({ driver, ask, floor, seed = 0, say = lines }) {
  const p = personalities[driver.personality];
  const pick = (list, salt) => list[Math.floor(unit(seed * 31 + driver.id, salt) * list.length)];
  const talk = {
    state: "open",
    ask,
    floor,
    price: null,
    round: 0,
    offered: null,
    line: pick(say.ask, 1)(ask),
    offer,
    less: () => offer(round10(Math.min(talk.offered ?? Infinity, talk.ask) * 0.8)),
    split: () => offer(round10((talk.ask + (talk.offered ?? round10(talk.ask * 0.7))) / 2)),
    accept: () => settle(talk.ask),
    walk() {
      if (talk.state !== "open") return talk.line;
      talk.state = "gone";
      return (talk.line = say.walk);
    },
  };
  function settle(amount) {
    talk.state = "deal";
    talk.price = amount;
    return (talk.line = say.deal(amount));
  }
  function offer(amount) {
    if (talk.state !== "open") return talk.line;
    amount = Math.max(0, Math.round(Number(amount) / 10) * 10);
    if (!Number.isFinite(amount)) return talk.line;
    talk.offered = amount;
    if (amount >= talk.ask) return settle(talk.ask);
    if (amount < talk.floor * p.insult) {
      talk.state = "gone";
      return (talk.line = say.leave);
    }
    talk.round++;
    if (talk.round > p.rounds) {
      if (amount >= talk.floor) return settle(amount);
      talk.state = "gone";
      return (talk.line = say.leave);
    }
    const next = Math.max(talk.floor, round10(talk.ask - (talk.ask - amount) * p.give));
    if (next - amount <= 10) return settle(next);
    talk.ask = next;
    return (talk.line = talk.round === p.rounds ? say.last(next) : pick(say.counter, talk.round + 1)(next));
  }
  return talk;
}

// the share of an agreed fare for a ride cut short.
export const proRata = (fare, done) => Math.min(fare, round10(fare * Math.max(0, Math.min(1, done))));
