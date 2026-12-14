import * as T from "./three.js";
import { line6 } from "./metro-line.js";
import { lineService, metroHeadway } from "./line-service.js";
import { Builder, flat, path, place, signTexture, signPlane, release, noise } from "./transit-kit.js";

// mrt line 6 on its viaduct, uttara north to motijheel, along the alignment of
// its openstreetmap route relation. stations, platforms, platform screen doors,
// concourses, street stairs and trains are built here from primitives: an
// original model in a generic livery, with no operator logo or artwork.
// the timetable is simulated from the published headways (line-service.js).

export const RAIL = line6.railHeight; // rail level above the street
const FLOOR = 1.1; // platform and car floor above the rail
const CONCOURSE = 7.0;
const TRACK = 2.05; // each track's offset from the alignment
const CAR = 22.0;
const PITCH = 22.8;
export const CARS = 6;
const PLATFORM = 150;
const DOORS = [-7.5, -2.5, 2.5, 7.5];
const TILE = 640;
const tone = {
  concrete: "#c4bfb3",
  shade: "#9c978c",
  girder: "#b0aa9d",
  rail: "#5a5550",
  sleeper: "#77716a",
  steel: "#4e555b",
  glass: "#7fa6b3",
  floor: "#d8d2c4",
  tactile: "#e2b93b",
  roof: "#e7e5df",
  body: "#e9ecec",
  window: "#1d2a33",
  door: "#cfd4d4",
  bogie: "#25292c",
  people: ["#d0463d", "#2f5d8f", "#e3b23c", "#4f8a3b", "#7a4b8f", "#f0ede6", "#24272b", "#c46a2c", "#1f7b77", "#b03a6a"],
};

// the line as a route: path, stations at distance s, and the timetable.
export function metroLine() {
  const route = path(line6.path);
  const stations = line6.stations.map((st, i) => {
    const p = route.at(st.s);
    return { ...st, index: i, x: p.x, z: p.z, dx: p.dx, dz: p.dz };
  });
  const service = lineService({
    length: route.length,
    stops: stations.map((st) => st.s),
    cruise: 15,
    accel: 0.8,
    dwell: 40,
    headway: metroHeadway,
    open: [7 * 3600, 22 * 3600 + 10 * 60],
  });
  return { kind: "metro", name: line6.name, bn: line6.bn, colour: line6.colour, route, stations, service };
}

// the left of travel: local +x for trains toward motijheel. dhaka runs on the left.
export const trackOffset = (dir) => (dir > 0 ? TRACK : -TRACK);

// where a station's street stairs meet the pavement, as [x, z, heading]: four
// generated flights, one at each corner, plus the mapped entrance points.
export function stationExits(station) {
  const { x, z, dx, dz } = station;
  const lx = dz,
    lz = -dx; // local +x in world terms
  const exits = [];
  for (const [u, side] of [
    [-1, 1],
    [1, -1],
    [1, 1],
    [-1, -1],
  ]) {
    const along = u * 58,
      across = side * 12.5;
    exits.push([x + dx * along + lx * across, z + dz * along + lz * across, Math.atan2(dx * u, -dz * u)]);
  }
  for (const [k, ex, ez] of line6.entrances) if (k === station.index) exits.push([ex, ez, Math.atan2(x - ex, -(z - ez))]);
  return exits;
}

