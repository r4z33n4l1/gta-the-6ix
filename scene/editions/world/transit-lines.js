import * as THREE from "./three.js";
import { sunlight } from "./time.js";

const modulo = (n, period) => ((n % period) + period) % period;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function trace(coords) {
  const points = [];
  let length = 0;
  for (let i = 0; i < coords.length; i += 2) {
    const p = { x: coords[i], z: coords[i + 1] };
    if (points.length) {
      const delta = distance(p, points.at(-1));
      if (!delta) continue;
      length += delta;
    }
    points.push({ ...p, m: length });
  }
  function at(m) {
    if (m <= 0) return points[0];
    if (m >= length) return points.at(-1);
    let lo = 0,
      hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].m > m) hi = mid;
      else lo = mid;
    }
    const a = points[lo],
      b = points[hi],
      t = (m - a.m) / (b.m - a.m);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }
  return { points, at, length };
}

// only compare stops and viaducts against nearby pieces of track.
function spatial(lines, radius) {
  const cells = new Map(),
    size = 400,
    bin = (n) => Math.floor(n / size),
    key = (x, z) => x * 65536 + z;
  for (const line of lines) {
    for (let i = 1; i < line.points.length; i++) {
      const a = line.points[i - 1],
        b = line.points[i];
      const edge = { a, line, dx: b.x - a.x, dz: b.z - a.z, length: b.m - a.m };
      for (let x = bin(Math.min(a.x, b.x) - radius); x <= bin(Math.max(a.x, b.x) + radius); x++)
        for (let z = bin(Math.min(a.z, b.z) - radius); z <= bin(Math.max(a.z, b.z) + radius); z++) {
          const id = key(x, z);
          if (!cells.has(id)) cells.set(id, []);
          cells.get(id).push(edge);
        }
    }
  }
  return ({ x, z }) => {
    const matches = new Map();
    for (const { a, line, dx, dz, length } of cells.get(key(bin(x), bin(z))) ?? []) {
      const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (length * length)));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (d < radius && d < (matches.get(line)?.d ?? Infinity)) matches.set(line, { d, m: a.m + length * t });
    }
    return matches;
  };
}

function services(data) {
  const bus = data.transit.some(([name]) => /^bus\b/i.test(name));
  const lines = data.transit.map(([name, color, points], i) => ({
    ...trace(points),
    name,
    color,
    bus,
    tram: /tram/i.test(name),
    stops: [],
    offset: 137 * i,
    period: bus ? 600 : 360,
  }));
  const near = spatial(lines, bus ? 160 : 90);
  const stops = [];
  for (const [id, [name, x, z]] of data.stations.entries()) {
    const stop = { name, x, z, links: [] };
    const routes = near(stop);
    if (!routes.size) continue;
    // join opposite platform records before assigning the ordered stops to each route.
    const shared = stops.find((s) => distance(s, stop) < (bus ? 38 : 64));
    if (!shared) stops.push(stop);
    for (const [line, { m, d }] of routes) {
      // a nearby track may be an express service bypassing this station.
      const membership = data.stationRoutes?.[id];
      if (membership && !membership.includes(line.name)) continue;
      line.stops.push({ stop: shared ?? stop, m, d });
    }
  }
  const active = [];
  for (const line of lines) {
    const sorted = line.stops.sort((a, b) => a.m - b.m);
    const ordered = [];
    for (const candidate of sorted) {
      const previous = ordered.at(-1);
      if (previous && (candidate.m - previous.m < 140 || previous.stop === candidate.stop)) {
        if (candidate.d < previous.d) ordered[ordered.length - 1] = candidate;
      } else ordered.push(candidate);
    }
    if (ordered.length < 2) continue;
    line.stops = ordered;
    line.speed = line.bus ? 8 : line.tram ? 10 : 17;
    line.dwell = line.bus ? 14 : 22;
    for (const [index, station] of ordered.entries()) {
      station.seconds = (station.m - ordered[0].m) / line.speed + index * line.dwell;
      station.stop.links.push({ line, index });
    }
    line.duration = ordered.at(-1).seconds;
    active.push(line);
  }
  return { lines: active, stops: stops.filter((s) => s.links.length) };
}

