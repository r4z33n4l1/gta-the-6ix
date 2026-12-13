import { place } from "./location.js";
// all simulation time is in decimal hours. the lighting model uses a summer day.
const storageKey = place.key + "/v1/clock";
const localClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: place.timeZone,
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
const presets = [
  ["Dawn", place.dawnHour ?? 5.75],
  ["Day", 15],
  ["Sunset", place.sunsetHour ?? 20.75],
  ["Night", 23],
];
const wrap = (h) => ((h % 24) + 24) % 24;
export function torontoHour(date) {
  const [hour, minute, second] = localClock.format(date).split(":").map(Number);
  return hour + minute / 60 + second / 3600;
}

export function timeText(hour) {
  const minute = Math.floor(wrap(hour) * 60 + 1e-8) % 1440;
  return String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
}
export function simulationTime(setting, elapsed, now) {
  if (setting.mode === "local") return torontoHour(now);
  return wrap(setting.hour + (setting.mode === "cycle" ? elapsed / 60000 : 0));
}
function readSetting() {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey));
    if (value && Number.isFinite(value.hour) && ["fixed", "cycle", "local"].includes(value.mode))
      return value;
  } catch {
    /* allow private browsing */
  }
  return { mode: "cycle", hour: place.startHour };
}

const day =
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/></svg>';
const night =
  '<svg viewBox="0 0 24 24"><path d="M21 13.7a9 9 0 0 1-10.7-10.7 9.1 9.1 0 1 0 10.7 10.7Z"/></svg>';
export function cityClock(view, { schedule, focus, signal, gameTime }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "daylight";
  button.title = "Time of day (N)";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", "Time of day");
  button.innerHTML = day + night + "<span></span>";
  view.querySelector(".tools").prepend(button);
  const panel = document.createElement("section");
  panel.className = "time-panel";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Time of day");
  panel.innerHTML = `
    <header><strong>Time of day</strong><time></time></header>
    <input type="range" min="0" max="1439" step="1" aria-label="Time in ${place.city}" />
    <div class="time-presets">${presets.map(([name]) => '<button type="button">' + name + "</button>").join("")}</div>
    <div class="clock-modes"><button type="button">Fixed</button><button type="button">Cycle</button><button type="button">${place.city}</button></div>
    <small></small>`;
  view.append(panel);
  const slider = panel.querySelector("input"),
    display = panel.querySelector("time"),
    badge = button.querySelector("span");
  const choices = [...panel.querySelectorAll(".time-presets button")];
  const modes = [...panel.querySelectorAll(".clock-modes button")];
  const names = ["fixed", "cycle", "local"];
  const help = panel.querySelector("small");
  let setting = readSetting(),
    origin = gameTime(),
    hour = simulationTime(setting, 0, Date.now()),
    lastText,
    lastWall = -1,
    wallHour;
  function show(open) {
    panel.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (!open) focus();
    schedule();
  }
  function update(now) {
    if (setting.mode === "local") {
      const wall = Math.floor(Date.now() / 1000);
      if (wall !== lastWall) {
        lastWall = wall;
        const now = wall * 1000;
        wallHour = torontoHour(now);
        const local = new Date(now);
        const utcHour = local.getUTCHours() + local.getUTCMinutes() / 60 + local.getUTCSeconds() / 3600;
        const utcOffset = wrap(wallHour - utcHour + 12) - 12;
        const day = Math.floor((now - Date.UTC(local.getUTCFullYear(), 0, 0)) / 86400000);
        place.solar = { utcOffset, day };
      }
      hour = wallHour;
    } else {
      lastWall = undefined;
      place.solar = undefined;
      hour = simulationTime(setting, Math.max(0, now - origin));
    }
    const text = timeText(hour);
    if (lastText !== text) {
      badge.textContent = display.textContent = text;
      button.classList.toggle("moon", hour < 5.7 || hour >= 21);
      slider.value = String(Math.floor(hour * 60));
      slider.setAttribute("aria-valuetext", text);
      choices.forEach((b, i) =>
        b.setAttribute("aria-pressed", String(setting.mode === "fixed" && text === timeText(presets[i][1]))),
      );
      modes.forEach((b, i) => b.setAttribute("aria-pressed", String(setting.mode === names[i])));
      help.textContent = {
        fixed: "Hold this time while you explore.",
        cycle: "A full day lasts 24 minutes.",
        local: "Follows the local clock in " + place.city + ".",
      }[setting.mode];
      lastText = text;
    }
    return hour;
  }
  function select(mode, value = hour) {
    setting = { mode, hour: value };
    origin = gameTime();
    lastText = null;
    update(origin);
    try {
      localStorage.setItem(storageKey, JSON.stringify(setting));
    } catch {
      /* keep the session setting */
    }
    schedule();
  }
  button.onclick = () => show(panel.hidden);
  choices.forEach((b, i) => (b.onclick = () => select("fixed", presets[i][1])));
  modes.forEach((b, i) => (b.onclick = () => select(names[i])));
  slider.oninput = () => select("fixed", slider.valueAsNumber / 60);
  slider.onkeydown = (e) => {
    if (e.key.startsWith("Arrow")) e.stopPropagation();
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) show(false);
    },
    { signal, capture: true },
  );
  update(origin);
  return {
    update,
    close() {
      if (!panel.hidden) show(false);
    },
    next() {
      const next = presets.find(([, h]) => h > hour + 1 / 60) ?? presets[0];
      select("fixed", next[1]);
      show(false);
    },
    get active() {
      return setting.mode !== "fixed";
    },
  };
}