// a train car in its local frame: +z forward, floor at y = 0 on the rail
// plus FLOOR; cab cars get a raked nose at +z.
function carGeometry(cab, colour) {
  const b = new Builder();
  const half = CAR / 2;
  const body = cab ? CAR - 2.4 : CAR;
  const mid = cab ? -1.2 : 0;
  b.box(tone.body, 2.9, 0.9, body, place(0, 0, mid));
  b.box(colour, 2.92, 0.32, body, place(0, 0.9, mid));
  b.box(tone.window, 2.9, 1.05, body, place(0, 1.22, mid));
  b.box(tone.body, 2.9, 0.75, body, place(0, 2.27, mid));
  b.box("#d6dada", 2.6, 0.18, body - 0.6, place(0, 3.0, mid));
  // underframe and bogies.
  b.box(tone.bogie, 2.5, 0.75, body - 2, place(0, -0.95, mid));
  for (const k of [-1, 1]) {
    b.box(tone.bogie, 2.4, 0.55, 2.6, place(0, -1.1, mid + k * (body / 2 - 3.2)));
    for (const w of [-0.9, 0.9]) for (const side of [-1, 1]) b.cylinder("#1b1d1f", 0.43, 0.15, place(side * 0.75, -0.65, mid + k * (body / 2 - 3.2) + w, 0, 0, Math.PI / 2), 10);
  }
  // door frames on both sides, the leaves are separate and slide.
  for (const side of [-1, 1]) for (const d of DOORS) b.box("#9aa2a4", 0.04, 2.0, 1.5, place(side * 1.47, 0.02, d));
  // pantograph on the middle cars.
  if (!cab && colour) {
    b.box(tone.steel, 1.6, 0.12, 2.2, place(0, 3.2, 0));
    b.box(tone.steel, 0.08, 0.9, 0.08, place(0, 3.2, 0.4, 0, -0.6));
    b.box(tone.steel, 1.4, 0.06, 0.25, place(0, 3.95, 0.55));
  }
  if (cab) {
    // a raked nose: lower body, sloped windscreen, then the roof cap.
    b.box(tone.body, 2.9, 1.22, 2.4, place(0, 0, half - 1.2));
    b.box(colour, 2.92, 0.32, 2.4, place(0, 0.9, half - 1.2));
    b.box(tone.window, 2.7, 1.9, 0.12, place(0, 1.22, half - 1.0, 0, -0.42));
    b.box(tone.body, 2.9, 0.5, 1.2, place(0, 2.5, half - 1.9));
    b.box("#2a2f33", 2.4, 0.3, 0.1, place(0, 2.7, half - 1.3));
  }
  return b.geometry();
}

// the three-car half of a train is two cab variants and the middle; each train
// is a group of six cars sharing these geometries, plus door leaves.
export function createTrainKit(colour = line6.colour) {
  const material = flat({ roughness: 0.5, metalness: 0.2 });
  const lights = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const cab = carGeometry(true, colour);
  const middle = carGeometry(false, colour);
  const lamp = new Builder();
  for (const side of [-0.95, 0.95]) lamp.box("#fff6dc", 0.4, 0.14, 0.08, place(side, 0.35, CAR / 2 + 0.01));
  lamp.box("#ffb347", 1.4, 0.22, 0.06, place(0, 2.62, CAR / 2 - 1.24));
  const lampGeometry = lamp.geometry();
  const leaf = new T.BoxGeometry(0.05, 1.95, 0.74);
  const leafMaterial = new T.MeshStandardMaterial({ color: tone.door, roughness: 0.4, metalness: 0.3 });
  function create() {
    const group = new T.Group();
    const cars = [];
    for (let k = 0; k < CARS; k++) {
      const car = new T.Group();
      const end = k === 0 || k === CARS - 1;
      car.add(new T.Mesh(end ? cab : middle, material));
      if (end) car.add(new T.Mesh(lampGeometry, lights));
      group.add(car);
      cars.push(car);
    }
    const leaves = new T.InstancedMesh(leaf, leafMaterial, CARS * DOORS.length * 4);
    leaves.frustumCulled = false;
    group.add(leaves);
    const m = new T.Matrix4();
    const q = new T.Quaternion();
    const one = new T.Vector3(1, 1, 1);
    const local = new T.Vector3();
    // place each car on the track: pose(k) -> { x, y, z, yaw, pitch }.
    function update(pose, doors, side) {
      let n = 0;
      for (let k = 0; k < CARS; k++) {
        const p = pose(k);
        const car = cars[k];
        car.position.set(p.x, p.y, p.z);
        car.rotation.set(p.pitch, p.yaw + (k === CARS - 1 ? Math.PI : 0), 0, "YXZ");
        // the leaves on the platform side part by up to 0.72 m each.
        const flip = k === CARS - 1 ? -1 : 1;
        car.updateMatrix();
        for (const s of [-1, 1])
          for (const d of DOORS)
            for (const leafSide of [-1, 1]) {
              const open = s * flip === side ? doors * 0.72 : 0;
              local.set(s * 1.48, 1.0, d + leafSide * (0.37 + open)).applyMatrix4(car.matrix);
              q.setFromEuler(car.rotation);
              m.compose(local, q, one);
              leaves.setMatrixAt(n++, m);
            }
      }
      if (n) leaves.instanceMatrix.needsUpdate = true;
    }
    return {
      group,
      update,
      dispose() {
        group.removeFromParent();
        leaves.dispose();
      },
    };
  }
  return {
    create,
    lights,
    dispose() {
      for (const g of [cab, middle, lampGeometry, leaf]) g.dispose();
      for (const x of [material, lights, leafMaterial]) x.dispose();
    },
  };
}

