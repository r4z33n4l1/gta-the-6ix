// Original, locally synthesized loops. No streams, samples or microphone access.
const stations = [
  { name: "Lake", title: "Last Water Taxi", bpm: 82, root: 50, notes: [12, 19, 14, 15, 22, 19, 17, 14] },
  { name: "Eleven", title: "Crossing Banani", bpm: 110, root: 45, notes: [19, 22, 24, 19, 15, 17, 14, 12] },
  { name: "Rain", title: "Blue Tin Roof", bpm: 67, root: 48, notes: [24, 22, 19, 14, 15, 12, 19, 17] },
];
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

// Schedule ahead in audio time so a slow graphics frame cannot move a beat.
function score(context, output, station) {
  const { bpm, root, notes } = stations[station];
  const beat = 60 / bpm;
  const mix = context.createGain();
  mix.connect(output);
  let step = 0, next = context.currentTime + 0.04;
  function note(pitch, duration, level, wave = "sine", slide = 0) {
    const source = context.createOscillator(), env = context.createGain();
    const hz = 440 * 2 ** ((root + pitch - 69) / 12);
    source.type = wave;
    source.frequency.setValueAtTime(hz, next);
    if (slide) source.frequency.exponentialRampToValueAtTime(hz * slide, next + duration * 0.55);
    env.gain.setValueAtTime(0, next);
    env.gain.linearRampToValueAtTime(level, next + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, next + duration);
    source.connect(env).connect(mix);
    source.start(next);
    source.stop(next + duration + 0.02);
  }
  function fill() {
    if (next < context.currentTime) next = context.currentTime + 0.02;
    while (next < context.currentTime + 0.32) {
      const bar = Math.floor(step / 8), i = step % 8;
      const base = [0, -5, -2, -4][bar % 4];
      if (i === 0 || i === 5) note(base - 12, beat * 2.6, 0.13);
      if (i === 0) {
        note(base + 7, beat * 5, 0.054);
        note(base + 12, beat * 5.4, 0.035);
      }
      if (i === 1 || i === 4 || (i === 7 && bar % 2) || (station === 1 && i === 3))
        note(notes[(bar * 3 + i) % 8], beat * 1.8, 0.065, "triangle");
      if (station !== 2 && i % 4 === 0) note(0, 0.24, 0.18, "sine", 0.26);
      if (station === 1 && i % 2) note(24, 0.12, 0.03, "triangle", 0.55);
      next += beat / 2;
      step = (step + 1) % 64;
    }
  }
  fill();
  const timer = setInterval(fill, 120);
  return () => {
    clearInterval(timer);
    mix.gain.setTargetAtTime(0, context.currentTime, 0.02);
    setTimeout(() => mix.disconnect(), 150);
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
      <header><div class="fm-brand">ঢাকা <b>FM</b></div>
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
  let context, gain, stop, current, seated = false;
  function sync(inCar) {
    seated = inCar;
    const active = context && seated && settings.enabled && settings.radio && settings.music > 0;
    if (stop && (!active || current !== settings.station)) {
      stop();
      stop = null;
    }
    current = settings.station;
    if (active && !stop) stop = score(context, gain, current);
    if (gain) gain.gain.setTargetAtTime(settings.music ** 2, context.currentTime, 0.03);
    root.classList.toggle("on-air", !!active);
    get(".fm-title").textContent = active ? stations[current].title : "";
    get(".fm-current strong").textContent = stations[current].title;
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
