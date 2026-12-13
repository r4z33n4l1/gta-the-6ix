import { place } from "./location.js";
import { setRoadWeather } from "./drive-controls.js";
import { monsoon, monsoonCity } from "./monsoon.js";

const forecast = (latitude, longitude) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${latitude.toFixed(2)}&longitude=${longitude.toFixed(2)}&current=temperature_2m,weather_code,snowfall&timeformat=unixtime`;
const settingsKey = place.key + "/v1/conditions";
// dhaka has no snow and no live feed: its weather is local and offline.
const seasonal = monsoonCity(place);
const presets = seasonal ? ["clear", "overcast", "rain"] : ["clear", "overcast", "rain", "snow", "live"];
const title = (s) => s[0].toUpperCase() + s.slice(1);
export function conditionsAt(current, now = Date.now()) {
  if (
    !current ||
    !Number.isFinite(current.time) ||
    Math.abs(current.time * 1000 - now) > 2700000 ||
    !Number.isFinite(current.weather_code) ||
    !Number.isFinite(current.temperature_2m)
  )
    return null;
  const code = current.weather_code;
  if (current.snowfall > 0 || [71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if (code >= 51) return "rain";
  return code >= 3 ? "overcast" : "clear";
}

export function cityConditions(view, { schedule, signal }) {
  const panel = view.querySelector(".time-panel");
  const menu = document.createElement("section");
  menu.className = "conditions";
  menu.innerHTML = `
 <div><b>Weather</b><span class="reading"></span></div>
 <div class="sky-presets">${presets.map((p) => '<button type="button" data-sky="' + p + '">' + title(p) + "</button>").join("")}</div>
 <small class="forecast"></small>
 <div class="air-toggle"><button type="button" aria-pressed="false">Live aircraft</button><span>Simulated</span></div>
 <small class="credits">Data from <a target="_blank" rel="noopener" href="https://open-meteo.com/">Open-Meteo</a> and <a target="_blank" rel="noopener" href="https://www.adsb.lol/">adsb.lol</a> · <a target="_blank" rel="noopener" href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a></small>`;
  panel.append(menu);
  const monsoonRow = document.createElement("div");
  if (seasonal) {
    // reuse the toggle row styling so the switch matches the panel without new css.
    monsoonRow.className = "air-toggle monsoon-toggle";
    monsoonRow.innerHTML = `<button type="button" aria-pressed="false">Monsoon</button><span>Dry season</span>`;
    menu.querySelector(".sky-presets").after(monsoonRow);
    // no forecast service is called here, so only the aircraft feed keeps a credit.
    const credits = menu.querySelector(".credits");
    const [, aircraft, licence] = credits.querySelectorAll("a");
    if (place.flight) credits.replaceChildren("Data from ", aircraft, " · ", licence);
    else credits.hidden = true;
  }
  if (!place.flight) {
    menu.querySelector(".air-toggle:not(.monsoon-toggle)").hidden = true;
    if (!seasonal) menu.querySelector(".credits").replaceChildren("Data from ", menu.querySelector(".credits a"));
  }
  const el = (s) => menu.querySelector(s);
  const airButton = el(".air-toggle:not(.monsoon-toggle) button"),
    monsoonButton = monsoonRow.querySelector("button"),
    monsoonNote = monsoonRow.querySelector("span"),
    reading = el(".reading"),
    note = el(".forecast"),
    buttons = menu.querySelectorAll("[data-sky]");
  let option = "clear",
    kind = "clear",
    planes = false,
    pending,
    timer,
    started = false,
    lastSync = 0;
  try {
    const value = JSON.parse(localStorage.getItem(settingsKey));
    if (presets.includes(value?.option)) option = value.option;
    planes = place.flight && value?.planes === true;
    monsoon.on = seasonal && value?.monsoon === true;
  } catch {
    /* defaults */
  }
  function save() {
    try {
      localStorage.setItem(
        settingsKey,
        JSON.stringify(seasonal ? { option, planes, monsoon: monsoon.on } : { option, planes }),
      );
    } catch {
      /* session only */
    }
  }
  function apply(next, message, temperature) {
    kind = next;
    view.dataset.weather = kind;
    const name = seasonal && monsoon.on ? "Monsoon" : title(kind);
    if (seasonal) view.dataset.monsoon = String(monsoon.on);
    reading.textContent = temperature == null ? name : Math.round(temperature) + " °C · " + name;
    note.textContent = message;
    note.hidden = !message;
    const badge = view.querySelector(".daylight");
    badge.title = "Time and weather · " + name + " (N)";
    badge.setAttribute("aria-label", "Time and weather");
    if (started) setRoadWeather(kind);
    schedule();
  }
  let station = { x: 0, z: 0, name: place.city };
  async function sync() {
    clearTimeout(timer);
    if (signal.aborted || option !== "live" || document.hidden || pending) return;
    const req = (pending = new AbortController());
    const timeout = setTimeout(() => req.abort(), 8500);
    lastSync = Date.now();
    try {
      const lat = place.latitude - station.x / 111100;
      const lon = place.longitude - station.z / (111100 * Math.cos((place.latitude * Math.PI) / 180));
      const response = await fetch(forecast(lat, lon), {
        signal: req.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw Error();
      const { current } = await response.json();
      const next = conditionsAt(current);
      if (!next) throw Error();
      if (pending !== req) return;
      const time = new Date(current.time * 1000).toLocaleTimeString("en-CA", {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: place.timeZone,
      });
      apply(next, station.name + " · " + time + " local · updates every 15 min", current.temperature_2m);
    } catch {
      if (pending === req) apply(kind, "Feed unavailable. Using " + kind + " until the next update.");
    } finally {
      clearTimeout(timeout);
      if (pending === req) {
        pending = null;
        timer = setTimeout(sync, 900000);
      }
    }
  }
  function cancel() {
    clearTimeout(timer);
    pending?.abort();
    pending = null;
  }
  function choose(name) {
    cancel();
    option = name;
    for (const b of buttons)
      b.setAttribute("aria-pressed", String(!monsoon.on && b.dataset.sky === option));
    if (seasonal) {
      monsoonButton.setAttribute("aria-pressed", String(monsoon.on));
      monsoonNote.textContent = monsoon.on ? "Downpour" : "Dry season";
    }
    if (monsoon.on)
      apply("rain", "Monsoon downpour · standing water and less grip in corners");
    else if (option === "live") {
      apply(kind, "Checking " + place.city + " weather…");
      if (started) sync();
    } else
      apply(
        option,
        { snow: "Packed snow · longer braking and less grip", rain: "Wet roads · less grip in corners" }[
          option
        ],
      );
  }
  function notify(s) {
    el(".air-toggle span").textContent = s;
  }
  function air() {
    airButton.setAttribute("aria-pressed", String(planes));
    notify(planes ? "Fly to connect" : "Simulated");
    schedule();
  }
  for (const b of buttons)
    b.onclick = () => {
      // picking a sky ends the monsoon so the choice shows at once.
      monsoon.on = false;
      choose(b.dataset.sky);
      save();
    };
  if (seasonal)
    monsoonButton.onclick = () => {
      monsoon.on = !monsoon.on;
      choose(option);
      save();
    };
  airButton.onclick = () => {
    planes = !planes;
    air();
    save();
  };
  signal.addEventListener("abort", cancel, { once: true });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (started && !document.hidden && option === "live" && Date.now() - lastSync >= 900000) sync();
    },
    { signal },
  );
  choose(option);
  air();
  return {
    start() {
      started = true;
      choose(option);
    },
    notify,
    observe(p, places) {
      if (
        option !== "live" ||
        pending ||
        Date.now() - lastSync < 60000 ||
        Math.hypot(p.x - station.x, p.z - station.z) < 12000
      )
        return;
      let distance = Infinity;
      for (const [name, x, z] of places) {
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < distance) {
          distance = d;
          station = { x: p.x, z: p.z, name };
        }
      }
      sync();
    },
    get kind() {
      return kind;
    },
    get monsoon() {
      return monsoon.on;
    },
    get planes() {
      return planes;
    },
  };
}
