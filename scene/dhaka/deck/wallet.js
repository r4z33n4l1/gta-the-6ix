// the driver's taka wallet: fares, tips and race prizes. it is saved the same
// way as city event progress and the garage, in this browser on this origin,
// so restarting the drive keeps the money. a damaged save starts fresh.
export const WALLET_KEY = "dhaka-drive/v1/wallet";
export const RACE_PRIZE = 500;
// a new wallet starts with pocket money, enough for a first rickshaw or cng.
export const POCKET_MONEY = 500;

const digits = "০১২৩৪৫৬৭৮৯";
// bangladesh groups thousands the south asian way: 1,25,000.
export function grouped(n) {
  const sign = n < 0 ? "-" : "";
  const s = String(Math.abs(Math.round(n)));
  if (s.length <= 3) return sign + s;
  const head = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return sign + head + "," + s.slice(-3);
}
export const bangla = (text) => String(text).replace(/[0-9]/g, (d) => digits[d]);
export const taka = (n) => "৳" + grouped(n);
export const takaBn = (n) => "৳" + bangla(grouped(n));

const blank = () => ({ balance: POCKET_MONEY, fares: 0, tips: 0, prizes: 0, spent: 0, trips: 0, ratings: 0, best: 0, log: [] });
const whole = (n) => Number.isSafeInteger(n) && n >= 0;

export function createWallet(storage = globalThis.localStorage) {
  let state = blank();
  try {
    const saved = JSON.parse(storage?.getItem(WALLET_KEY));
    if (
      saved &&
      ["balance", "fares", "tips", "prizes", "trips", "best"].every((k) => whole(saved[k])) &&
      (saved.spent === undefined || whole(saved.spent)) &&
      typeof saved.ratings === "number" &&
      saved.ratings >= 0 &&
      saved.ratings <= 5 * saved.trips &&
      Array.isArray(saved.log)
    )
      state = { ...blank(), ...saved, log: saved.log.slice(-8) };
  } catch {
    /* no storage, or a damaged save: start a new wallet */
  }
  function save() {
    try {
      storage?.setItem(WALLET_KEY, JSON.stringify(state));
    } catch {
      /* the session still counts */
    }
  }
  function entry(kind, amount, en) {
    state.log.push({ kind, amount, en });
    state.log = state.log.slice(-8);
  }
  return {
    get state() {
      return state;
    },
    get balance() {
      return state.balance;
    },
    get rating() {
      return state.trips ? Math.round((state.ratings / state.trips) * 10) / 10 : 0;
    },
    // a finished ride from fares.js settle().
    ride({ fare, tip, rating }, label) {
      state.balance += fare + tip;
      state.fares += fare;
      state.tips += tip;
      state.trips += 1;
      state.ratings += rating;
      state.best = Math.max(state.best, fare + tip);
      entry("fare", fare + tip, label);
      save();
      return fare + tip;
    },
    // a fare paid as a passenger. returns false, paying nothing, when short.
    canPay: (amount) => whole(amount) && amount <= state.balance,
    pay(amount, label) {
      if (!whole(amount) || amount > state.balance) return false;
      state.balance -= amount;
      state.spent = (state.spent ?? 0) + amount;
      entry("ride", -amount, label);
      save();
      return true;
    },
    // new event stars from the city events career.
    prize(stars, label) {
      if (!(stars > 0)) return 0;
      const amount = stars * RACE_PRIZE;
      state.balance += amount;
      state.prizes += amount;
      entry("race", amount, label);
      save();
      return amount;
    },
  };
}

// the one wallet a page plays with: gameplay's fares and the noka's hires
// share it, so neither overwrites the other's save.
let shared = null;
export function sharedWallet() {
  return (shared ??= createWallet());
}
