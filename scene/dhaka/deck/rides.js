// riding mrt line 6 and the buses. this module draws the trains, buses and
// stations, keeps their simulated clock, and runs a ride: board at a station
// or stop, wait on the platform, ride with a choice of camera, and get off at
// any later stop on foot. transit.js owns the b key and the transit button and
// asks nearest() which of the jetty, station or bus stop is closest.
import { journey } from "./drive-controls.js";
import { sunlight } from "./time.js";
import { terrainHeight } from "./terrain.js";
import { roadDeckAt } from "./landmarks.js";
import { metroLine, createMetroScene, createTrainKit, stationExits, CARS, PITCH, PLATFORM, FLOOR } from "./metro.js";
import { busLines, createBusScene, kerbside, BUS_LENGTH } from "./bus.js";

const DAY = 86400;
export const METRO_BOARDING = 160;
export const BUS_BOARDING = 45;
const VIEWS = { metro: ["Follow", "Cab", "Trackside"], bus: ["Follow", "Front", "Stop"] };
// while waiting the rider stands on the platform or at the kerb.
const WAITING = { metro: "Platform", bus: "Stop" };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const metroIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M9 21l1.5-4M15 21l-1.5-4"/><circle cx="9" cy="14" r=".6"/><circle cx="15" cy="14" r=".6"/></svg>';
const busIcon =
  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16M7 18v2.5M17 18v2.5"/><circle cx="8" cy="15" r=".6"/><circle cx="16" cy="15" r=".6"/></svg>';
export const ICONS = { metro: metroIcon, bus: busIcon };

function text(el, value) {
  if (el.textContent !== value) el.textContent = value;
}
function bilingual(el, en, bn) {
  const key = en + "|" + (bn ?? "");
  if (el.dataset.text === key) return;
  el.dataset.text = key;
  const latin = document.createElement("span");
  latin.textContent = en;
  el.replaceChildren(latin);
  if (bn) {
    const bangla = document.createElement("span");
    bangla.lang = "bn";
    bangla.className = "dhaka-bn";
    bangla.textContent = bn;
    el.append(" ", bangla);
  }
}
const clockText = (seconds) => {
  const m = Math.floor((((seconds % DAY) + DAY) % DAY) / 60);
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
};