// the departure board and the rendered vehicles use the same clock and dwell times.
function runningTime(line, direction, seconds) {
  return modulo(seconds - line.offset - (direction < 0 ? line.period / 2 : 0), line.period);
}
function serviceList(stop, seconds) {
  const result = new Map();
  for (const { line, index } of stop.links) {
    const departure = line.stops[index].seconds;
    for (const direction of [1, -1]) {
      const end = direction === 1 ? line.stops.length - 1 : 0;
      if (index === end) continue;
      const at = direction === 1 ? departure : line.duration - departure;
      const wait = modulo(at + line.dwell - runningTime(line, direction, seconds), line.period);
      const terminal = line.stops[end].stop.name;
      const key = line.name + " " + terminal;
      if (!result.has(key) || wait < result.get(key).wait)
        result.set(key, { line, index, direction, end, terminal, wait });
    }
  }
  return Array.from(result.values()).sort((a, b) => a.wait - b.wait);
}

function trainPosition(line, direction, t) {
  const local = direction > 0 ? t : line.duration + line.dwell - t;
  let i = line.stops.length - 1;
  while (i > 0 && line.stops[i].seconds > local) i--;
  const s = line.stops[i];
  return s.m + Math.max(0, local - s.seconds - line.dwell) * line.speed;
}

// an underground station may project directly onto a road tunnel. look
// for the nearest surface street, then put the player beside the parked car.
function curb(stop, data, nearest) {
  if (stop.curb) return stop.curb;
  let road = nearest(stop.x, stop.z);
  if (!road || road.distance === Infinity) return;
  if (road.layer) {
    let best = 125;
    for (const radius of [20, 50, 100]) {
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const candidate = nearest(stop.x + radius * Math.cos(angle), stop.z + radius * Math.sin(angle));
        if (!candidate || candidate.layer || candidate.distance === Infinity) continue;
        const d = distance(stop, candidate);
        if (d < best) {
          best = d;
          road = candidate;
        }
      }
      if (best < radius) break;
    }
  }
  const co = Math.cos(road.heading),
    si = Math.sin(road.heading);
  const across = (stop.x - road.x) * co + (stop.z - road.z) * si;
  const side = across > 0 && !data.roads?.[road.r]?.[3] ? 1 : -1;
  const offset = ((road.width ?? 7) / 2 + (road.layer ? -0.4 : 0.25)) * side;
  stop.curb = {
    x: road.x + co * offset,
    z: road.z + si * offset,
    heading: side > 0 ? road.heading + Math.PI : road.heading,
    layer: road.layer,
  };
  return stop.curb;
}

