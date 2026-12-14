// riding as a passenger. on foot, walk up to a cng or a pedal rickshaw (one in
// traffic or one waiting at a stand), press E to call the driver, choose where
// to go, haggle, climb aboard and ride on autopilot. the rules are in
// haggle.js and autopilot.js; this file joins them to the street, the dom,
// the camera, the wallet and the simulation's ride seat.
import * as T from "./three.js";
import { setRide } from "./drive-controls.js";
import { place } from "./location.js";
import { streetGraph } from "./routes.js";
import { roadClass } from "./street.js";
import { carStands, rickshawStands } from "./fare-places.js";
import { unit } from "./fares.js";
import { openRoads } from "./dhaka-hazards.js";
import { createAutopilot, pilots } from "./autopilot.js";
import { createHaggle, driverFor, lines, price, proRata, refusal } from "./haggle.js";
import { playerModels } from "./player-vehicles.js";
import { taka, takaBn } from "./wallet.js";

const TICKS = 60;
const REACH = 7;
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const say = (l) => `<q>${escape(l.en)}</q><q lang="bn">${escape(l.bn)}</q>`;
const label = { cng: ["CNG", "সিএনজি"], rickshaw: ["Rickshaw", "রিকশা"] };
const speeds = [1, 2, 4];
const views = ["seat", "follow", "orbit"];
const viewNames = { seat: "Seat view", follow: "Follow", orbit: "Look around" };

