// dhaka gameplay on top of the shared drive: ride-hail and rickshaw fares,
// a taka wallet, monsoon waterlogging, hartal and vip closures and a police
// checkpoint. the rules live in pure modules (fares.js, dhaka-hazards.js,
// wallet.js); this file connects them to the pose, the dom and the scene.
// city.js calls the returned update() once per frame.
import * as T from "./three.js";
import { setHazards } from "./drive-controls.js";
import { monsoon } from "./monsoon.js";
import { streetGraph } from "./routes.js";
import { surfaceHeight } from "./spatial.js";
import { roadClass } from "./street.js";
import { chooseOffer, clock, createTrip, modeFor, modes, roadIndex } from "./fares.js";
import { checkpoint, closures, createCheckpoint, floodClock, openRoads, plan } from "./dhaka-hazards.js";
import { bangla, sharedWallet, takaBn, taka } from "./wallet.js";
import { createHail } from "./hail.js";
import { mountWater } from "./water-effects.js";

const TICKS = 60;
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);

export function mountGameplay({ view, scene, district, races, signal, schedule, focus }) {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("gameplay.css", import.meta.url).href;
  view.append(css);

  const wallet = sharedWallet();
  // lakes, swimming, splashes and swimmers (water-effects.js).
  const water = mountWater({ view, scene, signal });
  const directions = races.directions;
  const lengths = new Map();
  const route = (a, b) => {
    const key = a.join() + ">" + b.join();
    if (!lengths.has(key)) {
      const r = directions(a, b);
      lengths.set(key, r && { length: r.length, points: r.points });
    }
    return lengths.get(key);
  };
  const ground = surfaceHeight(scene);
  const onRoad = roadIndex(district.roads, (r) => roadClass(r.width, r.one) === "main");

  // ------------------------------------------------------------------ dom
  const hud = document.createElement("div");
  hud.className = "dhaka-play";
  hud.innerHTML = `
    <div class="dhaka-wallet" role="status" aria-live="polite" title="Wallet: fares, tips and race prizes">
      <span class="label"><span>Wallet</span><span lang="bn">ওয়ালেট</span></span>
      <strong class="amount"></strong><span class="amount-bn" lang="bn" aria-hidden="true"></span>
      <small class="trips"></small>
    </div>
    <section class="dhaka-app" aria-label="Ride app" data-state="offline">
      <header><strong class="app-name"></strong><span class="app-bn" lang="bn"></span>
        <button type="button" class="app-toggle" title="Ride app (U)"></button></header>
      <div class="app-body"></div>
      <div class="app-actions"></div>
    </section>
    <div class="dhaka-alert" role="status" aria-live="polite" hidden><strong></strong><span lang="bn"></span></div>`;
  view.append(hud);
  const $ = (s) => hud.querySelector(s);
  const app = $(".dhaka-app");
  const alertBox = $(".dhaka-alert");
  // how many times the city has mounted this module, for the headless check.
  view.dataset.gameplayMounts = String(Number(view.dataset.gameplayMounts || 0) + 1);

  let online = false,
    offer = null,
    trip = null,
    receipt = null,
    serial = wallet.state.trips,
    vehicle = "sedan",
    alertUntil = 0,
    clockTicks = 0,
    lastTicks = null,
    lastPose = null,
    lastStars = races.state.profile.stars(),
    sent = null,
    detourKey = "",
    searchedAt = null,
    uiKey = "";
  const flood = floodClock();
  // riding as a passenger: hail a cng or rickshaw on foot (hail.js).
  const hail = createHail({
    view, scene, district, races, wallet, signal, schedule, focus, ground, onRoad,
    alert: (...a) => alert(...a),
  });
  const held = new Set();
  const police = createCheckpoint();

  function alert(en, bn, seconds = 6) {
    const box = $(".dhaka-alert");
    box.querySelector("strong").textContent = en;
    box.querySelector("span").textContent = bn;
    box.hidden = false;
    alertUntil = clockTicks + seconds * TICKS;
  }

  let shownWallet = "";
  function showWallet() {
    const key = wallet.balance + "|" + wallet.state.trips;
    if (key === shownWallet) return;
    shownWallet = key;
    $(".amount").textContent = taka(wallet.balance);
    $(".amount-bn").textContent = takaBn(wallet.balance);
    const { trips } = wallet.state;
    $(".trips").textContent = trips ? `${trips} ride${trips === 1 ? "" : "s"} · ★ ${wallet.rating.toFixed(1)}` : "Press U to drive for Shohor";
  }

  function guide(point, name) {
    if (!races.busy) races.navigate(point, name);
  }

  function nextOffer(pose) {
    const mode = modeFor(vehicle);
    offer = chooseOffer({ mode, serial: serial + 1, position: [pose.x, pose.z], route });
    receipt = null;
    trip = null;
  }

  function goOnline(on, pose, why = "toggle") {
    online = on;
    app.dataset.why = why;
    offer = trip = receipt = null;
    if (on && pose) nextOffer(pose);
    else guide(null, "");
    focus();
  }

  function accept() {
    if (!offer) return;
    serial = offer.serial;
    trip = createTrip(offer);
    guide(offer.pickup.at, "Pickup · " + offer.pickup.en);
  }

  function primary(pose) {
    if (!online) return goOnline(true, pose, "key");
    if (receipt) return nextOffer(pose);
    if (offer && !trip) return accept();
  }

  app.addEventListener("click", (e) => {
    const action = e.target.closest("[data-do]")?.dataset.do;
    if (!action || !lastPose) return;
    if (action === "toggle") goOnline(!online, lastPose, "button");
    else if (action === "accept") accept();
    else if (action === "skip") {
      serial++;
      nextOffer(lastPose);
    } else if (action === "next") nextOffer(lastPose);
    else if (action === "cancel") {
      trip = null;
      guide(null, "");
      nextOffer(lastPose);
    }
    render(true);
    schedule();
  }, { signal });
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyU" || e.repeat || e.altKey || e.ctrlKey || e.metaKey || !lastPose) return;
    if (e.target.closest?.("input,textarea,select,dialog")) return;
    primary(lastPose);
    render(true);
    schedule();
  }, { signal });

  function render(force = false) {
    const mode = modes[offer?.mode] ?? modeFor(vehicle);
    const state = !online ? "offline" : receipt ? "receipt" : trip ? trip.phase : offer ? "offer" : "searching";
    const p = lastPose ? [lastPose.x, lastPose.z] : [0, 0];
    const target = trip?.phase === "pickup" ? offer.pickup.at : offer?.drop.at;
    const metres = target ? Math.round(hypot(p, target) / 10) * 10 : 0;
    const seconds = Math.floor((trip?.rideTicks ?? 0) / TICKS);
    const key = [state, mode.id, offer?.serial, offer?.pickup.id, metres, seconds, trip?.harsh, trip?.impacts, wallet.balance].join("|");
    if (!force && key === uiKey) return;
    uiKey = key;
    app.dataset.state = state;
    app.dataset.mode = mode.id;
    // where the rider waits and goes, for the headless check and for testers.
    app.dataset.pickup = offer ? offer.pickup.at.join(",") : "";
    app.dataset.drop = offer ? offer.drop.at.join(",") : "";
    $(".app-name").textContent = mode.app;
    $(".app-bn").textContent = mode.bn;
    const toggle = $(".app-toggle");
    toggle.dataset.do = "toggle";
    toggle.textContent = online ? "Go offline" : "Go online · U";
    const place = (s) => `<b>${escape(s.en)}</b> <span lang="bn">${escape(s.bn)}</span>`;
    let body = "",
      actions = "";
    if (state === "offline")
      body = `<p>Earn taka driving riders. Car or CNG: Shohor. Cycle rickshaw from the garage: Tring.</p>`;
    else if (state === "searching") body = `<p>No ${escape(mode.label)} riders nearby. Drive toward a main road.</p>`;
    else if (state === "offer") {
      body = `<p class="rider">${escape(offer.passenger.name)} <span lang="bn">${escape(offer.passenger.nameBn)}</span> · ${escape(mode.label)}</p>
        <p class="leg"><i>From</i>${place(offer.pickup)}</p><p class="leg"><i>To</i>${place(offer.drop)}</p>
        <p class="quote">${(offer.metres / 1000).toFixed(1)} km · about ${Math.round(offer.expected / 60)} min · <b>${taka(offer.estimate)}</b> <span lang="bn">${takaBn(offer.estimate)}</span></p>`;
      actions = `<button type="button" class="go" data-do="accept">Accept · U</button><button type="button" data-do="skip">Skip</button>`;
    } else if (state === "pickup") {
      body = `<p class="rider">Pick up ${escape(offer.passenger.name)}</p><p class="leg"><i>At</i>${place(offer.pickup)}</p>
        <p class="quote">${metres} m · stop beside the teal marker</p>`;
      actions = `<button type="button" data-do="cancel">Cancel ride</button>`;
    } else if (state === "ride") {
      const late = seconds > offer.expected;
      body = `<p class="rider">${escape(offer.passenger.name)} is aboard</p><p class="leg"><i>To</i>${place(offer.drop)}</p>
        <p class="quote">${metres} m · <span class="${late ? "late" : ""}">${clock(seconds)} / ${clock(offer.expected)}</span>${trip.harsh || trip.impacts ? ` · comfort −${trip.harsh + trip.impacts}` : ""}</p>`;
    } else if (state === "receipt") {
      const r = receipt;
      body = `<p class="stars" aria-label="${r.stars} of 5 stars">${stars(r.stars)} <b>${r.rating.toFixed(1)}</b></p>
        <p class="rider">${escape(offer.passenger.name)} · ${escape(offer.drop.en)}</p>
        <dl><dt>Fare <span lang="bn">ভাড়া</span></dt><dd>${taka(r.fare)}</dd><dt>Tip <span lang="bn">বখশিশ</span></dt><dd>${taka(r.tip)}</dd>
        <dt>Total <span lang="bn">মোট</span></dt><dd><b>${taka(r.total)}</b> <span lang="bn">${takaBn(r.total)}</span></dd></dl>
        <p class="notes">${r.notes.map((n) => `${escape(n.en)} <span lang="bn">${escape(n.bn)}</span>`).join(" · ")}</p>`;
      actions = `<button type="button" class="go" data-do="next">Next ride · U</button>`;
    }
    $(".app-body").innerHTML = body;
    $(".app-actions").innerHTML = actions;
    showWallet();
  }

  // ------------------------------------------------------------- scene
  const group = new T.Group();
  group.name = "dhaka-gameplay";
  scene.add(group);
  const beacon = (color) => {
    const m = new T.Mesh(
      new T.CylinderGeometry(2.6, 2.6, 7, 28, 1, true),
      new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.32, side: T.DoubleSide, depthWrite: false }),
    );
    m.position.y = 3.5;
    const ring = new T.Mesh(new T.TorusGeometry(2.45, 0.14, 6, 32), new T.MeshBasicMaterial({ color }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -3.38;
    m.add(ring);
    m.visible = false;
    group.add(m);
    return m;
  };
  const pickupMark = beacon(0x2ee6c5),
    dropMark = beacon(0xffb02e);
  // the waiting rider: a simple figure in a bright kameez.
  const rider = new T.Group();
  const cloth = new T.MeshStandardMaterial({ color: 0xd94f8a, roughness: 0.8 });
  const skin = new T.MeshStandardMaterial({ color: 0x8a5a3c, roughness: 0.7 });
  const torso = new T.Mesh(new T.CylinderGeometry(0.2, 0.26, 1.15, 10), cloth);
  torso.position.y = 0.95;
  const head = new T.Mesh(new T.SphereGeometry(0.13, 12, 10), skin);
  head.position.y = 1.68;
  const legs = new T.Mesh(new T.CylinderGeometry(0.16, 0.13, 0.5, 8), new T.MeshStandardMaterial({ color: 0x2b3440 }));
  legs.position.y = 0.25;
  rider.add(torso, head, legs);
  rider.visible = false;
  group.add(rider);

  // floodwater: a flat sheet of muddy water over each low street.
  const waterMaterial = new T.MeshStandardMaterial({
    color: 0x6b5b3e, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.78, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const sheets = new Map();
  function waterSheet(f) {
    let m = sheets.get(f.id);
    if (!m) {
      // a thin disc; the bundled three.js has cylinders but no circle geometry.
      m = new T.Mesh(new T.CylinderGeometry(1, 1, 0.02, 48), waterMaterial);
      m.name = "flood-" + f.id;
      m.renderOrder = 2;
      m.userData.ground = ground(f.at[0], f.at[1]);
      group.add(m);
      sheets.set(f.id, m);
    }
    return m;
  }

  // barricades across the road at a closure, facing along the street.
  function roadAngle(at) {
    let best = null,
      bestD = Infinity;
    for (const r of district.roads)
      for (let i = 1; i < r.points.length; i++) {
        const a = r.points[i - 1],
          b = r.points[i];
        const dx = b[0] - a[0],
          dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(a[0] + dx * t - at[0], a[1] + dz * t - at[1]);
        if (d < bestD) {
          bestD = d;
          best = Math.atan2(dx, dz);
        }
      }
    return best ?? 0;
  }
  function stripes(colors) {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 32;
    const g = c.getContext("2d");
    for (let i = 0; i < 8; i++) {
      g.fillStyle = colors[i % 2];
      g.beginPath();
      g.moveTo(i * 20 - 16, 32);
      g.lineTo(i * 20, 0);
      g.lineTo(i * 20 + 12, 0);
      g.lineTo(i * 20 - 4, 32);
      g.fill();
    }
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    return map;
  }
  function signBoard(en, bn, color) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 192;
    const g = c.getContext("2d");
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 192);
    g.fillStyle = "#ffffff";
    g.fillRect(10, 10, 492, 172);
    g.fillStyle = color;
    g.textAlign = "center";
    g.font = "bold 70px 'Dhaka Bangla', sans-serif";
    g.fillText(bn, 256, 90, 470);
    g.font = "bold 44px sans-serif";
    g.fillText(en, 256, 160, 470);
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    return new T.Mesh(new T.PlaneGeometry(2.6, 0.98), new T.MeshBasicMaterial({ map, side: T.DoubleSide }));
  }
  const boardMaterial = new T.MeshStandardMaterial({ map: stripes(["#d32020", "#f4f1ea"]), roughness: 0.6 });
  const legMaterial = new T.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.7 });
  function barricade(zone, kind) {
    const set = new T.Group();
    const angle = roadAngle(zone.at);
    set.position.set(zone.at[0], ground(zone.at[0], zone.at[1]), zone.at[1]);
    set.rotation.y = angle + Math.PI / 2;
    const count = Math.max(2, Math.ceil((zone.radius * 2) / 2.3));
    for (let i = 0; i < count; i++) {
      const x = -zone.radius + 1.15 + (i * (zone.radius * 2 - 2.3)) / Math.max(1, count - 1);
      const board = new T.Mesh(new T.BoxGeometry(2.1, 0.32, 0.08), boardMaterial);
      board.position.set(x, 0.85, 0);
      const leg1 = new T.Mesh(new T.BoxGeometry(0.06, 1, 0.5), legMaterial);
      leg1.position.set(x - 0.85, 0.5, 0);
      const leg2 = leg1.clone();
      leg2.position.x = x + 0.85;
      set.add(board, leg1, leg2);
    }
    const sign = kind === "vip" ? signBoard("VIP MOVEMENT", "ভিআইপি চলাচল", "#1b4fa0") : signBoard("ROAD CLOSED", "রাস্তা বন্ধ", "#b81d1d");
    sign.position.set(0, 2.1, 0.1);
    set.add(sign);
    set.visible = false;
    group.add(set);
    return set;
  }
  const closureSets = new Map(closures.map((c) => [c.id, c.zones.map((z) => barricade(z, c.kind))]));

  // the checkpoint: a blue booth, cones and a boom that drops for a stop.
  const post = new T.Group();
  {
    const angle = roadAngle(checkpoint.at);
    post.position.set(checkpoint.at[0], ground(checkpoint.at[0], checkpoint.at[1]), checkpoint.at[1]);
    post.rotation.y = angle + Math.PI / 2;
    const booth = new T.Mesh(new T.BoxGeometry(1.5, 2.3, 1.5), new T.MeshStandardMaterial({ color: 0x2a5aa8, roughness: 0.6 }));
    booth.position.set(checkpoint.radius + 1.4, 1.15, 0);
    const roof = new T.Mesh(new T.BoxGeometry(1.9, 0.14, 1.9), new T.MeshStandardMaterial({ color: 0xf2f2f2 }));
    roof.position.set(checkpoint.radius + 1.4, 2.37, 0);
    const sign = signBoard("TRAFFIC POLICE", "ট্রাফিক পুলিশ", "#2a5aa8");
    sign.scale.setScalar(0.6);
    sign.position.set(checkpoint.radius + 1.4, 1.7, 0.77);
    const cone = new T.MeshStandardMaterial({ color: 0xff6a13 });
    for (let i = 0; i < 4; i++) {
      const c = new T.Mesh(new T.CylinderGeometry(0.02, 0.18, 0.6, 10), cone);
      c.position.set(-checkpoint.radius + 1 + i * 1.6, 0.3, -6 - i * 1.5);
      post.add(c);
    }
    const boom = new T.Mesh(new T.BoxGeometry(checkpoint.radius * 2, 0.12, 0.12), new T.MeshStandardMaterial({ map: stripes(["#d32020", "#f4f1ea"]) }));
    boom.geometry.translate(-checkpoint.radius, 0, 0);
    boom.position.set(checkpoint.radius, 1.05, 0);
    boom.name = "boom";
    post.add(booth, roof, sign, boom);
    group.add(post);
  }
  const boom = post.getObjectByName("boom");

  // ------------------------------------------------------------- detours
  function updateDetour(barriers) {
    const key = barriers.map((b) => b.at.join()).join(";");
    if (key === detourKey) return;
    detourKey = key;
    if (!barriers.length) {
      races.detour = null;
      return;
    }
    let graph = null;
    races.detour = (...stops) => (graph ??= streetGraph(openRoads(district.roads, barriers)))(...stops) ?? directions(...stops);
  }

  // --------------------------------------------------------------- frame
  const depthAt = (water, p) => {
    let d = 0;
    for (const f of water) {
      const r2 = f.radius * f.radius,
        d2 = (p[0] - f.at[0]) ** 2 + (p[1] - f.at[1]) ** 2;
      if (d2 < r2) {
        const t = 1 - d2 / r2;
        d = Math.max(d, f.depth * t * (2 - t));
      }
    }
    return d;
  };
  let lastActive = "";
  let lastLevel = 0;

  // pose is the driver's pose; busy is true in a race, flight, transit or replay.
  function update(pose, { dt, busy, raceBusy, hour = 15, fleet = null, traffic = null }) {
    if (!pose) return false;
    lastPose = pose;
    vehicle = pose.vehicle || "sedan";
    // the gameplay clock is driving time: it stops with the pause menu.
    const step = Math.round(Math.min(0.05, dt) * TICKS * 1000) / 1000;
    clockTicks += step;
    const ticks = Math.round(clockTicks);
    const dTicks = lastTicks === null ? 0 : ticks - lastTicks;
    lastTicks = ticks;
    const p = [pose.x, pose.z];

    // race prizes: each new city event star pays out.
    const now = races.state.profile.stars();
    if (now > lastStars) {
      const paid = wallet.prize(now - lastStars, "City event stars");
      alert(`Race prize ${taka(paid)}`, `পুরস্কার ${takaBn(paid)}`);
    }
    lastStars = now;

    // water and closures.
    const raining = monsoon.on;
    const level = flood.advance(dTicks, raining);
    if (level > 0.5 && lastLevel <= 0.5) alert("Waterlogging after the rain: Notun Bazar, Mohakhali, Badda and more", "বৃষ্টির পর জলাবদ্ধতা", 7);
    lastLevel = level;
    let event = null;
    if (!busy) event = police.update({ ...pose, ticks }, ticks, vehicle, dTicks);
    if (event === "waved") alert("Checkpoint: waved through", "চেকপোস্ট: যান", 4);
    else if (event === "stop") alert("Checkpoint: pull over and stop for a moment", "চেকপোস্ট: একটু থামুন", 6);
    else if (event === "cleared") alert("Papers fine. Drive safe", "কাগজ ঠিক আছে। সাবধানে যান", 4);
    else if (event === "left") alert("You drove off from the checkpoint", "চেকপোস্ট পেরিয়ে গেলেন", 4);
    const hazard = plan({ clockTicks: ticks, level, player: p, busy: busy || raceBusy, stopped: police.blocking, held });
    if (hazard.zones !== sent) {
      sent = hazard.zones;
      setHazards(sent);
      water.floods(sent);
    }
    const activeKey = hazard.active.map((c) => c.id).join();
    if (activeKey !== lastActive) {
      for (const c of hazard.active) if (!lastActive.split(",").includes(c.id)) alert(c.en, c.bn, 8);
      lastActive = activeKey;
    }
    updateDetour(hazard.barriers);
    const riding = hail.update(pose, {
      dt, busy: busy || raceBusy, hour, fleet, signal: traffic, hazard, raining, level,
    });
    // a noka hire (noka.js) pays from the same wallet.
    showWallet();
    for (const f of hazard.water) {
      const sheet = waterSheet(f);
      sheet.visible = f.depth > 0.02;
      if (!sheet.visible) continue;
      const r = f.radius * (0.55 + 0.45 * Math.min(1, f.depth / f.level));
      sheet.scale.set(r, 1, r);
      sheet.position.set(f.at[0], sheet.userData.ground + 0.06 + 0.1 * f.depth, f.at[1]);
    }
    waterMaterial.opacity = 0.55 + 0.3 * level;
    for (const [id, sets] of closureSets) {
      const on = hazard.active.some((c) => c.id === id);
      for (const s of sets) s.visible = on;
    }
    const lowered = police.blocking && !busy;
    boom.rotation.z += ((lowered ? 0 : 1.35) - boom.rotation.z) * Math.min(1, dt * 4);

    // fares. a race cancels a ride in progress.
    if (online && raceBusy && (trip || offer)) {
      alert("Ride cancelled: you joined a race", "যাত্রা বাতিল", 5);
      goOnline(false, null, "race");
    }
    if (online && !offer && !receipt && !raceBusy && !pose.walking && (!searchedAt || hypot(searchedAt, p) > 60)) {
      searchedAt = p;
      nextOffer(pose);
    }
    if (trip && trip.phase !== "complete") {
      const result = trip.update({ ...pose, ticks }, { depth: depthAt(hazard.water, p), main: onRoad(p[0], p[1])?.main });
      if (result === "boarded") {
        alert(`${offer.passenger.name} is aboard`, `${offer.passenger.nameBn} উঠেছেন`, 4);
        guide(offer.drop.at, "Drop-off · " + offer.drop.en);
      } else if (result === "complete") {
        receipt = trip.result;
        wallet.ride(receipt, offer.drop.en);
        guide(null, "");
        alert(`${stars(receipt.stars)}  ${taka(receipt.total)} earned`, `আয় ${takaBn(receipt.total)}`, 6);
      }
    }
    const showPickup = Boolean(trip && trip.phase === "pickup") || Boolean(offer && !trip && online);
    pickupMark.visible = showPickup;
    rider.visible = showPickup;
    if (showPickup) {
      const y = ground(offer.pickup.at[0], offer.pickup.at[1]);
      pickupMark.position.set(offer.pickup.at[0], y + 3.5, offer.pickup.at[1]);
      rider.position.set(offer.pickup.at[0] + 1.8, y, offer.pickup.at[1]);
      rider.lookAt(p[0], rider.position.y, p[1]);
    }
    dropMark.visible = Boolean(trip && trip.phase === "ride");
    if (dropMark.visible) dropMark.position.set(offer.drop.at[0], ground(offer.drop.at[0], offer.drop.at[1]) + 3.5, offer.drop.at[1]);
    const pulse = 0.26 + 0.1 * Math.sin(clockTicks / 9);
    if (pickupMark.visible || dropMark.visible) pickupMark.material.opacity = dropMark.material.opacity = pulse;

    if (clockTicks > alertUntil && !alertBox.hidden) alertBox.hidden = true;
    if (hud.hidden !== busy) hud.hidden = busy;
    render();
    // keep frames coming while anything here changes or waits on a stop.
    return riding || online || (level > 0 && level < 1) || police.blocking || !alertBox.hidden || Boolean(hazard.active.length);
  }

  showWallet();
  render(true);
  return {
    update,
    wallet,
    camera: (cam, dt) => hail.camera(cam, dt) || water.camera(cam, dt),
    // city.js asks before the camera rig reads the pose (see water-effects.js).
    water: (pose, dt, context) => water.frame(pose, dt, context),
    waters: water,
    get riding() {
      return hail.riding;
    },
    get state() {
      return { online, offer, trip, receipt, level: flood.level, active: lastActive, checkpoint: police.state.phase };
    },
    dispose() {
      hail.dispose();
      water.dispose();
      scene.remove(group);
      hud.remove();
      css.remove();
      races.detour = null;
    },
  };
}