function visuals(scene, data, network, height, nearest, signal) {
  const group = new THREE.Group();
  group.name = "Regional transit";
  scene.add(group);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.64 });
  const matrix = new THREE.Object3D(),
    color = new THREE.Color();
  const paths = (data.elevated ?? []).map(trace);
  const raised = spatial(paths, 10);
  const tiles = new Map();
  const tint = (ink) => color.set(ink);
  function batch(count, finish = material) {
    const mesh = new THREE.InstancedMesh(geometry, finish, count);
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    return mesh;
  }
  function box(mesh, x, y, z, w, h, l, yaw, ink, pitch = 0) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    matrix.position.set(x, y, z);
    matrix.scale.set(w, h, l);
    matrix.rotation.set(pitch, yaw, 0, "YXZ");
    matrix.updateMatrix();
    mesh.setMatrixAt(mesh.count, matrix.matrix);
    mesh.setColorAt(mesh.count++, tint(ink));
  }

  // batch the real elevated guideways in small neighborhoods and cull by distance.
  function viaduct(x, z, ...args) {
    const ix = Math.floor(x / 1600),
      iz = Math.floor(z / 1600),
      key = ix * 65536 + iz;
    if (!tiles.has(key)) tiles.set(key, { x: (ix + 0.5) * 1600, z: (iz + 0.5) * 1600, parts: [] });
    tiles.get(key).parts.push([x, args[0], z, ...args.slice(1)]);
  }
  for (const path of paths) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1],
        b = path.points[i];
      const count = Math.ceil((b.m - a.m) / 30);
      let prev = a;
      for (let j = 1; j <= count; j++) {
        const p = path.at(a.m + ((b.m - a.m) * j) / count);
        const x = (p.x + prev.x) / 2,
          z = (p.z + prev.z) / 2;
        const h0 = height(prev.x, prev.z),
          h1 = height(p.x, p.z);
        const y = (h0 + h1) / 2 + 8;
        const yaw = Math.atan2(p.x - prev.x, p.z - prev.z),
          len = distance(p, prev);
        const pitch = -Math.atan2(h1 - h0, len);
        viaduct(x, z, y - 0.5, 4.65, 1, Math.hypot(len, h1 - h0) + 0.25, yaw, 0x7d868a, pitch);
        for (const side of [-1, 1])
          viaduct(
            x + Math.cos(yaw) * side * 0.78,
            z - Math.sin(yaw) * side * 0.78,
            y + 0.07,
            0.15,
            0.15,
            len + 0.15,
            yaw,
            0x353d43,
            pitch,
          );
        prev = p;
      }
    }
    for (let m = 12; m < path.length; m += 26) {
      const { x, z } = path.at(m);
      viaduct(x, z, height(x, z) + 3.5, 1.55, 7.6, 1.55, 0, 0x8c9393);
    }
  }
  for (const tile of tiles.values()) {
    tile.mesh = batch(tile.parts.length);
    for (const part of tile.parts) box(tile.mesh, ...part);
    tile.parts = null;
  }
  const moving = batch(5500);
  // a single emissive batch for the whole bus fleet, independent of street lamps.
  const busLights = network.lines.some((line) => line.bus)
    ? batch(3600, new THREE.MeshBasicMaterial({ toneMapped: false }))
    : null;
  const signs = batch(720);
  let last = { x: Infinity, z: Infinity };
  function vehicle(line, m, dir, raisedTrack, car, origin) {
    const p = line.at(m);
    const front = line.at(m + dir * 3),
      back = line.at(m - dir * 3);
    const yaw = Math.atan2(front.x - back.x, front.z - back.z);
    const x = Math.sin(yaw),
      z = Math.cos(yaw);
    const y = height(p.x, p.z) + (raisedTrack ? 8.2 : 0.14);
    const length = line.bus ? 10.5 : line.tram ? 11.2 : 16.6;
    function part(side, up, along, w, h, l, ink, batch = moving) {
      box(batch, p.x + x * along + z * side, y + up, p.z + z * along - x * side, w, h, l, yaw, ink);
    }
    part(0, 0.87, 0, 2.56, 1.24, length, 0xd2d5d4);
    part(0, 1.85, 0, 2.52, 1.06, length, 0x172d3b);
    part(0, 2.6, 0, 2.58, 0.48, length, 0xe0e0dd);
    part(0, 1.24, 0, 2.62, 0.32, length + 0.04, line.color);
    part(0, 2.92, 0, 1.9, 0.21, length * 0.55, 0xa3adb1);
    for (let k = -2; k <= 2; k++) part(0, 1.92, (k * length) / 5.1, 2.6, 1.04, 0.18, 0xbfc6c6);
    if (line.bus) {
      const half = length * 0.5;
      const trim = 0x1b242d;
      // keep the running lights at distance. the cabin and lens housings
      // are only needed when the vehicle is large enough to see inside.
      const near = distance(p, origin) < 260;
      if (near) part(0, 0.19, 0, 2.2, 0.25, length - 0.42, 0x11131a);
      for (const side of [-1, 1]) {
        for (const axle of [-1, 1]) part(side * 1.12, 0.27, axle * length * 0.315, 0.4, 0.83, 1.13, 0x101216);
        part(side * 0.96, 0.76, half + 0.04, 0.47, 0.13, 0.09, 0xfff3d8, busLights);
        part(side * 1.08, 0.82, -half - 0.045, 0.18, 0.29, 0.08, 0xff1a09, busLights);
        part(side * 1.268, 1.98, 0, 0.01, 0.64, length - 0.46, 0x846d51, busLights);
        if (!near) continue;
        part(side * 1.08, 0.78, -half - 0.02, 0.25, 0.59, 0.04, trim);
        part(side * 1.08, 0.59, -half - 0.05, 0.18, 0.09, 0.08, 0xffb046, busLights);
        part(side * 1.095, 2.71, -half - 0.034, 0.21, 0.055, 0.08, 0xff210e, busLights);
        part(side * 1.27, 2.23, 0, 0.012, 0.04, length - 0.5, 0xffe3b4, busLights);
      }
      if (near) {
        // recess the rear glass behind the frame, seat backs and handrails.
        part(0, 1.91, -half - 0.01, 2.32, 0.88, 0.034, 0x41372f, busLights);
        part(0, 2.1, -half - 0.016, 2.3, 0.32, 0.034, 0x6c5c45, busLights);
        part(0, 1.88, -half - 0.019, 0.33, 0.7, 0.034, 0x161f24);
        part(0, 2.245, -half - 0.035, 2.23, 0.058, 0.018, 0xffdfb0, busLights);
        part(0, 1.97, -half - 0.04, 2.32, 0.035, 0.025, trim);
        for (const side of [-1, 1]) {
          part(side * 0.47, 1.86, -half - 0.04, 0.026, 0.77, 0.028, 0xffb857, busLights);
          for (const seat of [0.34, 0.79]) part(side * seat, 1.6, -half - 0.047, 0.38, 0.29, 0.035, trim);
        }
        for (let i = 0; i < 5; i++) part(0, 0.59 + i * 0.088, -half - 0.015, 1.44, 0.045, 0.04, trim);
        part(0, 0.34, -half - 0.03, 2.56, 0.19, 0.12, trim);
        part(0, 0.4, -half - 0.108, 0.49, 0.125, 0.04, 0x958d7a, busLights);
        part(0, 2.48, -half - 0.016, 1.04, 0.045, 0.04, 0xff240f, busLights);
      }
      return;
    }
    for (const end of [-1, 1]) {
      part(0, 0.33, end * length * 0.31, 2.64, 0.55, 1.25, 0x171c25);
      if (!car) part(0, 0.76, end * (length / 2 + 0.04), 2, 0.18, 0.1, end > 0 ? 0xfffbd0 : 0xcd3933);
    }
  }
  function update(pose, seconds, flight, hour) {
    const origin = flight ?? pose;
    const reach = flight ? 7000 : 2700;
    for (const tile of tiles.values()) tile.mesh.visible = distance(tile, origin) < reach;
    if (distance(last, pose) > 130) {
      signs.count = 0;
      for (const stop of network.stops) {
        if (distance(stop, pose) > 650) continue;
        const road = curb(stop, data, nearest);
        if (!road || road.layer) continue;
        const x = road.x - Math.cos(road.heading),
          z = road.z - Math.sin(road.heading),
          y = height(x, z);
        const yaw = -road.heading;
        box(signs, x, y + 1.65, z, 0.105, 3.3, 0.105, yaw, 0x38444d);
        box(signs, x, y + 0.31, z, 0.24, 0.64, 0.24, yaw, 0x303e48);
        box(signs, x, y + 3.1, z, 0.9, 0.87, 0.18, yaw, 0x14202a);
        box(signs, x, y + 3.1, z, 0.77, 0.73, 0.21, yaw, stop.links[0].line.color);
        box(signs, x, y + 2.48, z, 0.7, 0.28, 0.13, yaw, 0xeff4fa);
        box(signs, x, y + 2.5, z, 0.58, 0.05, 0.15, yaw, 0x194052);
      }
      last = { x: pose.x, z: pose.z };
      signs.instanceMatrix.needsUpdate = true;
      if (signs.instanceColor) signs.instanceColor.needsUpdate = true;
    }
    signs.visible = !flight;
    moving.count = 0;
    if (busLights) {
      busLights.count = 0;
      busLights.material.color.setScalar(0.13 + 0.87 * sunlight(hour).lights);
    }
    if (flight?.y > 1800) return;
    for (const line of network.lines)
      for (const dir of [1, -1]) {
        const duration = line.duration + line.dwell;
        for (let t = runningTime(line, dir, seconds); t < duration; t += line.period) {
          const m = trainPosition(line, dir, t);
          const p = line.at(m);
          if (distance(p, origin) > 1500) continue;
          const high = raised(p).size > 0;
          if (!high && !line.bus && !line.tram) continue;
          for (let k = 0; k < (line.bus ? 1 : 3); k++) {
            const at = m - k * dir * (line.tram ? 11.8 : 17.3);
            if (at < 0 || at > line.length || (high && k && !raised(line.at(at)).size)) break;
            vehicle(line, at, dir, high, k, origin);
          }
        }
      }
    if (busLights?.count) {
      busLights.instanceMatrix.needsUpdate = busLights.instanceColor.needsUpdate = true;
    }
    moving.instanceMatrix.needsUpdate = true;
    if (moving.instanceColor) moving.instanceColor.needsUpdate = true;
  }
  signal.addEventListener(
    "abort",
    () => {
      group.removeFromParent();
      for (const mesh of group.children) mesh.dispose();
      geometry.dispose();
      busLights?.material.dispose();
      material.dispose();
    },
    { once: true },
  );
  return update;
}