export function createHail({ view, scene, district, races, wallet, signal, schedule, focus, ground, onRoad, alert }) {
  // --------------------------------------------------------- street graphs
  // rickshaws keep off the avenues; both detour around closures, and a cng
  // around deep water. rebuilt lazily when the hazards change.
  const sideRoads = district.roads.filter((r) => roadClass(r.width, r.one) !== "main");
  let graphs = { key: null };
  function graphFor(kind, hazard) {
    const deep = hazard.water.filter((f) => f.depth > 0.5).map((f) => ({ at: f.at, radius: f.radius * 0.7 }));
    const key = kind + JSON.stringify(hazard.barriers.map((b) => b.at)) + deep.length;
    if (graphs.key !== key) {
      const blocks = kind === "cng" ? [...hazard.barriers, ...deep] : hazard.barriers;
      graphs = { key, route: streetGraph(openRoads(kind === "rickshaw" ? sideRoads : district.roads, blocks)) };
    }
    return graphs.route;
  }

  // ------------------------------------------------------------------ dom
  const ui = document.createElement("div");
  ui.className = "dhaka-hail";
  ui.innerHTML = `
    <button type="button" class="hail-call" hidden></button>
    <section class="hail-talk" role="dialog" aria-label="Talk to the driver" hidden>
      <header><strong class="hail-driver"></strong><button type="button" class="hail-close" aria-label="Walk away">×</button></header>
      <p class="hail-line"></p>
      <div class="hail-body"></div>
    </section>
    <section class="hail-ride" aria-label="Ride" hidden>
      <p class="hail-where"></p>
      <div class="hail-controls">
        <button type="button" data-ride="view"></button>
        <button type="button" data-ride="speed"></button>
        <button type="button" data-ride="change">Go elsewhere · G</button>
        <button type="button" data-ride="off">Get off · X</button>
      </div>
    </section>
    <p class="hail-bubble" hidden></p>`;
  view.append(ui);
  const $ = (s) => ui.querySelector(s);
  const call = $(".hail-call"),
    talkBox = $(".hail-talk"),
    rideBox = $(".hail-ride"),
    bubble = $(".hail-bubble");

  // ------------------------------------------------------------- vehicles
  function plate() {
    return new T.Mesh(new T.PlaneGeometry(0.35, 0.175), new T.MeshStandardMaterial({ color: 0xf6f2df, roughness: 0.5 }));
  }
  const pools = { cng: [], rickshaw: [] };
  function model(kind) {
    const free = pools[kind].find((m) => !m.root.visible);
    if (free) return free;
    const tag = plate();
    const m = playerModels[kind](tag);
    m.plate = tag;
    m.root = new T.Group();
    m.root.add(m.body, ...m.wheels);
    m.root.visible = false;
    m.spin = 0;
    scene.add(m.root);
    pools[kind].push(m);
    return m;
  }
  function place3d(m, x, z, heading, speed = 0, dt = 0) {
    m.root.visible = true;
    m.root.position.set(x, ground(x, z) + 0.016, z);
    m.root.rotation.set(0, Math.PI - heading, 0);
    m.spin = (m.spin + (speed * dt) / m.radius) % (Math.PI * 2);
    for (const w of m.wheels) w.rotation.x = m.spin;
  }

  // the road direction at a point, for parking a stand vehicle along the kerb.
  function along(at) {
    let best = [1, 0],
      bestD = Infinity;
    for (const r of district.roads)
      for (let i = 1; i < r.points.length; i++) {
        const [a, b] = [r.points[i - 1], r.points[i]];
        const dx = b[0] - a[0],
          dz = b[1] - a[1],
          len = Math.hypot(dx, dz) || 1;
        const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (len * len)));
        const d = Math.hypot(a[0] + dx * t - at[0], a[1] + dz * t - at[1]);
        if (d < bestD) {
          bestD = d;
          best = [dx / len, dz / len];
        }
      }
    return best;
  }
  // waiting vehicles at the nearest stands: cngs at the car stands, rickshaws
  // at the rickshaw stands. each keeps the same driver every visit.
  const stands = [
    ...carStands.map((s, i) => ({ ...s, kind: "cng", driver: 200 + i })),
    ...rickshawStands.map((s, i) => ({ ...s, kind: "rickshaw", driver: 300 + i })),
  ].map((s) => {
    const [dx, dz] = along(s.at);
    const lane = pilots[s.kind].lane + 1.2;
    return { ...s, x: s.at[0] + dz * lane, z: s.at[1] - dx * lane, heading: Math.atan2(dx, -dz) };
  });
  const waiting = new Map();

  // ---------------------------------------------------------------- state
  let phase = "idle", // idle, talk, board, ride, change, off
    near = null, // { kind, x, z, heading, car?, stand?, driver }
    hired = null, // { kind, driver, model, x, z, heading, car?, stand? }
    talk = null,
    choice = null,
    pilot = null,
    fare = 0,
    owed = 0,
    speedIndex = 0,
    viewIndex = 0,
    orbit = 0,
    clock = 0,
    seat = "",
    nextChat = 0,
    bubbleUntil = 0,
    boardAt = 0,
    stepOffAt = 0,
    lastPose = null,
    ctx = null;

  function setSeat(x, z, heading) {
    const next = x === null ? "" : [x.toFixed(2), z.toFixed(2), heading.toFixed(4)].join(",");
    if (next !== seat) setRide((seat = next));
  }

  // ------------------------------------------------------------ talking
  function destinations(from) {
    const list = [
      ...carStands,
      ...rickshawStands,
      ...(place.landmarks ?? []).map(([x, z, en]) => ({ id: "l-" + en, en, bn: en, at: [x, z] })),
    ];
    const goal = races.state.route && races.state.goal;
    if (goal) list.unshift({ id: "gps", en: "Map pin · GPS destination", bn: "ম্যাপের পিন", at: goal });
    const seen = new Set();
    return list
      .filter((d) => hypot(d.at, from) > 150 && !seen.has(d.en) && seen.add(d.en))
      .map((d) => ({ ...d, metres: hypot(d.at, from) }))
      .sort((a, b) => (a.id === "gps" ? -1 : b.id === "gps" ? 1 : a.metres - b.metres))
      .slice(0, 12);
  }

  function open(target) {
    near = target;
    hired = { ...target, driver: driverFor(target.driver, target.kind) };
    if (target.car) {
      target.car.hailed = target.car.free;
      target.car.free = 0;
    }
    phase = "talk";
    pickDestination(lines.where);
  }

  function pickDestination(line) {
    const from = [hired.x, hired.z];
    const list = destinations(from);
    $(".hail-driver").innerHTML = `${escape(hired.driver.name)} <span lang="bn">${escape(hired.driver.nameBn)}</span> · ${label[hired.kind][0]} <span lang="bn">${label[hired.kind][1]}</span>`;
    $(".hail-line").innerHTML = say(lines.hail) + say(line);
    $(".hail-body").innerHTML = `<p class="hail-ask">Where to? <span lang="bn">কোথায় যাবেন?</span></p>
      <ul class="hail-places">${list
        .map((d, i) => `<li><button type="button" data-place="${i}"><b>${escape(d.en)}</b>${d.bn !== d.en ? ` <span lang="bn">${escape(d.bn)}</span>` : ""}<small>${(d.metres / 1000).toFixed(1)} km</small></button></li>`)
        .join("")}</ul>`;
    talkBox.hidden = false;
    talkBox.dataset.step = "where";
    talkBox._list = list;
    call.hidden = true;
  }

  function choose(dest) {
    const from = [hired.x, hired.z];
    const route = graphFor(hired.kind, ctx.hazard)(from, dest.at);
    const metres = route?.length ?? hypot(from, dest.at);
    const depth = depthAt(ctx.hazard.water, dest.at);
    const no = refusal({
      kind: hired.kind, metres, avenue: Boolean(onRoad(dest.at[0], dest.at[1])?.main), depth, hour: ctx.hour, routed: Boolean(route),
    });
    if (no) {
      $(".hail-line").innerHTML = say(no);
      talkBox.dataset.step = "refused";
      $(".hail-body").innerHTML = `<div class="hail-actions"><button type="button" data-talk="elsewhere">Somewhere else</button><button type="button" data-talk="walk">Walk away</button></div>`;
      return;
    }
    choice = { dest, route, metres };
    const seed = Math.floor(clock / (TICKS * 60));
    const quote = price({
      driver: hired.driver, metres, rain: ctx.raining, flood: ctx.level > 0.3, hour: ctx.hour, seed,
    });
    talk = createHaggle({ driver: hired.driver, ask: quote.ask, floor: quote.floor, seed });
    showHaggle();
  }

  function showHaggle() {
    talkBox.dataset.step = talk.state === "open" ? "haggle" : talk.state;
    $(".hail-line").innerHTML = say(talk.line);
    const where = `<p class="hail-dest">To <b>${escape(choice.dest.en)}</b> · ${(choice.metres / 1000).toFixed(1)} km</p>`;
    if (talk.state === "open") {
      $(".hail-body").innerHTML = `${where}<p class="hail-price"><b>${taka(talk.ask)}</b> <span lang="bn">${takaBn(talk.ask)}</span></p>
        <div class="hail-actions">
          <button type="button" data-talk="less">Offer less</button>
          <button type="button" data-talk="split">Split the difference</button>
          <button type="button" class="go" data-talk="accept">Accept ${taka(talk.ask)}</button>
          <button type="button" data-talk="walk">Walk away</button>
        </div>
        <form class="hail-offer"><label>Your offer ৳ <input type="number" inputmode="numeric" min="0" step="10" value="${Math.round((talk.offered ?? talk.ask * 0.7) / 10) * 10}"></label><button type="submit">Offer</button></form>
        <p class="hail-wallet">Wallet ${taka(wallet.balance)}</p>`;
    } else if (talk.state === "deal") {
      if (!wallet.canPay(talk.price + owed)) {
        $(".hail-line").innerHTML = say(lines.broke);
        talkBox.dataset.step = "broke";
        $(".hail-body").innerHTML = `${where}<div class="hail-actions"><button type="button" data-talk="walk">OK</button></div>`;
        return;
      }
      $(".hail-body").innerHTML = `${where}<p class="hail-price"><b>${taka(talk.price)}</b> <span lang="bn">${takaBn(talk.price)}</span> · paid on arrival</p>`;
      if (phase !== "change") board();
    } else {
      $(".hail-body").innerHTML = `${where}<div class="hail-actions"><button type="button" data-talk="close">OK</button></div>`;
    }
  }

  function close() {
    talkBox.hidden = true;
    if (phase === "change") return resume();
    if (hired?.car && hired.car.hailed != null) hired.car.free = hired.car.hailed;
    if (hired?.model && !hired.stand) hired.model.root.visible = false;
    hired = talk = choice = null;
    phase = "idle";
    focus();
  }

  // --------------------------------------------------------------- riding
  function board() {
    fare = talk.price;
    if (hired.car) {
      // the hailed vehicle leaves the traffic simulation; ours takes its place.
      const i = ctx.fleet?.indexOf(hired.car) ?? -1;
      if (i >= 0) ctx.fleet.splice(i, 1);
    }
    if (hired.stand) waiting.delete(hired.stand.id);
    hired.model ??= model(hired.kind);
    const points = [[hired.x, hired.z], ...choice.route.points.slice(1)];
    pilot = createAutopilot(points, hired.kind);
    phase = "board";
    boardAt = clock + 1.2 * TICKS;
    nextChat = clock + (20 + 15 * unit(hired.driver.id, 21)) * TICKS;
  }

  function resume() {
    phase = "ride";
    talkBox.hidden = true;
    talk = null;
    focus();
  }

  function changeDestination() {
    if (phase !== "ride") return;
    phase = "change";
    const p = pilot.pose();
    hired.x = p.x;
    hired.z = p.z;
    pickDestination({ en: "Kothay jaben tahole?", bn: "কোথায় যাবেন তাহলে?" });
  }

  function confirmChange() {
    // pay for the part ridden at the old price, then set off on the new deal.
    owed += proRata(fare, pilot.state.s / pilot.length);
    fare = talk.price;
    const p = pilot.pose();
    pilot = createAutopilot([[p.x, p.z], ...choice.route.points.slice(1)], hired.kind);
    resume();
  }

  function finish(early) {
    const share = early ? proRata(fare, pilot.state.s / pilot.length) : fare;
    const total = share + owed;
    const paid = wallet.pay(Math.min(total, wallet.balance), "Ride to " + choice.dest.en);
    const p = pilot.pose();
    // step off onto the kerb side, then leave the seat.
    setSeat(p.x + p.dz * 1.6, p.z - p.dx * 1.6, p.heading);
    stepOffAt = clock + 2;
    phase = "off";
    rideBox.hidden = true;
    say_(early ? { en: "Accha, ekhanei namen.", bn: "আচ্ছা, এখানেই নামেন।" } : lines.arrive, 4);
    alert(`Paid ${taka(total)} for the ride`, `ভাড়া দিলেন ${takaBn(total)}`, 5);
    ui.dataset.paid = paid ? String(total) : "0";
    ui.dataset.arrived = early ? "early" : choice.dest.en;
  }

  function say_(line, seconds = 5) {
    bubble.innerHTML = say(line);
    bubble.hidden = false;
    bubbleUntil = clock + seconds * TICKS;
  }

  // ---------------------------------------------------------- dom events
  talkBox.addEventListener("click", (e) => {
    const placeButton = e.target.closest("[data-place]");
    if (placeButton) return choose(talkBox._list[Number(placeButton.dataset.place)]);
    const act = e.target.closest("[data-talk]")?.dataset.talk;
    if (!act) return;
    if (act === "walk" || act === "close") {
      if (talk?.state === "open") talk.walk();
      return close();
    }
    if (act === "elsewhere") return pickDestination(lines.where);
    if (!talk) return;
    if (act === "less") talk.less();
    else if (act === "split") talk.split();
    else if (act === "accept") talk.accept();
    if (talk.state === "deal" && phase === "change") {
      showHaggle();
      return confirmChange();
    }
    showHaggle();
    schedule();
  }, { signal });
  talkBox.addEventListener("submit", (e) => {
    e.preventDefault();
    const value = Number(talkBox.querySelector("input")?.value);
    if (!talk || !Number.isFinite(value)) return;
    talk.offer(value);
    if (talk.state === "deal" && phase === "change") {
      showHaggle();
      return confirmChange();
    }
    showHaggle();
  }, { signal });
  $(".hail-close").addEventListener("click", () => close(), { signal });
  call.addEventListener("click", () => near && phase === "idle" && open(near), { signal });
  rideBox.addEventListener("click", (e) => rideAction(e.target.closest("[data-ride]")?.dataset.ride), { signal });
  function rideAction(act) {
    if (phase !== "ride" || !act) return;
    if (act === "view") viewIndex = (viewIndex + 1) % views.length;
    else if (act === "speed") speedIndex = (speedIndex + 1) % speeds.length;
    else if (act === "change") changeDestination();
    else if (act === "off") finish(true);
    showRide(true);
    schedule();
  }
  // E calls a nearby driver; while riding, C, F, G and X drive the ride. the
  // capture phase keeps these keys from the car and the shared camera.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.("input,textarea,select")) return;
      if (e.code === "KeyE" && phase === "idle" && near) {
        e.preventDefault();
        e.stopImmediatePropagation();
        open(near);
        schedule();
        return;
      }
      if (phase === "talk" || phase === "change") {
        if (e.code === "Escape") {
          e.stopImmediatePropagation();
          if (talk?.state === "open") talk.walk();
          close();
        }
        return;
      }
      const act = { KeyC: "view", KeyF: "speed", KeyG: "change", KeyX: "off" }[e.code];
      if (phase === "ride" && act) {
        e.preventDefault();
        e.stopImmediatePropagation();
        rideAction(act);
      }
    },
    { capture: true, signal },
  );
  // drag to look around in the orbit view.
  let drag = null;
  view.addEventListener("pointerdown", (e) => {
    if (phase === "ride" && views[viewIndex] === "orbit" && e.target.tagName === "CANVAS") drag = e.clientX;
  }, { signal });
  window.addEventListener("pointermove", (e) => {
    if (drag === null) return;
    orbit += (e.clientX - drag) * 0.008;
    drag = e.clientX;
  }, { signal });
  window.addEventListener("pointerup", () => (drag = null), { signal });

  let rideKey = "";
  function showRide(force = false) {
    const p = pilot.pose();
    const key = [views[viewIndex], speedIndex, Math.round(p.left / 10), Math.round(p.speed * 3.6)].join("|");
    if (!force && key === rideKey) return;
    rideKey = key;
    rideBox.hidden = false;
    rideBox.dataset.view = views[viewIndex];
    $(".hail-where").innerHTML = `${label[hired.kind][0]} to <b>${escape(choice.dest.en)}</b> · ${Math.round(p.left / 10) * 10} m · ${Math.round(p.speed * 3.6)} km/h · ${taka(fare + owed)}`;
    $('[data-ride="view"]').textContent = viewNames[views[viewIndex]] + " · C";
    $('[data-ride="speed"]').textContent = "×" + speeds[speedIndex] + " · F";
  }

  // ------------------------------------------------------------- frame
  function candidates(pose) {
    if (!pose.walking || pose.room) return null;
    const p = [pose.x, pose.z];
    let best = null,
      bestD = REACH;
    for (const c of ctx.fleet ?? []) {
      if (c.kind !== "cng" && c.kind !== "rickshaw") continue;
      const d = Math.hypot(c.x - p[0], c.z - p[1]);
      if (d < bestD) {
        bestD = d;
        best = { kind: c.kind, x: c.x, z: c.z, heading: Math.atan2(c.dx, -c.dz), car: c, driver: 1000 + c.id };
      }
    }
    for (const s of waiting.values()) {
      const d = Math.hypot(s.x - p[0], s.z - p[1]);
      if (d < bestD) {
        bestD = d;
        best = { kind: s.kind, x: s.x, z: s.z, heading: s.heading, stand: s, driver: s.driver, model: s.model };
      }
    }
    return best;
  }

  function updateStands(p) {
    const wanted = stands
      .filter((s) => hypot([s.x, s.z], p) < 160)
      .sort((a, b) => hypot([a.x, a.z], p) - hypot([b.x, b.z], p))
      .slice(0, 3);
    for (const [id, s] of waiting)
      if (!wanted.some((w) => w.id === id)) {
        s.model.root.visible = false;
        waiting.delete(id);
      }
    for (const s of wanted)
      if (!waiting.has(s.id)) {
        const m = model(s.kind);
        place3d(m, s.x, s.z, s.heading);
        waiting.set(s.id, { ...s, model: m });
      }
  }

  function update(pose, context) {
    ctx = context;
    lastPose = pose;
    clock += Math.min(0.05, context.dt) * TICKS;
    const p = [pose.x, pose.z];
    if (phase === "idle") updateStands(p);
    if (clock > bubbleUntil && !bubble.hidden) bubble.hidden = true;

    if (phase === "idle") {
      near = context.busy ? null : candidates(pose);
      call.hidden = !near;
      if (near) call.innerHTML = `Call the ${label[near.kind][0]} · E <span lang="bn">ডাকুন</span>`;
      return false;
    }
    call.hidden = true;
    if (phase === "talk" && hired?.car) {
      // the hailed vehicle pulls over in its lane and waits.
      hired.x = hired.car.x;
      hired.z = hired.car.z;
      hired.heading = Math.atan2(hired.car.dx, -hired.car.dz);
      if (!pose.walking || hypot([hired.x, hired.z], p) > 25) close();
    }
    if (phase === "board") {
      const at = pilot.pose();
      place3d(hired.model, at.x, at.z, at.heading);
      if (clock >= boardAt) {
        talkBox.hidden = true;
        phase = "ride";
        focus();
        ui.dataset.riding = hired.kind;
      }
      setSeat(at.x, at.z, at.heading);
      return true;
    }
    if (phase === "ride" || phase === "change") {
      const steps = phase === "ride" ? speeds[speedIndex] : 0;
      let at = pilot.pose();
      for (let k = 0; k < steps; k++) {
        const ahead = obstacle(at, context);
        at = pilot.step(Math.min(0.05, context.dt), ahead);
      }
      place3d(hired.model, at.x, at.z, at.heading, at.speed, Math.min(0.05, context.dt) * steps);
      setSeat(at.x, at.z, at.heading);
      if (phase === "ride") {
        showRide();
        if (clock > nextChat) {
          say_(lines.chat[Math.floor(unit(hired.driver.id, Math.floor(clock)) * lines.chat.length)], 5);
          nextChat = clock + (35 + 25 * unit(hired.driver.id, Math.floor(clock) + 1)) * TICKS;
        }
        if (pilot.state.done) finish(false);
      }
      return true;
    }
    if (phase === "off") {
      if (clock >= stepOffAt && seat) setSeat(null);
      if (clock >= stepOffAt + 4 * TICKS) {
        hired.model.root.visible = false;
        hired.model.plate.visible = true;
        hired = talk = choice = pilot = null;
        owed = fare = 0;
        phase = "idle";
        delete ui.dataset.riding;
      }
      return true;
    }
    return phase !== "idle";
  }

  // the nearest thing to stop for: a red light, or a vehicle in our lane.
  function obstacle(at, context) {
    let stop = Infinity,
      light = false;
    const red = context.signal?.(at.x, at.z, at.dx, at.dz);
    if (Number.isFinite(red)) {
      stop = red;
      light = true;
    }
    for (const c of context.fleet ?? []) {
      const u = c.x - at.x,
        v = c.z - at.z;
      const ahead = u * at.dx + v * at.dz;
      if (ahead <= 0 || ahead > 22) continue;
      if (Math.abs(u * at.dz - v * at.dx) > 2.1) continue;
      if (ahead - 3.2 < stop) {
        stop = ahead - 3.2;
        light = false;
      }
    }
    return { stop, light };
  }

  // the camera while riding: from the passenger seat, following, or orbiting.
  const look = new T.Vector3();
  function camera(cam, dt) {
    if (!hired?.model || !(phase === "board" || phase === "ride" || phase === "change")) return false;
    const at = pilot.pose();
    const y = ground(at.x, at.z);
    const mode = views[viewIndex];
    // nothing of the vehicle's own trim may sit between the seat and the road.
    hired.model.plate.visible = mode !== "seat";
    if (mode === "seat") {
      // the bench behind the driver, a little to the left, looking past his shoulder.
      const back = hired.kind === "cng" ? -0.5 : -0.32,
        height = hired.kind === "cng" ? 1.5 : 1.62,
        side = hired.kind === "cng" ? 0.36 : 0.22;
      const sx = at.dz * side,
        sz = -at.dx * side;
      cam.position.set(at.x + at.dx * back + sx, y + height, at.z + at.dz * back + sz);
      look.set(at.x + at.dx * 14 + sx * 2, y + 1.2, at.z + at.dz * 14 + sz * 2);
    } else if (mode === "follow") {
      cam.position.set(at.x - at.dx * 7.5, y + 3.3, at.z - at.dz * 7.5);
      look.set(at.x, y + 1.1, at.z);
    } else {
      if (drag === null) orbit += dt * 0.18;
      const base = Math.atan2(at.dx, at.dz) + orbit;
      cam.position.set(at.x - Math.sin(base) * 6.5, y + 2.6, at.z - Math.cos(base) * 6.5);
      look.set(at.x, y + 1.1, at.z);
    }
    cam.lookAt(look);
    return true;
  }

  return {
    update,
    camera,
    get riding() {
      if (!hired || !(phase === "ride" || phase === "board" || phase === "change")) return null;
      const at = pilot.pose();
      return { kind: hired.kind, at: { x: at.x, z: at.z } };
    },
    get phase() {
      return phase;
    },
    dispose() {
      ui.remove();
      for (const list of Object.values(pools)) for (const m of list) scene.remove(m.root);
      if (seat) setRide("");
    },
  };
}

function depthAt(water, p) {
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
}