export function createRides({ view, scene, world, renderer, controls }) {
  const { focus, schedule, clock: timePanel, sound, home, rig } = controls;
  const metro = metroLine();
  const buses = busLines();
  // the viaduct, stations and stops are built a few seconds after the street
  // starts (or when a ride opens), so they never hold up the first frames.
  let metroScene = null,
    trains = null,
    busScene = null,
    warmup = 0;
  function ensure() {
    if (metroScene) return;
    metroScene = createMetroScene(scene, metro, terrainHeight);
    trains = createTrainKit(metro.colour);
    // the buses ride over the raised hatirjheel road decks as street traffic does.
    busScene = createBusScene(scene, buses, (x, z) => terrainHeight(x, z) + (roadDeckAt(x, z)?.y ?? 0));
  }
  const trainPool = [];

  const pane = document.createElement("section");
  pane.className = "rail-view ride-view";
  pane.hidden = true;
  pane.innerHTML = `
  <div class="rail-switch">
   <button type="button" class="back-street" aria-label="Return to street" title="Return to street (Esc)"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H4m7-7-7 7 7 7" /></svg>Street</button>
   <button type="button" class="ride-tab" data-kind="metro" title="MRT Line 6 from the nearest station">${metroIcon}MRT</button>
   <button type="button" class="ride-tab" data-kind="bus" title="The bus from the nearest stop">${busIcon}Bus</button>
  </div>
  <div class="rail-ticket">
   <span class="rail-badge ride-badge" aria-hidden="true"></span>
   <div class="rail-info">
    <label><strong></strong><svg viewBox="0 0 16 16" width="15" height="15"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2"/></svg><select aria-label="Line and direction"></select></label>
    <span class="rail-status" aria-live="polite"></span>
   </div>
   <button type="button" class="rail-angle ride-alight" title="Get off (Enter)"></button>
   <button type="button" class="rail-angle ride-angle" title="Switch view (C)"></button>
  </div>`;
  view.append(pane);
  const el = (s) => pane.querySelector(s);
  const select = el("select");

  let now = null; // the transit clock, seconds of the day
  let ride = null; // { line, dir, stop, vehicle, alight, boarded }
  let lastPose = null;
  let moving = false;
  let crowdClock = 0;
  let viewIndex = 0,
    angle = 0,
    tilt = 0,
    range = 1;
  const silent = () => ({ ...lastPose, speed: 0, rpm: 900, slip: 0, impact: 0, throttle: 0, walking: true });

  // stops a line calls at, as { name, bn, x, z } in its own order.
  function stopsOf(line) {
    return line.kind === "metro" ? line.stations : line.stops;
  }
  function stopPoint(line, k) {
    if (line.kind === "metro") return line.stations[k];
    const st = line.stops[k];
    return { ...st, x: st.at[0], z: st.at[1] };
  }

  // the closest station or bus stop to a pose, with its boarding radius.
  function nearest(pose, only) {
    let best = null;
    if (only !== "bus")
    for (const st of metro.stations) {
      const d = Math.hypot(st.x - pose.x, st.z - pose.z);
      if (!best || d - METRO_BOARDING < best.distance - best.radius)
        best = { kind: "metro", line: metro, stop: st.index, distance: d, radius: METRO_BOARDING, en: st.name, bn: st.bn };
    }
    if (only !== "metro")
    for (const line of buses)
      for (const st of line.unique) {
        const d = Math.hypot(st.at[0] - pose.x, st.at[1] - pose.z);
        if (!best || d - BUS_BOARDING < best.distance - best.radius)
          best = { kind: "bus", line, stop: st.index, distance: d, radius: BUS_BOARDING, en: st.name, bn: st.bn || line.bn };
      }
    return best;
  }

  // the choices in the ticket: each line and direction, by its terminal.
  const choices = [];
  for (const line of [metro, ...buses])
    for (const dir of line.service.directions) {
      const list = stopsOf(line);
      const end = line.circular ? null : dir > 0 ? list.at(-1) : list[0];
      choices.push({ line, dir, label: line.circular ? line.name + " · circular" : line.name.replace("Dhaka Metro Rail ", "MRT ") + " · to " + end.name, end });
    }

  function board(line, stop, dir) {
    if (line.circular) dir = 1;
    const call = line.service.nextCall(stop, dir, now) ?? line.service.nextCall(stop, -dir, now);
    if (!call) return false;
    // trips advance the transit clock: the next service is half a minute away.
    if (call.arrive - now > 30) now = call.arrive - 25;
    ride = { line, dir: call.vehicle.dir, stop, vehicle: call.vehicle, alight: -1, boarded: false };
    viewIndex = 0;
    angle = tilt = 0;
    range = 1;
    select.replaceChildren();
    choices.forEach((c, i) => {
      if (c.line.kind === line.kind && (line.kind === "bus" ? c.line === line : true))
        select.add(new Option(c.label, i));
    });
    const index = choices.findIndex((c) => c.line === line && c.dir === ride.dir);
    select.value = String(index);
    pane.style.setProperty("--line", line.colour);
    el(".ride-badge").innerHTML = ICONS[line.kind];
    world.dataset.transit = line.kind;
    for (const tab of pane.querySelectorAll(".ride-tab")) tab.setAttribute("aria-pressed", String(tab.dataset.kind === line.kind));
    return true;
  }

  function open(candidate) {
    if (!lastPose || world.dataset.flight === "true" || !candidate) return;
    ensure();
    now ??= 12 * 3600;
    if (!ride) {
      home();
      rig.park(lastPose);
    }
    timePanel.close();
    sound.leaveStreet();
    const { line, stop } = candidate;
    // head away from a terminal, otherwise toward the far end of the line.
    const list = stopsOf(line);
    const dir = line.circular || stop < (list.length - 1) / 2 ? 1 : -1;
    if (!board(line, stop, dir)) return;
    pane.hidden = false;
    sound.activate(silent());
    redraw();
    focus();
    schedule();
  }

  function close() {
    if (!ride) return;
    ride = null;
    pane.hidden = true;
    delete world.dataset.transit;
    timePanel.close();
    rig.reset();
    rig.setMode("chase");
    sound.update(lastPose);
    renderer.shadowMap.needsUpdate = true;
    schedule();
    focus();
  }

  // step off on foot: at a station's street stairs or a stop's pavement.
  function ashore(line, k) {
    close();
    if (line.kind === "metro") {
      const [x, z, heading] = stationExits(line.stations[k])[0];
      journey("walk", x, z, heading);
    } else {
      const st = line.stops[k];
      const p = kerbside(line.route, st.s, 1, 6.5);
      journey("walk", p.x, p.z, Math.atan2(p.dx, -p.dz));
    }
    focus();
    schedule();
  }

  function state() {
    return ride ? ride.line.service.state(ride.vehicle, now) : null;
  }

  function getOff() {
    const s = state();
    if (!s) return;
    if (s.stop >= 0 && ride.boarded && s.stop !== ride.stop) return ashore(ride.line, s.stop);
    if (!ride.boarded) return close();
    if (s.next < 0) return;
    ride.alight = ride.alight === s.next ? -1 : s.next;
    redraw();
  }

  function redraw() {
    if (!ride) return;
    const s = state();
    const { line } = ride;
    const list = stopsOf(line);
    const choice = choices[+select.value];
    if (choice?.end) bilingual(el("strong"), "To " + choice.end.name, choice.end.bn);
    else bilingual(el("strong"), line.name, line.bn);
    const status = el(".rail-status");
    const off = el(".ride-alight");
    if (!ride.boarded) {
      const call = line.service.calls(ride.vehicle).find((c) => c.stop === ride.stop);
      const wait = Math.max(0, Math.round(call.arrive - now));
      const here = list[ride.stop];
      if (s && s.stop === ride.stop) bilingual(status, "Doors open at " + here.name + " · boarding", here.bn);
      else bilingual(status, "Next " + (line.kind === "metro" ? "train" : "bus") + " in " + Math.floor(wait / 60) + ":" + String(wait % 60).padStart(2, "0") + " · " + clockText(call.arrive), here.bn);
      text(off, "Leave " + (line.kind === "metro" ? "station" : "stop"));
      off.disabled = false;
    } else if (s) {
      const target = s.stop >= 0 ? s.stop : s.next;
      if (s.stop >= 0) bilingual(status, "At " + list[s.stop].name + (s.doors > 0 ? " · doors open" : ""), list[s.stop].bn);
      else if (s.next >= 0) bilingual(status, "Next · " + list[s.next].name, list[s.next].bn);
      const pending = ride.alight >= 0 && ride.alight === target;
      text(off, s.stop >= 0 && s.stop !== ride.stop ? "Get off" : pending ? "Stopping · " + list[target].name : "Get off at " + (list[s.next]?.name ?? "the end"));
      off.setAttribute("aria-pressed", String(pending));
      off.disabled = s.next < 0 && s.stop < 0;
    }
    text(el(".ride-angle"), "View · " + VIEWS[line.kind][viewIndex]);
  }

  function cycle() {
    if (!ride) return;
    viewIndex = (viewIndex + 1) % VIEWS[ride.line.kind].length;
    angle = tilt = 0;
    range = 1;
    redraw();
    focus();
    schedule();
  }

  el(".back-street").onclick = close;
  for (const tab of pane.querySelectorAll(".ride-tab"))
    tab.onclick = () => {
      if (ride?.line.kind === tab.dataset.kind || !lastPose) return;
      const next = nearest(lastPose, tab.dataset.kind);
      if (next && board(next.line, next.stop, next.line.circular || next.stop < (stopsOf(next.line).length - 1) / 2 ? 1 : -1)) redraw();
      focus();
      schedule();
    };
  el(".ride-alight").onclick = getOff;
  el(".ride-angle").onclick = cycle;
  select.onchange = () => {
    const c = choices[+select.value];
    const here = ride && (ride.boarded ? state()?.stop : ride.stop);
    board(c.line, here >= 0 ? here : 0, c.dir);
    redraw();
    focus();
    schedule();
  };

  // the train or bus a ride is following, posed for the camera.
  function metroFrame(s) {
    const front = metroScene.carPose(s.s, s.dir, 0);
    const back = metroScene.carPose(s.s, s.dir, CARS - 1);
    return { front, back, mid: metroScene.carPose(s.s, s.dir, 2) };
  }

  // before its trip starts, aim up the line from the stop it will call at.
  function waiting() {
    const stopS = ride.line.kind === "metro" ? metro.stations[ride.stop].s : ride.line.stops[ride.stop].s;
    return { s: stopS - ride.dir * 260, dir: ride.dir, stop: -1, next: ride.stop, doors: 0 };
  }

  function camera3(camera) {
    const s = state() ?? waiting();
    const line = ride.line;
    const mode = ride.boarded ? VIEWS[line.kind][viewIndex] : WAITING[line.kind];
    let from, at;
    if (line.kind === "metro") {
      const { front, back, mid } = metroFrame(s);
      const fx = Math.sin(front.yaw),
        fz = Math.cos(front.yaw);
      if (mode === "Cab") {
        from = [front.x + fx * 9.6, front.y + 2.25 + tilt * 3, front.z + fz * 9.6];
        const ahead = metro.route.at(s.s + s.dir * (PITCH * 2.5 + 80));
        at = [ahead.x + Math.sin(angle) * 40, metroScene.railY(s.s + s.dir * 150) + 1.5 - tilt * 30, ahead.z + Math.cos(angle) * 40];
      } else if (mode === "Platform") {
        // over the throat of the station, looking along the platforms to the train coming in.
        const st = metro.stations[ride.stop];
        const deck = metroScene.railY(st.s) + FLOOR;
        const u = s.dir * (PLATFORM / 2 + 14);
        from = [st.x + st.dx * u, deck + 4.6 + tilt * 6, st.z + st.dz * u];
        const v = -s.dir * 40;
        at = [st.x + st.dx * v + Math.sin(angle) * 20, deck + 1.0, st.z + st.dz * v + Math.cos(angle) * 20];
      } else if (mode === "Trackside") {
        // beside the viaduct past the station ahead, watching the train run in.
        const k = s.stop >= 0 ? s.stop : s.next >= 0 ? s.next : ride.stop;
        const st = metro.stations[k];
        const side = s.dir;
        const lx = st.dz,
          lz = -st.dx;
        const u = s.dir * (PLATFORM / 2 + 18);
        const deck = metroScene.railY(st.s) + FLOOR;
        from = [st.x + st.dx * u + lx * side * 17, deck + 2.5 + tilt * 10, st.z + st.dz * u + lz * side * 17];
        at = [mid.x, mid.y + 1.6, mid.z];
      } else {
        // low behind the last car, under a station's roof, a little to the outside.
        const reach = 26 * range;
        const yaw = back.yaw + angle;
        const out = s.dir * 1.6;
        from = [back.x - Math.sin(yaw) * reach + Math.cos(yaw) * out, back.y + 3.9 + tilt * reach, back.z - Math.cos(yaw) * reach - Math.sin(yaw) * out];
        at = [mid.x, mid.y + 1.5, mid.z];
      }
    } else {
      const p = busScene.pose(line, s);
      const fx = Math.sin(p.yaw),
        fz = Math.cos(p.yaw);
      if (mode === "Front") {
        // just ahead of the windscreen at the driver's eye.
        from = [p.x + fx * (BUS_LENGTH / 2 + 0.25), p.y + 2.3 + tilt * 2, p.z + fz * (BUS_LENGTH / 2 + 0.25)];
        at = [p.x + Math.sin(p.yaw + angle) * 40, p.y + 1.6 - tilt * 20, p.z + Math.cos(p.yaw + angle) * 40];
      } else if (mode === "Stop") {
        const k = s.stop >= 0 ? s.stop : s.next >= 0 ? s.next : ride.stop;
        const st = line.stops[k];
        const ahead = kerbside(line.route, st.s + s.dir * 16, s.dir, 4.6);
        from = [ahead.x, terrainHeight(ahead.x, ahead.z) + 2.1 + tilt * 6, ahead.z];
        at = [p.x, p.y + 1.4, p.z];
      } else {
        const reach = 15 * range;
        const yaw = p.yaw + angle;
        from = [p.x - Math.sin(yaw) * reach, p.y + 5.5 + tilt * reach, p.z - Math.cos(yaw) * reach];
        at = [p.x + fx * 6, p.y + 1.8, p.z + fz * 6];
      }
    }
    camera.position.set(...from);
    camera.up.set(0, 1, 0);
    camera.lookAt(...at);
    camera.fov = (mode === "Cab" || mode === "Front" ? 68 : 52) + clamp((1.2 - camera.aspect) * 34, 0, 26);
    camera.updateProjectionMatrix();
  }

  // draw every train near the eye, from the timetable.
  function drawTrains(eye, flight) {
    for (const t of trainPool) t.used = false;
    const reach = flight ? 9000 : 3200;
    const standing = new Map();
    for (const vehicle of metro.service.running(now)) {
      const s = metro.service.state(vehicle, now);
      if (!s) continue;
      if (s.stop >= 0) standing.set(s.stop * 2 + (s.dir > 0 ? 1 : 0), s);
      const mine = ride?.line === metro && ride.vehicle.start === vehicle.start && ride.vehicle.dir === vehicle.dir;
      const p = metro.route.at(s.s);
      if (!mine && Math.hypot(p.x - eye.x, p.z - eye.z) > reach) continue;
      let t = trainPool.find((x) => !x.used);
      if (!t) {
        t = { model: trains.create(), used: false };
        scene.add(t.model.group);
        trainPool.push(t);
      }
      t.used = true;
      t.model.update((k) => metroScene.carPose(s.s, s.dir, k), s.doors, 1);
    }
    for (const t of trainPool) t.model.group.visible = t.used;
    moving = trainPool.some((t) => t.used);
    // platform crowds at the stations being drawn, a few times a second.
    crowdClock += 1;
    if (crowdClock % 15) return;
    for (const [st, entry] of metroScene.built) {
      const headway = 420;
      const waiting = {};
      for (const side of [1, -1]) {
        const frac = (((now + st.index * 53 + (side > 0 ? 0 : 190)) % headway) + headway) % headway / headway;
        let n = 4 + 20 * frac;
        const train = standing.get(st.index * 2 + (side > 0 ? 1 : 0));
        if (train) n *= 1 - train.doors * 0.85;
        waiting[side] = n;
      }
      metroScene.crowd(entry, st, waiting);
    }
  }

  // where the session started. for its first minute no bus but the one being
  // ridden is shown there, so the first views of the street are the same every
  // time, as race events close their courses.
  let spawn = null,
    session = 0;
  const SPAWN_CLOSED = { seconds: 60, radius: 160 };
  // traffic: the street vehicles (deck/traffic.js), which the buses yield to.
  function update(pose, dt, flight, hour, camera, traffic = []) {
    lastPose = pose;
    now ??= (Number.isFinite(hour) ? hour : 12) * 3600;
    now += dt;
    session += dt;
    spawn ??= { x: pose.x, z: pose.z };
    if (flight && ride) close();
    warmup += dt;
    if (!metroScene && warmup < 4) return flight || pose;
    ensure();
    let eye = flight || pose;
    if (ride) {
      const s = state();
      if (s && s.stop === ride.stop && s.doors > 0.6) ride.called = true;
      if (!ride.boarded && ride.called && s && s.stop !== ride.stop) ride.boarded = true;
      if (!s && now < ride.vehicle.start) {
        camera3(camera);
        redraw();
        const st = stopPoint(ride.line, ride.stop);
        eye = { ...pose, x: st.x, z: st.z, speed: 0, walking: true, spectating: true };
      } else if (!s || s.done) {
        // the end of the line: everybody off.
        const list = stopsOf(ride.line);
        const end = ride.line.circular ? 0 : ride.dir > 0 ? list.length - 1 : 0;
        if (ride.boarded) ashore(ride.line, end);
        else board(ride.line, ride.stop, ride.dir);
      } else {
        if (ride.boarded && ride.alight >= 0 && s.stop === ride.alight && s.doors > 0.5) ashore(ride.line, ride.alight);
        else {
          const p = ride.line.kind === "metro" ? metro.route.at(s.s) : busScene.pose(ride.line, s);
          eye = { ...pose, x: p.x, z: p.z, speed: 0, walking: true, spectating: true };
          camera3(camera);
          redraw();
        }
      }
    }
    metroScene.update(eye, flight);
    drawTrains(eye, flight);
    const closed = session < SPAWN_CLOSED.seconds ? { ...spawn, radius: SPAWN_CLOSED.radius } : null;
    const street = { dt, player: flight ? null : pose, traffic: flight ? [] : traffic, closed };
    if (busScene.update(eye, now, flight, sunlight(hour ?? 12).lights, ride?.line.kind === "bus" ? ride : null, street)) moving = true;
    return eye;
  }

  const listening = new AbortController();
  window.addEventListener(
    "keydown",
    (e) => {
      if (!ride || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!world.contains(e.target instanceof Node ? e.target : document.body) && e.target !== document.body) return;
      if (e.target === select && !["Escape", "KeyB"].includes(e.code)) {
        e.stopPropagation();
        return;
      }
      if (e.key === "Escape" && !view.querySelector(".time-panel")?.hidden) return;
      if (["Enter", "Tab", "Space"].includes(e.code) && e.target.closest?.(".rail-view button")) return;
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === "KeyC") cycle();
      if (e.code === "Enter" || e.code === "KeyG") getOff();
      if (e.code === "Escape" || e.code === "KeyB") close();
    },
    { capture: true, signal: listening.signal },
  );
  world.addEventListener(
    "wheel",
    (e) => {
      if (ride) {
        range = clamp(range + e.deltaY * 0.001, 0.6, 1.8);
        e.preventDefault();
      }
    },
    { passive: false, signal: listening.signal },
  );

  return {
    metro,
    buses,
    nearest,
    open,
    close,
    update,
    get active() {
      return !!ride;
    },
    get moving() {
      return moving;
    },
    get kind() {
      return ride?.line.kind ?? "";
    },
    get clock() {
      return now;
    },
    // the buses on the street, as obstacles for street traffic.
    get vehicles() {
      return busScene?.obstacles ?? [];
    },
    get rider() {
      if (!ride) return null;
      const s = state() ?? waiting();
      const p = ride.line.kind === "metro" ? metro.route.at(s.s) : busScene.pose(ride.line, s);
      return { ...lastPose, x: p.x, z: p.z, speed: 0, walking: true, spectating: true };
    },
    // for checks and the map: the ride's state.
    get status() {
      const s = state();
      return ride ? { kind: ride.line.kind, line: ride.line.name, boarded: ride.boarded, stop: s?.stop, next: s?.next, view: VIEWS[ride.line.kind][viewIndex] } : null;
    },
    cycle,
    getOff,
    drag(dx, dy) {
      angle += dx * 0.005;
      tilt = clamp(tilt - dy * 0.003, -0.25, 0.8);
    },
    dispose() {
      listening.abort();
      for (const t of trainPool) t.model.dispose();
      trains?.dispose();
      metroScene?.dispose();
      busScene?.dispose();
      pane.remove();
    },
  };
}