export function createTransitLines({
  scene,
  data,
  height,
  view,
  signal,
  travel,
  nearest,
  available = () => true,
}) {
  if (!data.transit?.length || !data.stations?.length) return () => {};
  const network = services(data);
  if (!network.stops.length) return () => {};
  const render = visuals(scene, data, network, height, nearest, signal);
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.href = new URL("transit-lines.css", import.meta.url).href;
  document.head.append(sheet);
  const root = document.createElement("div");
  root.className = "metro-service";
  root.innerHTML = `
   <button type="button" class="metro-near" hidden><kbd>B</kbd><span></span></button>
   <aside aria-label="Transit" hidden>
     <header><div><small></small><h2></h2></div><button type="button" class="metro-close" aria-label="Close transit">×</button></header>
     <div class="metro-note"></div><div class="metro-list"></div>
     <footer>Simulated service · Trips advance the timetable</footer>
   </aside>`;
  view.append(root);
  const el = (selector) => root.querySelector(selector);
  const panel = el("aside"),
    nearby = el(".metro-near"),
    list = el(".metro-list");
  let now,
    pose,
    flight,
    stop,
    near,
    direction,
    arrived = false,
    lastMinute = -1;
  const fmt = (seconds) => {
    const m = Math.floor(modulo(seconds, 86400) / 60);
    return (
      Math.floor(m / 60)
        .toString()
        .padStart(2, "0") +
      ":" +
      (m % 60).toString().padStart(2, "0")
    );
  };
  function row(title, description, suffix, color, select) {
    const button = document.createElement("button");
    button.type = "button";
    button.style.setProperty("--line", color);
    button.innerHTML = "<span><b></b><small></small></span><em></em>";
    button.querySelector("b").textContent = title;
    button.querySelector("small").textContent = description;
    button.querySelector("em").textContent = suffix;
    button.onclick = select;
    list.append(button);
  }
  function close() {
    panel.hidden = true;
    delete view.dataset.transitOpen;
    arrived = false;
    direction = null;
  }
  function reach(target) {
    const road = curb(target, data, nearest);
    if (!road) {
      el(".metro-note").textContent = "No accessible street at this stop.";
      return;
    }
    travel("walk", road.x, road.z, road.heading);
    arrived = true;
    stop = target;
    direction = null;
    show();
  }
  function show() {
    const scroll = list.scrollTop;
    list.replaceChildren();
    const bus = stop.links[0].line.bus;
    el("h2").textContent = stop.name;
    el("header small").textContent = direction
      ? direction.line.name
      : arrived
        ? "Arrived · Transfer or exit"
        : bus
          ? "Bus stop"
          : "Station";
    const note = el(".metro-note");
    if (!arrived && distance(pose, stop) > 150) {
      const metres = distance(pose, stop);
      note.textContent = "Nearest " + (bus ? "bus stop" : "station");
      row(
        "Go to stop",
        "Arrive on foot",
        metres > 1000 ? (metres / 1000).toFixed(1) + " km" : Math.round(metres) + " m",
        "#90e8c6",
        () => reach(stop),
      );
    } else if (direction) {
      const { line, index, direction: sign, end, wait } = direction;
      note.textContent = "Choose a stop. You’ll arrive on foot.";
      row("All departures", line.name + " toward " + direction.terminal, "Back", line.color, () => {
        direction = null;
        show();
        list.scrollTop = 0;
      });
      const departure = line.stops[index].seconds;
      for (let i = index + sign; i !== end + sign; i += sign) {
        const next = line.stops[i];
        const trip = Math.abs(next.seconds - departure) - line.dwell;
        const transfers = [
          ...new Set(next.stop.links.map((q) => q.line.name).filter((name) => name !== line.name)),
        ];
        const label = transfers.length
          ? "Change for " + transfers.join(", ")
          : Math.max(1, Math.round(trip / 60)) + " min on " + line.name;
        row(next.stop.name, label, "Ride", line.color, () => {
          now += wait + trip;
          reach(next.stop);
        });
      }
    } else {
      note.textContent = "Departures · " + fmt(now);
      for (const service of serviceList(stop, now)) {
        const { line, terminal, wait } = service;
        row(
          line.name,
          "Toward " + terminal,
          wait < 30 ? "Due" : Math.ceil(wait / 60) + " min",
          line.color,
          () => {
            direction = service;
            show();
            list.scrollTop = 0;
          },
        );
      }
    }
    list.scrollTop = scroll;
  }
  function toggle() {
    if (!panel.hidden) return close();
    if (!near || flight || !available()) return;
    stop = near;
    arrived = false;
    panel.hidden = false;
    nearby.hidden = true;
    view.dataset.transitOpen = "true";
    show();
    list.scrollTop = 0;
    el(".metro-close").focus({ preventScroll: true });
  }
  el(".metro-close").onclick = close;
  nearby.onclick = toggle;
  for (const type of ["pointerdown", "click", "wheel"]) {
    root.addEventListener(type, (e) => e.stopPropagation(), { signal });
  }
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.target.closest?.("textarea,input,[contenteditable]"))
        return;
      if (e.code === "KeyB" && (!panel.hidden || (!flight && near && available() && !view.dataset.jettyNear))) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (!e.repeat) toggle();
      } else if (!panel.hidden) {
        e.stopImmediatePropagation();
        if (e.code === "Escape") {
          e.preventDefault();
          close();
        }
      }
    },
    { capture: true, signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      close();
      root.remove();
      sheet.remove();
    },
    { once: true },
  );

  let last = { x: Infinity, z: Infinity };
  function update(p, dt, hour, inFlight) {
    pose = p;
    flight = inFlight;
    now ??= (Number.isFinite(hour) ? hour : 12) * 3600;
    now += dt;
    render(pose, now, flight, hour);
    if (flight) {
      if (!panel.hidden) close();
      nearby.hidden = true;
      return;
    }
    if (!panel.hidden) {
      if (!direction && Math.floor(now / 60) !== lastMinute) {
        lastMinute = Math.floor(now / 60);
        show();
      }
      return;
    }
    if (distance(last, pose) > 8) {
      near = network.stops.reduce((a, s) => (distance(pose, a) < distance(pose, s) ? a : s));
      last = { x: p.x, z: p.z };
      el(".metro-near span").textContent = near.name;
    }
    const showPrompt = distance(near, pose) < 105 && Math.abs(pose.speed || 0) < 4 && available();
    if (nearby.hidden === showPrompt) nearby.hidden = !showPrompt;
  }
  Object.defineProperty(update, "open", { get: () => !panel.hidden });
  return update;
}
