// how busy dhaka's streets are drawn. one setting scales street vehicles,
// people and roadside stalls together. phones default to low, laptops to
// normal, and "dhaka" is the full crush for machines with room to spare.
import { mobile } from "./mobile.js";

export const LEVELS = {
  // vehicles: street traffic at the evening peak inside the spawn ring.
  // people: ambient walkers, groups and crossers drawn by the crowd layer.
  // stalls: tea stalls, carts and rickshaw ranks per 100 m of kerb.
  // radius: how far the crowd and stalls are simulated and drawn, in metres.
  low: { label: "Low", vehicles: 72, people: 150, stalls: 0.5, radius: 75 },
  normal: { label: "Normal", vehicles: 128, people: 320, stalls: 1, radius: 105 },
  dhaka: { label: "Dhaka", vehicles: 184, people: 540, stalls: 1.4, radius: 125 },
};
export const ORDER = ["low", "normal", "dhaka"];
// instanced buffers are sized once for the busiest level, so switching never
// rebuilds a mesh. extra capacity is only matrix memory, never draw work.
export const MAX = {
  vehicles: Math.max(...ORDER.map((k) => LEVELS[k].vehicles)),
  people: Math.max(...ORDER.map((k) => LEVELS[k].people)),
};

const KEY = "dhaka-street-density";
export const defaultLevel = (phone = mobile) => (phone ? "low" : "normal");

function stored() {
  try {
    const value = globalThis.localStorage?.getItem(KEY);
    return ORDER.includes(value) ? value : null;
  } catch {
    return null;
  }
}

let current = stored() ?? defaultLevel();
// a lighter level the frame-rate governor may impose for this session. it is
// never saved, and the player's next choice in the pause menu clears it.
let ceiling = null;
const effective = () => (ceiling && ORDER.indexOf(ceiling) < ORDER.indexOf(current) ? ceiling : current);
const listeners = new Set();

export const density = {
  get level() {
    return current;
  },
  // the level the streets are drawn at now: the setting, or the governor's ceiling.
  get effective() {
    return effective();
  },
  get budget() {
    return LEVELS[effective()];
  },
  // one level lighter than the streets are now; false when already the lightest.
  lighten() {
    const index = ORDER.indexOf(effective());
    if (index <= 0) return false;
    ceiling = ORDER[index - 1];
    return true;
  },
  set(level) {
    if (!ORDER.includes(level)) return;
    ceiling = null;
    if (level === current) return;
    current = level;
    try {
      globalThis.localStorage?.setItem(KEY, level);
    } catch {}
    for (const listener of listeners) listener(level);
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

// the curve dhaka's activity profile peaks at: 1.6 in the evening rush.
const PEAK = 1.6;
// the street target for traffic-flow.js. demand is the hour's traffic
// activity. late night thins to about a quarter of the rush, never empty.
export function trafficTarget(capacity, demand, level = effective()) {
  const share = LEVELS[level].vehicles / MAX.vehicles;
  const hour = Math.max(0.26, Math.min(1, (Number.isFinite(demand) ? demand : 1) / PEAK));
  return Math.round(Math.min(capacity, MAX.vehicles) * share * hour);
}

// how jammed the main roads are right now, 0 free flowing to 1 gridlock.
export function congestion(demand) {
  return Math.max(0, Math.min(1, (demand - 0.9) / (PEAK - 0.9)));
}

// a segmented control for the pause menu. it writes the setting at once:
// traffic thins or fills over the next seconds, crowds on the next frame.
export function densityControl(document = globalThis.document) {
  const group = document.createElement("fieldset");
  group.className = "pause-density";
  group.innerHTML = `<legend>Street density</legend>`;
  const buttons = ORDER.map((level) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.density = level;
    button.textContent = LEVELS[level].label;
    button.onclick = () => density.set(level);
    group.append(button);
    return button;
  });
  const sync = () => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.density === current));
  };
  sync();
  const stop = density.subscribe(sync);
  group.dispose = stop;
  return group;
}
