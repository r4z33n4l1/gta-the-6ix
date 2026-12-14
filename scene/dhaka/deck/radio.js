// Original stations composed in code (dhaka-radio-stations.js). No streams,
// samples, speech or microphone access, and no real station names.
import { BULLETINS, score, stations } from "./dhaka-radio-stations.js";

const key = "dhaka-drive:audio:1";
export function audioSettings() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {}
  const level = (n, fallback) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
  return {
    enabled: saved?.enabled !== false,
    radio: saved?.radio === true,
    effects: level(saved?.effects, 0.8),
    music: level(saved?.music, 0.55),
    station: Number.isInteger(saved?.station) && stations[saved.station] ? saved.station : 0,
    save() {
      try { localStorage.setItem(key, JSON.stringify(this)); } catch {}
    },
  };
}

export function createRadio(view, signal, settings, enable, horn) {
  const world = view.parentElement;
  const root = document.createElement("div");
  root.className = "car-radio";
  root.innerHTML = `
    <button type="button" class="fm-toggle" aria-label="Car radio" aria-expanded="false" title="Car radio (Shift+O)">
      <span class="fm-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
      <span class="fm-name">Radio</span><span class="fm-title"></span>
    </button>
    <section class="fm-panel" aria-label="Car radio" hidden>
      <header><div class="fm-brand">টং <b>FM</b></div>
        <button type="button" class="fm-power" aria-label="Radio power">⏻</button>
        <button type="button" class="fm-close" aria-label="Close radio">×</button>
      </header>
      <div class="fm-current" aria-live="polite"><div><div class="fm-status"></div><strong></strong></div></div>
      <div class="fm-stations">${stations.map(s => `<button type="button">${s.name}</button>`).join("")}</div>
      ${["music", "effects"].map(name => `<label>${name === "music" ? "Music" : "Effects"}
        <input type="range" min="0" max="100" name="${name}" value="${Math.round(settings[name] * 100)}"><span></span></label>`).join("")}
      <footer>[ &nbsp; ] &nbsp; Switch stations <button type="button" class="fm-horn">Horn <kbd>Z</kbd></button></footer>
    </section>`;
  view.append(root);
  const get = selector => root.querySelector(selector);
  const panel = get(".fm-panel"), toggle = get(".fm-toggle"), channels = [...get(".fm-stations").children];
  let context, gain, stop, current, seated = false, caption = "";
  // the talk station's screen shows a bulletin in bangla and english, changed
  // with each sting. the other stations show their show's title.
  function show(text) {
    caption = text;
    get(".fm-title").textContent = stop ? text : "";
    get(".fm-current strong").textContent = text;
  }
  function onBar(bar) {
    if (current !== 0 || bar % 8) return;
    const [bn, en] = BULLETINS[(bar / 8) % BULLETINS.length];
    show(bn + " · " + en);
  }
  function sync(inCar) {
    seated = inCar;
    const active = context && seated && settings.enabled && settings.radio && settings.music > 0;
    if (stop && (!active || current !== settings.station)) {
      stop();
      stop = null;
    }
    current = settings.station;
    if (active && !stop) {
      caption = stations[current].title;
      stop = score(context, gain, current, onBar);
    }
    if (gain) gain.gain.setTargetAtTime(settings.music ** 2, context.currentTime, 0.03);
    root.classList.toggle("on-air", !!active);
    if (!active) caption = stations[current].title;
    get(".fm-title").textContent = active ? caption : "";
    get(".fm-current strong").textContent = caption;
    get(".fm-status").textContent = active ? "On air" : "Off air";
    get(".fm-power").ariaPressed = String(settings.radio && settings.enabled);
    channels.forEach((button, i) => button.ariaPressed = String(current === i));
  }
  function open(show) {
    if (panel.hidden === !show) return;
    panel.hidden = !show;
    toggle.ariaExpanded = String(show);
    world.focus({ preventScroll: true });
  }
  function tune(i) {
    settings.station = (i + stations.length) % stations.length;
    settings.radio = true;
    enable();
  }
  channels.forEach((button, i) => button.onclick = () => tune(i));
  toggle.onclick = () => open(panel.hidden);
  get(".fm-close").onclick = () => open(false);
  get(".fm-horn").onclick = horn;
  get(".fm-power").onclick = () => {
    settings.radio = !settings.enabled || !settings.radio;
    enable();
  };
  for (const input of root.querySelectorAll("input")) {
    function display() {
      input.nextElementSibling.textContent = input.value + "%";
      input.style.setProperty("--level", input.value + "%");
    }
    display();
    input.oninput = () => {
      settings[input.name] = input.valueAsNumber / 100;
      if (input.name === "music" && settings.music) settings.radio = true;
      display();
      enable();
    };
    input.onkeydown = e => { if (e.code.startsWith("Arrow")) e.stopPropagation(); };
  }
  world.addEventListener("pointerdown", e => {
    if (!panel.hidden && !root.contains(e.target)) open(false);
  }, { signal, capture: true });
  signal.addEventListener("abort", () => {
    stop?.();
    root.remove();
  });
  sync(false);
  return {
    connect(audio, master) {
      context = audio;
      gain = audio.createGain();
      gain.connect(master);
    },
    sync,
    close: () => open(false),
    key(e) {
      if (e.code === "Escape" && !panel.hidden) open(false);
      else if (!toggle.offsetWidth) return false;
      else if (e.code === "KeyO" && e.shiftKey) open(panel.hidden);
      else if (e.code === "KeyZ") horn();
      else if (e.code === "BracketLeft" || e.code === "BracketRight") tune(current + (e.code === "BracketLeft" ? -1 : 1));
      else return false;
      e.preventDefault();
      return true;
    },
  };
}