// the elevated line: viaduct, piers and catenary along the whole route, then
// stations built when the eye comes near.
export function createMetroScene(scene, line, height) {
  const group = new T.Group();
  group.name = "MRT Line 6";
  scene.add(group);
  const material = flat({ roughness: 0.82, side: T.DoubleSide });
  const { route, stations } = line;
  // the rail level follows the ground, smoothed over 300 m, plus RAIL.
  const step = 25;
  const samples = [];
  for (let s = 0; s <= route.length + step; s += step) {
    const p = route.at(s);
    samples.push(height(p.x, p.z));
  }
  const smooth = samples.map((_, i) => {
    let sum = 0,
      n = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(samples.length - 1, i + 6); k++, n++) sum += samples[k];
    return sum / n;
  });
  const datum = (s) => {
    const f = Math.max(0, Math.min(samples.length - 1.001, s / step));
    const i = Math.floor(f);
    return smooth[i] + (smooth[i + 1] - smooth[i]) * (f - i);
  };
  const railY = (s) => datum(s) + RAIL;
  const tiles = new Map();
  const tile = (x, z) => {
    const key = Math.floor(x / TILE) * 4096 + Math.floor(z / TILE);
    if (!tiles.has(key)) tiles.set(key, { x: (Math.floor(x / TILE) + 0.5) * TILE, z: (Math.floor(z / TILE) + 0.5) * TILE, b: new Builder() });
    return tiles.get(key);
  };
  const inStation = (s) => stations.some((st) => Math.abs(st.s - s) < PLATFORM / 2 + 6);
  for (let s = 0; s < route.length; s += 12) {
    const e = Math.min(route.length, s + 12);
    const a = route.at(s),
      c = route.at(e);
    const ya = railY(s) - 0.35,
      yc = railY(e) - 0.35;
    const { b } = tile((a.x + c.x) / 2, (a.z + c.z) / 2);
    const lx = a.dz,
      lz = -a.dx;
    const edge = (p, y, o, up = 0) => [p.x + lx * o, y + up, p.z + lz * o];
    // the u-girder: deck, outer webs and soffit.
    b.quad(tone.sleeper, edge(a, ya, 4.6), edge(a, ya, -4.6), edge(c, yc, -4.6), edge(c, yc, 4.6));
    for (const side of [1, -1]) {
      b.quad(tone.girder, edge(a, ya, side * 4.8, -1.8), edge(c, yc, side * 4.8, -1.8), edge(c, yc, side * 4.8, 1.0), edge(a, ya, side * 4.8, 1.0));
      b.quad(tone.concrete, edge(a, ya, side * 4.8, 1.0), edge(c, yc, side * 4.8, 1.0), edge(c, yc, side * 4.5, 1.0), edge(a, ya, side * 4.5, 1.0));
      b.quad(tone.girder, edge(a, ya, side * 4.5, 0), edge(c, yc, side * 4.5, 0), edge(c, yc, side * 4.5, 1.0), edge(a, ya, side * 4.5, 1.0));
    }
    b.quad(tone.shade, edge(a, ya, -4.8, -1.8), edge(a, ya, 4.8, -1.8), edge(c, yc, 4.8, -1.8), edge(c, yc, -4.8, -1.8));
    // two tracks of two rails each.
    for (const track of [TRACK, -TRACK])
      for (const r of [-0.72, 0.72]) {
        const o = track + r;
        b.quad(tone.rail, edge(a, ya, o - 0.05, 0.38), edge(a, ya, o + 0.05, 0.38), edge(c, yc, o + 0.05, 0.38), edge(c, yc, o - 0.05, 0.38));
      }
    // piers every 36 m, and catenary masts every 48 m, outside stations.
    const yaw = Math.atan2(a.dx, a.dz);
    if (Math.floor(s / 36) !== Math.floor(e / 36) && !inStation(s)) {
      const g = height(c.x, c.z);
      b.cylinder(tone.concrete, 1.05, ya - 1.8 - g - 1.2, place(c.x, g - 0.1, c.z), 14);
      b.box(tone.shade, 6.6, 1.3, 2.4, place(c.x, ya - 1.8 - 1.3, c.z, yaw));
    }
    if (Math.floor(s / 48) !== Math.floor(e / 48) && !inStation(s))
      for (const side of [1, -1]) {
        const foot = edge(c, yc, side * 4.65, 1.0);
        b.box(tone.steel, 0.22, 6.2, 0.22, place(foot[0], foot[1], foot[2]));
        b.box(tone.steel, 2.9, 0.1, 0.1, place(foot[0] - lx * side * 1.4, foot[1] + 5.6, foot[2] - lz * side * 1.4, yaw + Math.PI / 2));
      }
    // the contact wires over each track.
    for (const track of [TRACK, -TRACK]) b.quad(tone.steel, edge(a, ya, track - 0.02, 5.6), edge(a, ya, track + 0.02, 5.6), edge(c, yc, track + 0.02, 5.6), edge(c, yc, track - 0.02, 5.6));
  }
  for (const t of tiles.values()) {
    t.mesh = t.b.mesh(material);
    t.b = null;
    group.add(t.mesh);
  }

  // stations are built near the eye and freed far from it.
  const built = new Map();
  function station(st) {
    const g = new T.Group();
    const b = new Builder();
    const y0 = datum(st.s);
    const rail = railY(st.s);
    const deck = rail + FLOOR;
    const half = PLATFORM / 2;
    // concourse slab, floor, glazed walls and ticket gates.
    b.box(tone.shade, 22, 0.8, 118, place(0, y0 + CONCOURSE - 0.8, 0));
    b.box(tone.floor, 21.4, 0.05, 116, place(0, y0 + CONCOURSE, 0));
    for (const side of [1, -1]) b.box(tone.glass, 0.12, 4.0, 110, place(side * 10.8, y0 + CONCOURSE, 0));
    for (let k = -5; k <= 5; k++) b.box("#8f969b", 0.3, 1.0, 1.1, place(k * 1.4, y0 + CONCOURSE, -6));
    b.box("#5c646a", 4.0, 1.1, 0.7, place(-8, y0 + CONCOURSE, 8)); // ticket office
    // portal frames: columns from the street through the concourse to the roof.
    for (let u = -half + 6; u <= half - 6; u += 12)
      for (const side of [1, -1]) b.box(tone.concrete, 1.0, deck + 6.2 - y0, 1.0, place(side * 9.6, y0 - 0.1, u));
    for (let u = -half + 6; u <= half - 6; u += 24) b.box(tone.concrete, 20.2, 1.2, 1.6, place(0, y0 + CONCOURSE - 2.0, u));
    // side platforms with a tactile edge, the back wall and benches.
    for (const side of [1, -1]) {
      b.box(tone.shade, 5.2, FLOOR + 0.4, PLATFORM, place(side * 6.15, rail - 0.4, 0));
      b.box(tone.floor, 5.2, 0.04, PLATFORM, place(side * 6.15, deck, 0));
      b.box(tone.tactile, 0.6, 0.045, PLATFORM, place(side * 4.15, deck, 0));
      b.box("#c9ccc8", 0.25, 3.4, PLATFORM, place(side * 8.9, deck, 0));
      for (let u = -half + 15; u < half; u += 30) b.box("#6d757b", 0.5, 0.45, 2.4, place(side * 8.1, deck, u));
      // stairs between platform and concourse.
      for (const u of [-28, 28]) {
        const rise = deck - y0 - CONCOURSE,
          run = 10;
        const pitch = Math.sign(u) * Math.atan2(rise, run);
        b.box("#9a958b", 2.0, 0.3, Math.hypot(rise, run), place(side * 7.4, y0 + CONCOURSE + rise / 2 - 0.15, u, 0, pitch));
        b.box("#5e666b", 2.4, 1.0, 0.08, place(side * 7.4, deck, u - Math.sign(u) * (run / 2 + 0.2)));
      }
    }
    // half-height platform screen doors: fixed panels with gaps at the car doors.
    const gaps = [];
    for (let k = 0; k < CARS; k++) for (const d of DOORS) gaps.push((k - (CARS - 1) / 2) * PITCH + d);
    for (const side of [1, -1]) {
      let u = -half + 2;
      while (u < half - 2) {
        const gap = gaps.find((g) => Math.abs(g - (u + 0.9)) < 1.0);
        if (!gap) b.box(tone.glass, 0.08, 1.55, 1.75, place(side * 3.72, deck, u + 0.9));
        b.box("#9aa2a4", 0.12, 1.62, 0.1, place(side * 3.72, deck, u));
        u += 1.8;
      }
    }
    // the roof over both platforms.
    for (const [o, w, tilt] of [
      [0, 9, 0],
      [8, 8, -0.18],
      [-8, 8, 0.18],
    ])
      b.box(tone.roof, w, 0.3, PLATFORM + 6, place(o, deck + 6.2 - Math.abs(o) * 0.12, 0, 0, 0, tilt));
    // street stairs down from the concourse, each with a canopy.
    for (const [u, side] of [
      [-1, 1],
      [1, -1],
      [1, 1],
      [-1, -1],
    ]) {
      const rise = CONCOURSE;
      const run = rise / Math.tan(0.58);
      b.box("#a8a296", 2.4, 0.35, Math.hypot(run, rise), place(side * 12.5, y0 + rise / 2 - 0.2, u * (52 + run / 2 - 6), 0, u * 0.58));
      b.box("#7e858a", 2.8, 0.12, run, place(side * 12.5, y0 + rise / 2 + 2.6, u * (52 + run / 2 - 6), 0, u * 0.58));
      b.box(tone.shade, 3.4, 0.5, 6, place(side * 12.0, y0 + CONCOURSE - 0.5, u * 49));
    }
    const mesh = b.mesh(material);
    g.add(mesh);
    // name boards along the platform walls and over each stair, and street signs.
    const yaw = Math.atan2(st.dx, st.dz);
    const board = signTexture({ en: st.name, bn: st.bn, colour: line.colour, badge: "M" });
    for (const side of [1, -1])
      for (const u of [-45, 0, 45]) {
        const s = signPlane(board, 5.2, 1.3);
        s.userData.dispose = null;
        s.position.set(side * 8.75, deck + 2.6, u);
        s.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        g.add(s);
      }
    const street = signTexture({ en: "MRT · " + st.name, bn: "মেট্রো রেল · " + st.bn, colour: line.colour, badge: "M", width: 768, height: 256 });
    for (const [u, side] of [
      [-1, 1],
      [1, -1],
      [1, 1],
      [-1, -1],
    ]) {
      const run = CONCOURSE / Math.tan(0.58);
      const foot = u * (52 + run - 6 + 1.5);
      const s = signPlane(street, 2.4, 0.8);
      s.userData.dispose = null;
      s.position.set(side * 14.4, y0 + 2.9, foot);
      s.rotation.y = u > 0 ? 0 : Math.PI;
      const pole = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 2.6, 6), new T.MeshStandardMaterial({ color: tone.steel }));
      pole.position.set(side * 14.4, y0 + 1.3, foot);
      g.add(s, pole);
    }
    g.position.set(st.x, 0, st.z);
    g.rotation.y = yaw;
    // mapped entrances get a sign of their own at the pavement.
    for (const [k, ex, ez, ref] of line6.entrances) {
      if (k !== st.index) continue;
      const s = signPlane(street, 2.4, 0.8);
      s.userData.dispose = null;
      const local = new T.Vector3(ex - st.x, height(ex, ez) + 2.9, ez - st.z).applyAxisAngle(new T.Vector3(0, 1, 0), -yaw);
      s.position.copy(local);
      g.add(s);
    }
    g.userData.dispose = null;
    const textures = [board, street];
    // waiting passengers on each platform, drawn by instancing.
    const crowd = new T.InstancedMesh(new T.BoxGeometry(0.5, 1.6, 0.34), new T.MeshStandardMaterial({ roughness: 0.9 }), 64);
    crowd.frustumCulled = false;
    crowd.count = 0;
    g.add(crowd);
    group.add(g);
    return {
      group: g,
      crowd,
      deck,
      dispose() {
        release(g);
        for (const t of textures) t.dispose();
      },
    };
  }

  // passengers waiting on a platform: more the longer since the last train,
  // fewer while the doors are open and they board.
  const m4 = new T.Matrix4();
  const col = new T.Color();
  function crowd(entry, st, waiting) {
    let n = 0;
    for (const side of [1, -1]) {
      const count = Math.min(30, Math.round(waiting[side]));
      for (let i = 0; i < count; i++) {
        const k = i + (side > 0 ? 0 : 100) + st.index * 1000;
        const u = (noise(k, 1) - 0.5) * (PLATFORM - 20);
        const x = side * (5.0 + noise(k, 2) * 3.2);
        m4.makeTranslation(x, entry.deck + 0.82 + (noise(k, 4) - 0.5) * 0.12, u);
        entry.crowd.setMatrixAt(n, m4);
        entry.crowd.setColorAt(n++, col.set(tone.people[Math.floor(noise(k, 3) * tone.people.length)]));
      }
    }
    entry.crowd.count = n;
    entry.crowd.instanceMatrix.needsUpdate = true;
    if (entry.crowd.instanceColor) entry.crowd.instanceColor.needsUpdate = true;
  }

  // a car's pose for a train whose middle is at s going dir.
  function carPose(s, dir, k) {
    const centre = s + dir * ((CARS - 1) / 2 - k) * PITCH;
    const front = route.at(centre + dir * 7.5),
      back = route.at(centre - dir * 7.5);
    const p = route.at(centre);
    const o = trackOffset(dir);
    const yf = railY(centre + dir * 7.5),
      yb = railY(centre - dir * 7.5);
    return {
      x: p.x + p.dz * o,
      z: p.z - p.dx * o,
      y: (yf + yb) / 2 + FLOOR,
      yaw: Math.atan2(front.x - back.x, front.z - back.z),
      pitch: -Math.atan2(yf - yb, 15),
    };
  }

  let last = { x: Infinity, z: Infinity };
  function update(eye, flight) {
    if (Math.hypot(eye.x - last.x, eye.z - last.z) > 50 || flight) {
      last = { x: eye.x, z: eye.z };
      const reach = flight ? 12000 : 4200;
      for (const t of tiles.values()) t.mesh.visible = Math.hypot(t.x - eye.x, t.z - eye.z) < reach;
      for (const st of stations) {
        const d = Math.hypot(st.x - eye.x, st.z - eye.z);
        if (d < 1600 && !built.has(st)) built.set(st, station(st));
        else if (d > 2200 && built.has(st)) {
          built.get(st).dispose();
          built.delete(st);
        }
      }
    }
  }
  return {
    group,
    railY,
    datum,
    carPose,
    built,
    crowd,
    update,
    dispose() {
      for (const b of built.values()) b.dispose();
      built.clear();
      release(group);
      material.dispose();
    },
  };
}

export { FLOOR, CONCOURSE, PITCH, PLATFORM };
