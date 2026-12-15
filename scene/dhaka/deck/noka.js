// the noka at the ghats of hatirjheel, gulshan lake, banani lake and the
// buriganga. walk up to a ghat and press E (or B, or the Transit button) to
// talk to the majhi: pick a boat, row it yourself or let him row you to
// another ghat, and haggle over the hire. the physics is noka-physics.js, the
// bargain noka-rental.js and the boats noka-model.js; this file joins them to
// the street, the dom, the camera and the wallet. from the boat, V takes the
// glass-bottomed dive to the lakebed (underwater.js, loaded only then).
import { journey } from "./drive-controls.js";
import { WATER, NOKA_DT, VARIANTS, majhi, nokaSpeed, nokaState, planCourse, stepNoka, hullBlocked, HEADROOM } from "./noka-physics.js";
import { ghats, nearestGhat, nokaWaters, waterAt } from "./noka-water.js";
import { parseWaterPose } from "./water-physics.js";
import { canHire, ghatOffered, hireTakesE } from "./noka-keys.js";
import { MODES, createRental, lines, majhiFor, payRental } from "./noka-rental.js";
import { ACCENTS, createNokaKit } from "./noka-model.js";
import { jetties } from "./water-routes.js";
import { kerbArrival } from "./water-network.js";
import { sharedWallet, taka, takaBn } from "./wallet.js";
import { unit } from "./fares.js";

// how close to a ghat you must be, on foot or stopped, to hire a boat.
export const GHAT_REACH = 60;
// how close to a berth, and how slow, a boat must be to come alongside.
const DOCK = 16;
const DOCK_SPEED = 1.8;
// the least water, by the shared query, to lower the bell or dive to the bed.
export const DIVE_DEPTH = 1.8;
const SPEEDS = [1, 4, 8];
const ROW_VIEWS = ["Stern", "Bow", "High", "Orbit"];
const RIDE_VIEWS = ["Seat", "Follow", "Orbit"];
const VIEW_BN = { Stern: "পেছন", Bow: "গলুই", High: "উপর", Orbit: "চারপাশ", Seat: "আসন", Follow: "পেছনে" };
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const say = (l) => `<q>${escape(l.en)}</q><q lang="bn">${escape(l.bn)}</q>`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export const nokaIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M2 12.5c3 2.6 7 3.4 10 3.4s7-.8 10-3.4c-1 3-4.2 5.5-10 5.5S3 15.5 2 12.5z"/><path d="M8 13.6c0-3.4 1.8-5.4 4-5.4s4 2 4 5.4"/><path d="M17 5l-3.5 11"/></svg>';

// where a ghat or a taxi jetty lets you ashore: its berth on the water and
// its landing on the street.
const docks = [
  ...ghats.map((g) => ({ id: "ghat:" + g.id, name: g.name, bn: g.bn, berth: g.berth, landing: g.landing })),
  ...jetties.map((j) => ({ id: "jetty:" + j.id, name: j.name, bn: j.bn, berth: j.berth, landing: j.landing })),
];

export function createNoka({ view, world, scene, district, controls }) {
  const { signal, focus, schedule, clock, sound, home, rig } = controls;
  const wallet = sharedWallet();
  const waters = nokaWaters();
  const kit = createNokaKit();
  const ghatWalks = kit.landings(ghats);
  scene.add(ghatWalks);
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("noka.css", import.meta.url).href;
  view.append(css);

  // ------------------------------------------------------------------ dom
  const ui = document.createElement("div");
  ui.className = "dhaka-noka";
  ui.innerHTML = `
    <button type="button" class="noka-call" hidden></button>
    <section class="noka-talk" role="dialog" aria-label="Hire a noka" hidden>
      <header><strong class="noka-majhi"></strong><button type="button" class="noka-close" aria-label="Walk away">×</button></header>
      <p class="noka-line"></p>
      <div class="noka-body"></div>
    </section>
    <section class="noka-ride noka-hud" aria-label="Noka" hidden>
      <p class="noka-status" aria-live="polite"></p>
      <p class="noka-hint"></p>
      <div class="noka-controls">
        <button type="button" data-noka="view"></button>
        <button type="button" data-noka="speed" hidden></button>
        <button type="button" data-noka="dive">Dive · V <span lang="bn">ডুব</span></button>
        <button type="button" data-noka="dock" class="go">Dock · Enter</button>
        <button type="button" data-noka="street">Street · Esc</button>
      </div>
    </section>
    <p class="noka-bubble" hidden></p>`;
  view.append(ui);
  const $ = (s) => ui.querySelector(s);
  const call = $(".noka-call"),
    talkBox = $(".noka-talk"),
    hud = $(".noka-hud"),
    bubble = $(".noka-bubble");

  // ---------------------------------------------------------------- state
  let phase = "idle", // idle, talk, row, ride, dive
    near = null, // the ghat within reach
    ghat = null, // the ghat we hired at
    talk = null,
    variant = "oars",
    mode = "self",
    dest = null, // { dock, course } for a ride
    boat = null, // the physics state
    model = null,
    course = null,
    arrived = 0,
    lastPose = null,
    parking = false,
    accumulator = 0,
    clockTime = 0,
    speedIndex = 0,
    viewIndex = 0,
    angle = 0,
    tilt = 0,
    bubbleUntil = 0,
    nextChat = 0,
    dive = null,
    diving = false,
    swimDive = false, // the dive began from a swimmer, not a boat
    swimmer = null, // where the swimmer went down
    bumps = 0,
    lastHour = 15,
    seed = 0;
  const keys = new Set();
  const moored = new Map();

  function setBubble(line, seconds = 5) {
    bubble.innerHTML = say(line);
    bubble.hidden = false;
    bubbleUntil = clockTime + seconds;
  }

  // ------------------------------------------------------------ hiring
  function rentFor(where) {
    if (!where || phase !== "idle" || world.dataset.flight === "true" || !ghatOffered(lastPose)) return;
    ghat = where;
    phase = "talk";
    seed = Math.floor(performance.now() / 60000);
    world.dataset.noka = "talk";
    choose();
    talkBox.hidden = false;
    call.hidden = true;
    schedule();
  }
  function majhiName() {
    const m = majhiFor(ghat);
    return `${escape(m.name)} <span lang="bn">${escape(m.nameBn)}</span> · ${escape(ghat.name)} <span lang="bn">${escape(ghat.bn)}</span>`;
  }
  // step one: which boat, and who rows.
  function choose() {
    $(".noka-majhi").innerHTML = majhiName();
    $(".noka-line").innerHTML = say(lines.hail) + say(lines.offer);
    talkBox.dataset.step = "choose";
    $(".noka-body").innerHTML = `
      <p class="noka-ask">Which boat? <span lang="bn">কোন নৌকা?</span></p>
      <div class="noka-variants" role="radiogroup" aria-label="Boat">${Object.entries(VARIANTS)
        .map(([key, v]) => `<button type="button" role="radio" aria-checked="${key === variant}" data-variant="${key}">${escape(v.en)} <span lang="bn">${escape(v.bn)}</span></button>`)
        .join("")}</div>
      <div class="noka-actions">
        <button type="button" class="go" data-mode="self">${MODES.self.en} · <span lang="bn">${MODES.self.bn}</span></button>
        <button type="button" data-mode="ride">${MODES.ride.en} · <span lang="bn">${MODES.ride.bn}</span></button>
        <button type="button" data-talk="walk">Walk away</button>
      </div>`;
  }
  // the places the majhi will row to on this water, nearest first.
  function places() {
    const list = [];
    for (const g of ghats) {
      if (g === ghat) continue;
      const c = planCourse(waters, ghat.berth, g.berth, variant);
      if (c) list.push({ dock: docks.find((d) => d.id === "ghat:" + g.id), course: c });
    }
    // a lake with one ghat: a round trip to its far shore and back.
    if (!list.length) {
      const k = waters.areaAt(...ghat.berth);
      const box = waters.areas[k].box;
      let far = null;
      for (let x = box[0]; x <= box[2]; x += 20)
        for (let z = box[1]; z <= box[3]; z += 20) {
          const d = Math.hypot(x - ghat.berth[0], z - ghat.berth[1]);
          if (d > 500 || (far && d < far.d) || waters.areaAt(x, z) !== k || waters.shore(k, x, z) < 12) continue;
          far = { d, at: [x, z] };
        }
      const out = far && planCourse(waters, ghat.berth, far.at, variant);
      const back = out && planCourse(waters, far.at, ghat.berth, variant);
      if (back) {
        const points = [...out.points, ...back.points.slice(1)];
        list.push({ dock: docks.find((d) => d.id === "ghat:" + ghat.id), round: true, course: { points, length: out.length + back.length } });
      }
    }
    return list.sort((a, b) => a.course.length - b.course.length);
  }
  function pickPlace() {
    const list = places();
    talkBox.dataset.step = "where";
    talkBox._list = list;
    $(".noka-line").innerHTML = say({ en: "Kon ghat-e jaben?", bn: "কোন ঘাটে যাবেন?" });
    $(".noka-body").innerHTML = list.length
      ? `<ul class="noka-places">${list
          .map((p, i) => `<li><button type="button" data-place="${i}"><b>${p.round ? "Round the lake" : escape(p.dock.name)}</b> <span lang="bn">${p.round ? "লেক ঘুরে" : escape(p.dock.bn)}</span><small>${(p.course.length / 1000).toFixed(1)} km</small></button></li>`)
          .join("")}</ul>`
      : `${say(lines.noCourse)}<div class="noka-actions"><button type="button" data-talk="back">Back</button></div>`;
  }
  function haggle() {
    talk = createRental({ ghat, variant, mode, metres: dest?.course.length ?? 0, seed });
    show();
  }
  function show() {
    const what = `${escape(VARIANTS[variant].en)} · ${mode === "self" ? "an hour to row yourself" : "to " + escape(dest.round ? "the far shore and back" : dest.dock.name)}`;
    $(".noka-line").innerHTML = say(talk.line);
    talkBox.dataset.step = talk.state === "open" ? "haggle" : talk.state;
    if (talk.state === "open") {
      $(".noka-body").innerHTML = `<p class="noka-dest">${what}</p><p class="noka-price"><b>${taka(talk.ask)}</b> <span lang="bn">${takaBn(talk.ask)}</span></p>
        <div class="noka-actions">
          <button type="button" data-talk="less">Offer less</button>
          <button type="button" data-talk="split">Split the difference</button>
          <button type="button" class="go" data-talk="accept">Accept ${taka(talk.ask)}</button>
          <button type="button" data-talk="walk">Walk away</button>
        </div>
        <form class="noka-offer"><label>Your offer ৳ <input type="number" inputmode="numeric" min="0" step="10" value="${Math.round((talk.offered ?? talk.ask * 0.7) / 10) * 10}"></label><button type="submit">Offer</button></form>
        <p class="noka-wallet">Wallet ${taka(wallet.balance)}</p>`;
    } else if (talk.state === "deal") {
      if (!payRental(wallet, talk, ghat)) {
        $(".noka-line").innerHTML = say(lines.broke);
        talkBox.dataset.step = "broke";
        $(".noka-body").innerHTML = `<p class="noka-wallet">Wallet ${taka(wallet.balance)}</p><div class="noka-actions"><button type="button" data-talk="walk">OK</button></div>`;
        return;
      }
      ui.dataset.paid = String(talk.price);
      $(".noka-body").innerHTML = `<p class="noka-dest">${what}</p><p class="noka-price"><b>${taka(talk.price)}</b> <span lang="bn">${takaBn(talk.price)}</span> · paid</p>`;
      setTimeout(() => talk?.state === "deal" && phase === "talk" && board(), 900);
    } else $(".noka-body").innerHTML = `<div class="noka-actions"><button type="button" data-talk="walk">OK</button></div>`;
  }
  function walkAway() {
    if (phase !== "talk") return;
    talk?.walk?.();
    talkBox.hidden = true;
    talk = dest = null;
    phase = "idle";
    delete world.dataset.noka;
    focus();
    schedule();
  }

  // ------------------------------------------------------------- boarding
  function board() {
    talkBox.hidden = true;
    if (!lastPose) return;
    home();
    rig.park(lastPose);
    // a car is left at the kerb by the ghat, never on the bank or the walk.
    if (!lastPose.walking) {
      journey("walk", ...kerbArrival({ landing: ghat.landing }, district.roads));
      parking = true;
    }
    clock.close();
    sound.leaveStreet();
    sound.activate({ ...lastPose, speed: 0, rpm: 900, slip: 0, impact: 0, throttle: 0, walking: true });
    boat = nokaState(ghat.berth[0], ghat.berth[1], ghat.heading[0], ghat.heading[1]);
    // the boat leaves the berth pointing at open water.
    if (mode === "ride" && dest) {
      const [tx, tz] = dest.course.points[1];
      if ((tx - boat.x) * boat.hx + (tz - boat.z) * boat.hz < 0) {
        boat.hx = -boat.hx;
        boat.hz = -boat.hz;
      }
      course = { points: dest.course.points.map((p) => [...p]) };
    }
    model?.dispose();
    const accent = ACCENTS[Math.floor(unit(majhiFor(ghat).id, 5) * ACCENTS.length)];
    model = kit.create(variant, accent, mode === "self" ? { rower: "player" } : { rower: "majhi", passenger: true });
    scene.add(model.group);
    phase = mode === "self" ? "row" : "ride";
    world.dataset.transit = "noka";
    world.dataset.noka = phase;
    viewIndex = speedIndex = 0;
    angle = tilt = 0;
    accumulator = 0;
    arrived = 0;
    nextChat = clockTime + 18;
    hud.hidden = false;
    setBubble(talk.line, 4);
    talk = null;
    redraw(true);
    focus();
    schedule();
  }
  // back to the street where you came from, as the water taxi does.
  function leave() {
    if (phase === "idle") return;
    if (phase === "dive") surface();
    if (phase === "talk") return walkAway();
    phase = "idle";
    hud.hidden = true;
    talkBox.hidden = true;
    model?.dispose();
    model = null;
    boat = course = dest = null;
    keys.clear();
    delete world.dataset.transit;
    delete world.dataset.noka;
    delete view.dataset.nokaPose;
    delete view.dataset.nokaUnder;
    clock.close();
    rig.reset();
    rig.setMode("chase");
    if (lastPose) sound.update(lastPose);
    focus();
    schedule();
  }
  // step ashore at a berth: on foot at the kerb of its nearest street.
  function ashore(dock) {
    leave();
    const [x, z, heading] = kerbArrival({ landing: dock.landing }, district.roads);
    journey("walk", x, z, heading);
    ui.dataset.ashore = dock.id;
    focus();
    schedule();
  }
  function dockNear() {
    if (!boat || nokaSpeed(boat) > DOCK_SPEED) return null;
    let best = null,
      d = DOCK;
    for (const k of docks) {
      const e = Math.hypot(k.berth[0] - boat.x, k.berth[1] - boat.z);
      if (e < d) {
        d = e;
        best = k;
      }
    }
    return best;
  }
  // a lake, or a park pond, deep enough to lower the bell into.
  // the bell needs room between the surface and the bed: DIVE_DEPTH of water.
  const diveable = (w) => (w.kind === "lake" || w.kind === "pond") && w.depth >= DIVE_DEPTH;
  function canDive() {
    if (!boat || nokaSpeed(boat) > 1.5) return false;
    return diveable(waterAt(boat.x, boat.z));
  }
  // a swimmer who has dived (space, water-effects.js) in deep enough water.
  function swimmerDiving(pose) {
    const w = parseWaterPose(pose?.water);
    if (!w?.swimming || w.dive < 0.5) return false;
    return diveable(waterAt(pose.x, pose.z));
  }

  // ---------------------------------------------------------------- dive
  async function startDive(fromSwim = false) {
    if (diving || (fromSwim ? phase !== "idle" || !swimmerDiving(lastPose) : !canDive())) return;
    diving = true;
    try {
      const { createUnderwater } = await import("./underwater.js");
      if (fromSwim ? phase !== "idle" : phase !== "row" && phase !== "ride") return;
      const at = fromSwim ? { x: lastPose.x, z: lastPose.z, hx: Math.sin(lastPose.heading), hz: -Math.cos(lastPose.heading) } : boat;
      const near = waters.piers.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 80).map((p) => ({ x: p.x - at.x, z: p.z - at.z, r: p.r }));
      const w = waterAt(at.x, at.z);
      const k = waters.areaAt(at.x, at.z);
      dive = createUnderwater({
        view,
        seed: Math.round(at.x * 7 + at.z * 13),
        depth: w.depth,
        heading: Math.atan2(at.hx, at.hz),
        piers: near,
        place: k >= 0 ? waters.areas[k].id : w.kind === "pond" ? "the park pond" : "the lake",
        hour: lastHour,
        wreck: kit.model("oars", "#4d5a48", {}).geometry,
        swim: fromSwim,
        onSurface: () => surface(),
      });
      swimDive = fromSwim;
      if (fromSwim) {
        swimmer = { x: at.x, z: at.z };
        call.hidden = true;
      }
      phase = "dive";
      world.dataset.noka = "dive";
      hud.hidden = true;
      bubble.hidden = true;
      schedule();
    } finally {
      diving = false;
    }
  }
  function surface() {
    if (phase !== "dive") return;
    dive?.dispose();
    dive = null;
    if (swimDive) {
      // back up beside the swimmer, who has surfaced meanwhile.
      swimDive = false;
      swimmer = null;
      phase = "idle";
      delete world.dataset.noka;
      focus();
      schedule();
      return;
    }
    phase = mode === "self" ? "row" : "ride";
    world.dataset.noka = phase;
    hud.hidden = false;
    redraw(true);
    focus();
    schedule();
  }

  // ------------------------------------------------------------ the hud
  let hudKey = "";
  function redraw(force = false) {
    if (!boat) return;
    const speed = nokaSpeed(boat);
    const under = waters.under(boat.x, boat.z);
    const dock = dockNear();
    const w = waterAt(boat.x, boat.z);
    const views = phase === "ride" ? RIDE_VIEWS : ROW_VIEWS;
    const key = [phase, Math.round(speed * 36), under?.id, dock?.id, viewIndex, speedIndex, canDive(), arrived > 0, Math.round(w.depth * 2)].join("|");
    if (!force && key === hudKey) return;
    hudKey = key;
    const water = waters.areas[waters.areaAt(boat.x, boat.z)]?.id ?? "";
    let status = `${escape(VARIANTS[variant].en)} on ${escape(water)} · ${(speed * 3.6).toFixed(1)} km/h`;
    if (under) status += ` · Under ${escape(under.name)}`;
    if (phase === "ride" && dest) status = `${escape(majhiFor(ghat).name)} rows you to ${escape(dest.round ? "the far shore and back" : dest.dock.name)} · ${status}`;
    $(".noka-status").innerHTML = status;
    let hint = phase === "row" ? "W/S row · A/D turn by one oar" : "";
    if (variant === "pole" && phase === "row" && w.depth > 3) hint = "Too deep to pole here · লগি তলা পায় না";
    if (dock) hint = `Alongside ${escape(dock.name)} · <span lang="bn">${escape(dock.bn)}</span> · Enter to get off`;
    if (phase === "ride" && arrived) hint = `Arrived · Enter to get off`;
    $(".noka-hint").innerHTML = hint;
    $('[data-noka="view"]').innerHTML = `View · ${views[viewIndex]} <span lang="bn">${VIEW_BN[views[viewIndex]]}</span> · C`;
    const fast = $('[data-noka="speed"]');
    fast.hidden = phase !== "ride";
    fast.textContent = "×" + SPEEDS[speedIndex] + " · F";
    $('[data-noka="dive"]').disabled = !canDive();
    $('[data-noka="dock"]').disabled = !dock && !(phase === "ride" && arrived);
    view.dataset.nokaUnder = under?.id ?? "";
  }

  // ---------------------------------------------------------- dom events
  talkBox.addEventListener(
    "click",
    (e) => {
      const v = e.target.closest("[data-variant]");
      if (v) {
        variant = v.dataset.variant;
        for (const b of talkBox.querySelectorAll("[data-variant]")) b.setAttribute("aria-checked", String(b === v));
        return;
      }
      const m = e.target.closest("[data-mode]")?.dataset.mode;
      if (m) {
        mode = m;
        dest = null;
        if (mode === "ride") return pickPlace();
        return haggle();
      }
      const place = e.target.closest("[data-place]");
      if (place) {
        dest = talkBox._list[Number(place.dataset.place)];
        return haggle();
      }
      const act = e.target.closest("[data-talk]")?.dataset.talk;
      if (!act) return;
      if (act === "walk") return walkAway();
      if (act === "back") return choose();
      if (!talk) return;
      if (act === "less") talk.less();
      else if (act === "split") talk.split();
      else if (act === "accept") talk.accept();
      show();
      schedule();
    },
    { signal },
  );
  talkBox.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      const value = Number(talkBox.querySelector("input")?.value);
      if (!talk || !Number.isFinite(value)) return;
      talk.offer(value);
      show();
    },
    { signal },
  );
  $(".noka-close").addEventListener("click", () => walkAway(), { signal });
  call.addEventListener("click", () => (call.dataset.kind === "dive" ? startDive(true) : rentFor(near)), { signal });
  hud.addEventListener("click", (e) => act(e.target.closest("[data-noka]")?.dataset.noka), { signal });
  function act(what) {
    if (!what || (phase !== "row" && phase !== "ride")) return;
    if (what === "view") {
      viewIndex = (viewIndex + 1) % (phase === "ride" ? RIDE_VIEWS : ROW_VIEWS).length;
      angle = tilt = 0;
    } else if (what === "speed") speedIndex = (speedIndex + 1) % SPEEDS.length;
    else if (what === "dive") startDive();
    else if (what === "dock") {
      const dock = dockNear() ?? (phase === "ride" && arrived ? dest.dock : null);
      if (dock) return ashore(dock);
    } else if (what === "street") return leave();
    redraw(true);
    focus();
    schedule();
  }
  const ROW_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const typing = e.target.closest?.("input,textarea,select,[contenteditable]");
      if (phase === "idle") {
        // E is the car's "get out" unless a player on foot stands at a ghat.
        if (e.code === "KeyE" && !e.repeat && hireTakesE({ phase, pose: lastPose, near, typing, flight: world.dataset.flight === "true" })) {
          e.preventDefault();
          e.stopImmediatePropagation();
          rentFor(near);
        }
        // a diving swimmer can go on down to the lakebed.
        if (e.code === "KeyV" && !e.repeat && !typing && swimmerDiving(lastPose)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          startDive(true);
        }
        return;
      }
      if (phase === "talk") {
        if (e.code === "Escape") {
          e.stopImmediatePropagation();
          walkAway();
        }
        return;
      }
      if (phase === "dive") {
        // the dive's own keys; nothing reaches the car.
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!e.repeat && (e.code === "Escape" || e.code === "KeyV" || e.code === "KeyB")) surface();
        else dive?.key(e.code, true);
        return;
      }
      if (typing) return;
      if (e.target.closest?.(".noka-hud button,.tools button,.time-panel") && ["Enter", "Space"].includes(e.code)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (ROW_KEYS.has(e.code)) keys.add(e.code);
      if (e.repeat) return;
      if (e.code === "KeyC") act("view");
      else if (e.code === "KeyF") act("speed");
      else if (e.code === "KeyV") act("dive");
      else if (e.code === "Enter" || e.code === "KeyG") act("dock");
      else if (e.code === "Escape" || e.code === "KeyB") leave();
      else if (e.code === "KeyN") clock.next();
    },
    { signal, capture: true },
  );
  window.addEventListener(
    "keyup",
    (e) => {
      if (phase === "dive") dive?.key(e.code, false);
      if (keys.delete(e.code)) e.stopImmediatePropagation();
    },
    { signal, capture: true },
  );
  window.addEventListener("blur", () => keys.clear(), { signal });
  world.addEventListener(
    "wheel",
    (e) => {
      if (phase === "row" || phase === "ride") {
        tilt = clamp(tilt + e.deltaY * 0.0008, -0.3, 0.9);
        e.preventDefault();
      }
    },
    { passive: false, signal },
  );

  // ------------------------------------------------------------- frame
  function input() {
    if (phase === "ride") {
      const m = majhi(boat, course);
      if (m.arrived && !arrived) {
        arrived = clockTime;
        setBubble(lines.arrive, 5);
      }
      return m.input;
    }
    const forward = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const turn = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    return { forward, turn };
  }
  function wind(t) {
    // a light breeze that veers slowly; the chhoi catches more of it.
    return [0.5 + 0.7 * Math.sin(t * 0.031), 0.6 * Math.cos(t * 0.023)];
  }
  function simulate(dt) {
    const steps = phase === "ride" ? SPEEDS[speedIndex] : 1;
    accumulator = Math.min(accumulator + dt * steps, 0.25 * steps);
    let working = false;
    // the current, the depth and the breeze change slowly: once a frame will do.
    const w = waterAt(boat.x, boat.z);
    const env = { flow: w.wet ? w.flow : [0, 0], wind: wind(clockTime), depth: w.wet ? w.depth : 0 };
    while (accumulator >= NOKA_DT) {
      accumulator -= NOKA_DT;
      const i = input();
      stepNoka(boat, variant, i, env, waters);
      working = i.forward !== 0 || i.turn !== 0;
      if (boat.hit) bumps++;
    }
    return working;
  }
  const look = { x: 0, y: 0, z: 0 };
  function cameraView(camera) {
    const views = phase === "ride" ? RIDE_VIEWS : ROW_VIEWS;
    const v = views[viewIndex];
    const yaw = Math.atan2(boat.hx, boat.hz) + angle;
    const fx = Math.sin(yaw),
      fz = Math.cos(yaw);
    let from;
    if (v === "Bow") {
      from = [boat.x + boat.hx * 3.6, WATER + 1.55 + tilt, boat.z + boat.hz * 3.6];
      Object.assign(look, { x: from[0] + fx * 30, y: WATER + 0.6 - tilt * 12, z: from[2] + fz * 30 });
    } else if (v === "Seat") {
      // under the chhoi or on the middle thwart, looking past the majhi.
      from = [boat.x - boat.hx * 0.9, WATER + 1.25, boat.z - boat.hz * 0.9];
      Object.assign(look, { x: from[0] + fx * 25, y: WATER + 1 - tilt * 10, z: from[2] + fz * 25 });
    } else if (v === "High") {
      from = [boat.x - fx * 16, WATER + 11 + tilt * 8, boat.z - fz * 16];
      Object.assign(look, { x: boat.x + boat.hx * 6, y: WATER, z: boat.z + boat.hz * 6 });
    } else if (v === "Orbit") {
      angle += 0.0035;
      from = [boat.x - fx * 12, WATER + 4 + tilt * 6, boat.z - fz * 12];
      Object.assign(look, { x: boat.x, y: WATER + 0.9, z: boat.z });
    } else {
      // stern or follow: low behind the boat, over the wake.
      const reach = v === "Follow" ? 13 : 9.5;
      from = [boat.x - fx * reach, WATER + 3 + tilt * reach * 0.6, boat.z - fz * reach];
      Object.assign(look, { x: boat.x + boat.hx * 5, y: WATER + 1, z: boat.z + boat.hz * 5 });
    }
    camera.position.set(from[0], Math.max(WATER + 0.7, from[1]), from[2]);
    camera.up.set(0, 1, 0);
    camera.lookAt(look.x, look.y, look.z);
    camera.fov = (v === "Bow" || v === "Seat" ? 68 : 52) + clamp((1.2 - camera.aspect) * 34, 0, 26);
    camera.updateProjectionMatrix();
  }
  // a couple of hired-out nokas tied up at each ghat near the eye.
  function moor(eye) {
    for (const g of ghats) {
      const d = Math.hypot(g.berth[0] - eye.x, g.berth[1] - eye.z);
      const want = d < 600;
      if (!want) {
        for (const m of moored.get(g.id) ?? []) m.dispose();
        moored.delete(g.id);
        continue;
      }
      if (moored.has(g.id)) continue;
      const list = [];
      const accent = ACCENTS[Math.floor(unit(majhiFor(g).id, 5) * ACCENTS.length)];
      for (const [k, v] of [[1, "chhoi"], [-1, "oars"]]) {
        const x = g.berth[0] + g.heading[0] * 10.5 * k,
          z = g.berth[1] + g.heading[1] * 10.5 * k;
        if (hullBlocked(waters, x, z, g.heading[0], g.heading[1], WATER + VARIANTS[v].height + HEADROOM)) continue;
        const m = kit.create(v, accent, {});
        m.update({ x, z, hx: g.heading[0], hz: g.heading[1], speed: 0, clock: k * 2 });
        scene.add(m.group);
        list.push(m);
      }
      moored.set(g.id, list);
    }
  }

  // pose: the walker or the car. returns an eye for the city while afloat.
  function update(pose, dt, camera, hour, busy) {
    lastPose = pose;
    lastHour = hour;
    clockTime += dt;
    if (parking && pose.walking) parking = false;
    if (!bubble.hidden && clockTime > bubbleUntil) bubble.hidden = true;
    moor(boat ?? pose);
    if (phase === "idle" || phase === "talk") {
      const { ghat: g, distance } = nearestGhat(pose.x, pose.z);
      const slow = Math.abs(pose.speed || 0) < 4;
      near = !busy && slow && canHire(pose) && distance < GHAT_REACH ? g : null;
      const deep = phase === "idle" && !busy && swimmerDiving(pose);
      call.hidden = phase !== "idle" || !(near || deep);
      if (phase === "idle" && (near || deep)) {
        const text = deep ? `Explore the lakebed · V <span lang="bn">তলায় দেখুন</span>` : `Hire a noka · E <span lang="bn">নৌকা ভাড়া</span>`;
        call.dataset.kind = deep ? "dive" : "hire";
        if (call.innerHTML !== text) call.innerHTML = text;
      }
      if (phase === "talk" && ghat && Math.hypot(pose.x - ghat.landing[0], pose.z - ghat.landing[1]) > GHAT_REACH * 1.6) walkAway();
      return null;
    }
    if (phase === "dive") return null;
    const working = simulate(dt);
    const speed = nokaSpeed(boat);
    model.update({ x: boat.x, z: boat.z, hx: boat.hx, hz: boat.hz, speed, phase: boat.phase, working, clock: clockTime });
    cameraView(camera);
    redraw();
    view.dataset.nokaPose = [boat.x.toFixed(1), boat.z.toFixed(1), boat.hx.toFixed(3), boat.hz.toFixed(3), speed.toFixed(2), bumps].join(",");
    if (phase === "ride") {
      if (clockTime > nextChat) {
        setBubble(lines.chat[Math.floor(unit(majhiFor(ghat).id, Math.floor(clockTime)) * lines.chat.length)], 5);
        nextChat = clockTime + 30 + 20 * unit(majhiFor(ghat).id, Math.floor(clockTime) + 1);
      }
      if (arrived && clockTime - arrived > 6) ashore(dest.dock);
    }
    const heading = Math.atan2(boat.hx, -boat.hz);
    return { ...pose, x: boat.x, z: boat.z, heading, carX: boat.x, carZ: boat.z, carHeading: heading, speed: 0, walking: true, spectating: true };
  }

  // the dive draws its own world in place of the city's.
  function underground(dt, renderer) {
    if (phase !== "dive" || !dive) return false;
    clockTime += dt;
    dive.render(renderer, dt);
    return true;
  }

  return {
    get active() {
      return phase !== "idle" && phase !== "talk";
    },
    get busy() {
      return phase !== "idle";
    },
    get phase() {
      return phase;
    },
    // the boat's place, for streaming the regional world and the online marker.
    get rider() {
      if (phase === "dive" && swimmer) return { ...lastPose, ...swimmer, speed: 0, walking: true, spectating: true };
      if (!boat || phase === "idle" || phase === "talk") return null;
      return { ...lastPose, x: boat.x, z: boat.z, speed: 0, walking: true, spectating: true };
    },
    // the hired boat and the moored ones, for swimmers who keep clear of
    // boats and for the water's wakes (water-effects.js via transit.boats).
    get boats() {
      const out = [];
      if (boat && model) {
        const wake = Math.min(1, nokaSpeed(boat) / 2.2);
        out.push({ x: boat.x, z: boat.z, y: WATER, dx: boat.hx, dz: boat.hz, wake, length: 9.2 });
      }
      for (const list of moored.values())
        for (const m of list) out.push({ x: m.group.position.x, z: m.group.position.z, y: WATER, dx: Math.sin(m.group.rotation.y), dz: Math.cos(m.group.rotation.y), wake: 0, length: 9.2 });
      return out;
    },
    // the nearest ghat for the transit button.
    nearest(pose) {
      const { ghat: g, distance } = nearestGhat(pose.x, pose.z);
      // a swimmer, or a car in the lake, is offered no ghat.
      return { kind: "noka", ghat: g, distance: ghatOffered(pose) ? distance : Infinity, radius: GHAT_REACH, en: g.name, bn: g.bn };
    },
    rent: (g) => rentFor(g ?? near),
    rentAt(id) {
      const g = ghats.find((x) => x.id === id);
      if (g) rentFor(g);
    },
    update,
    underground,
    close: leave,
    drag(dx, dy) {
      if (phase === "dive") return dive?.drag(dx, dy);
      angle += dx * 0.005;
      tilt = clamp(tilt + dy * 0.003, -0.3, 0.9);
    },
    dispose() {
      dive?.dispose();
      model?.dispose();
      for (const list of moored.values()) for (const m of list) m.dispose();
      ghatWalks.removeFromParent();
      kit.dispose();
      ui.remove();
      css.remove();
    },
  };
}
