import * as T from "./three.js";
import { place } from "./location.js";
import { canvasMap } from "./surfaces.js";
import * as signage from "./signs.js";
import { sunlight } from "./time.js";

const dubai = place.key === "dubai-drive",
  ny = place.key === "midtown-drive",
  sf = place.key === "sf-drive",
  // dhaka keeps left and packs every lane; the other regional cities keep right.
  dhaka = place.key === "dhaka-drive",
  keep = dhaka ? -1 : 1,
  usa = ny || sf;
// a city whose signs.js names its places in a local script draws its own boards.
const local = signage.placeNames ? signage : null;
const stores = local
  ? local.roadStores
  : sf
  ? ["GOLDEN GATE   BAKERY", "PACIFIC   COFFEE", "NORTH BEACH   PIZZA", "BAYVIEW   MARKET"]
  : ny
    ? ["FIFTH & FINCH   DELI", "ORCHARD   COFFEE", "EAST RIVER   PIZZA", "STATION   DRUGS"]
    : dubai
      ? ["NOOR   •   نور", "KARAK   •   كرك", "OASIS MARKET   •   الواحة", "SAFA   •   الصفا"]
      : ["FOURNIL   •   فرن", "CAFÉ SOUK   •   قهوة", "MAISON DU CÈDRE   •   الأرز", "ZAYTOUN   •   زيتون"];
const arabic = {
  "Burj Khalifa": "برج خليفة",
  "Dubai Mall": "دبي مول",
  "Dubai Creek": "خور دبي",
  "Business Bay": "الخليج التجاري",
  "Dubai International": "مطار دبي الدولي",
  "Jumeirah Beach": "شاطئ جميرا",
  "Dubai Marina": "مرسى دبي",
  "Palm Jumeirah": "نخلة جميرا",
  "Port Rashid": "ميناء راشد",
  "Jebel Ali": "جبل علي",
  Beirut: "بيروت",
  Jounieh: "جونية",
  Byblos: "جبيل",
  Batroun: "البترون",
  Tripoli: "طرابلس",
  Bsharri: "بشرّي",
  Faraya: "فاريا",
  Chtoura: "شتورا",
  Zahle: "زحلة",
  Anjar: "عنجر",
  Baalbek: "بعلبك",
  Hermel: "الهرمل",
  Aley: "عاليه",
  Sidon: "صيدا",
  Tyre: "صور",
};

// a single atlas keeps all destination boards and windows in one draw call.
function storefronts(places) {
  const rows = Math.ceil((places.length + stores.length) / 4);
  const paint = (c) => {
    const signs = [...stores, ...places.map((p) => p[0])];
    signs.forEach((name, i) => {
      c.save();
      c.translate((i % 4) * 384, Math.floor(i / 4) * 128);
      c.textBaseline = "middle";
      c.textAlign = "center";
      if (local && i >= stores.length) local.drawPlaceBoard(c, name);
      else if (i < stores.length) {
        c.fillStyle = "#241e1b";
        c.fillRect(0, 0, 384, 128);
        if (local) local.drawStoreStrip(c, i);
        else {
          c.fillStyle = ["#9c3527", "#1b5258", "#264266", "#435e39"][i];
          c.fillRect(3, 3, 378, 40);
          c.fillStyle = "#fff4c8";
          c.font = "bold 21px Arial";
          c.fillText(name, 192, 23, 340);
        }
        for (let b = 0; b < 5; b++) {
          const x = 7 + b * 75;
          const glass = c.createLinearGradient(0, 46, 0, 126);
          glass.addColorStop(0, "#fcdca2");
          glass.addColorStop(0.16, "#805841");
          glass.addColorStop(0.42, "#2e4045");
          glass.addColorStop(1, "#568083");
          c.fillStyle = glass;
          c.fillRect(x, 46, 70, 74);
          c.fillStyle = "#faead5";
          c.fillRect(x + 20, 50, 30, 3);
          c.fillStyle = "#ebdec2";
          c.fillRect(x + 34, 46, 2, 74);
          if (b === 2) {
            c.fillRect(x + 27, 82, 2, 12);
            c.fillRect(x + 41, 82, 2, 12);
          } else {
            c.fillStyle = "#11191d";
            c.fillRect(x, 101, 70, 4);
            c.fillRect(x, 83, 70, 4);
          }
        }
      } else {
        c.fillStyle = usa ? "#075f47" : dubai ? "#0c488d" : "#125a94";
        c.fillRect(0, 0, 384, 128);
        c.strokeStyle = "#f8f7e7";
        c.lineWidth = 4;
        c.strokeRect(6, 6, 372, 116);
        c.fillStyle = c.strokeStyle;
        c.font = "bold 38px Arial";
        c.fillText(name, 224, usa ? 58 : 84, 279);
        if (!usa) {
          c.font = "bold 32px Arial";
          c.fillText(arabic[name] ?? (dubai ? "دبي" : "لبنان"), 224, 38, 271);
        } else {
          c.font = "bold 16px Arial";
          c.fillText(sf ? "BAY  AREA" : "NEW  YORK", 224, 95);
        }
        c.beginPath();
        c.moveTo(47, 94);
        c.lineTo(47, 33);
        c.moveTo(25, 55);
        c.lineTo(47, 33);
        c.lineTo(69, 55);
        c.lineWidth = 9;
        c.stroke();
      }
      c.restore();
    });
  };
  const map = canvasMap(1536, rows * 128, paint);
  // repaint once the bundled local-script face has loaded so no board keeps fallback glyphs.
  local?.fontReady?.then((fresh) => {
    if (!fresh) return;
    const c = map.image.getContext("2d");
    c.clearRect(0, 0, map.image.width, map.image.height);
    paint(c);
    map.needsUpdate = true;
  });
  const material = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, roughness: 0.68 });
  return { material, rows, map };
}

function canopy() {
  const geometry = new T.SphereGeometry(1, 13, 9);
  const vertices = geometry.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i),
      y = vertices.getY(i),
      z = vertices.getZ(i);
    const r = 1 + 0.12 * Math.sin(x * 9 + z * 4) * Math.cos(y * 7 + z * 3) + 0.08 * Math.cos(y * 12 - z * 5);
    vertices.setXYZ(i, x * r * (1 - 0.12 * y), Math.max(-0.78, y * r), z * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function palm() {
  const points = [];
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4,
      dx = Math.cos(a),
      dz = Math.sin(a),
      reach = 1.2 + (1.6 * (i % 5)) / 4;
    function leaf(t, w) {
      const along = t * reach;
      return [dx * along + dz * w, t * (4 - reach * 0.62) - t * t * 2.95, dz * along - dx * w];
    }
    for (let j = 0; j < 5; j++) {
      const a = j / 5,
        b = a + 0.2;
      const wa = Math.sin(a * Math.PI) * 0.38,
        wb = Math.sin(b * Math.PI) * 0.38;
      points.push(
        ...leaf(a, wa),
        ...leaf(a, -wa),
        ...leaf(b, wb),
        ...leaf(b, wb),
        ...leaf(a, -wa),
        ...leaf(b, -wb),
      );
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function projection(s, x, z) {
  return Math.min(s.length, Math.max(0, (x - s.x) * s.dx + (z - s.z) * s.dz));
}
function dist2(s, x, z) {
  const d = projection(s, x, z);
  return (x - s.x - s.dx * d) ** 2 + (z - s.z - s.dz * d) ** 2;
}
function airportClearance(data) {
  const strips = data.airports.flatMap((a) =>
    a.runways.map(([, , x, z, u, v]) => {
      const d = Math.hypot(u - x, v - z);
      return { x, z, length: d, dx: (u - x) / d, dz: (v - z) / d };
    }),
  );
  return (x, z) =>
    data.airports.some((a) =>
      [a.gate, a.access].some((p) => p && (x - p[0]) ** 2 + (z - p[1]) ** 2 < 230 ** 2),
    ) || strips.some((s) => dist2(s, x, z) < 205 ** 2);
}

// use the same local segment references as the street renderer. exact shared
// vertices allow cars to cross short way boundaries without crossing medians.
function neighborhood(pose, roads, data, clear) {
  const graph = new Map(),
    segments = new Map(),
    blocks = [];
  const i = Math.floor(pose.x / 560),
    j = Math.floor(pose.z / 560);
  for (let a = i - 1; a <= i + 1; a++)
    for (let b = j - 1; b <= j + 1; b++) {
      const chunk = roads.chunks.get(a * 4096 + b);
      if (!chunk) continue;
      for (const block of chunk.blocks)
        if ((block[0] - pose.x) ** 2 + (block[1] - pose.z) ** 2 < 285 ** 2) blocks.push(block);
      const refs = chunk.refs;
      for (let q = 0; q < refs.length; q += 2) {
        const r = refs[q],
          k = refs[q + 1],
          id = r * 1000000 + k;
        if (segments.has(id)) continue;
        const [name, width, layer, one, line] = data.roads[r];
        const x = line[k],
          z = line[k + 1],
          u = line[k + 2],
          v = line[k + 3];
        if (
          layer < 0 ||
          Math.max(x, u) < pose.x - 370 ||
          Math.min(x, u) > pose.x + 370 ||
          Math.max(z, v) < pose.z - 370 ||
          Math.min(z, v) > pose.z + 370
        )
          continue;
        const length = Math.hypot(u - x, v - z);
        if (length < 0.05) continue;
        const s = {
          r,
          k,
          id,
          name,
          width,
          layer,
          bridge: sf && roads.highways?.replaces(r, k),
          trafficSpeed: roads.neighborhoods?.trafficSpeed(r),
          one,
          x,
          z,
          length,
          dx: (u - x) / length,
          dz: (v - z) / length,
        };
        s.distance = dist2(s, pose.x, pose.z);
        if (s.distance > 370 ** 2) continue;
        segments.set(id, s);
        if (width < 5.1) continue;
        function connect(start, end, dir) {
          if (!graph.has(start)) graph.set(start, []);
          const lane = { s, end, dir, dx: s.dx * dir, dz: s.dz * dir };
          graph.get(start).push(lane);
          if (dir === 1) s.forward = lane;
          else s.reverse = lane;
        }
        const start = x + "," + z,
          end = u + "," + v;
        connect(start, end, 1);
        if (!one) connect(end, start, -1);
      }
    }
  const near = [...segments.values()].sort((a, b) => a.distance - b.distance);
  const available = (x, z) => roads.gap(x, z) > 6 && !clear(x, z);
  return { near, graph, blocks, available };
}

function continuation(lane, graph) {
  let next,
    score = -0.45;
  for (const other of graph.get(lane.end) ?? []) {
    if (other.s.id === lane.s.id) continue;
    const straight = lane.dx * other.dx + lane.dz * other.dz;
    const quality =
      straight + (other.s.name === lane.s.name ? 0.16 : 0) - Math.abs(other.s.width - lane.s.width) * 0.015;
    if (quality > score) {
      next = other;
      score = quality;
    }
  }
  return next;
}

export function createRoadLife({ scene, data, height, roads, cars, signal }) {
  const root = new T.Group();
  root.name = "regional street life";
  root.visible = false;
  scene.add(root);
  const clear = airportClearance(data);
  const atlas = storefronts(data.places);
  const metal = new T.MeshStandardMaterial({ roughness: 0.68 });
  const leaf = new T.MeshStandardMaterial({ roughness: 0.88, side: T.DoubleSide });
  const lamps = new T.MeshBasicMaterial({ toneMapped: false });
  const unit = new T.Object3D(),
    color = new T.Color();
  const capacity = 16;
  function batch(geometry, material, n) {
    const mesh = new T.InstancedMesh(geometry, material, n);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
  const posts = batch(new T.CylinderGeometry(0.42, 0.56, 1, 7), metal, 330);
  const bars = batch(new T.BoxGeometry(), metal, 300);
  const bulbs = batch(new T.BoxGeometry(), lamps, 120);
  const pool = canvasMap(96, 96, (c) => {
    const glow = c.createRadialGradient(48, 48, 0, 48, 48, 47);
    glow.addColorStop(0, "#fff7dca8");
    glow.addColorStop(0.46, "#fff3d555");
    glow.addColorStop(1, "#fff3d500");
    c.fillStyle = glow;
    c.fillRect(0, 0, 96, 96);
  });
  const pools = batch(
    new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      map: pool,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    120,
  );
  const crowns = batch(dubai ? palm() : canopy(), leaf, 160);
  const boards = new T.Mesh(new T.BufferGeometry(), atlas.material);
  boards.frustumCulled = false;
  root.add(boards);
  const fleet = cars.map((car) => batch(car.geometry, car.material, capacity));
  const lights = batch(new T.BoxGeometry(), new T.MeshBasicMaterial({ toneMapped: false }), capacity * 4);
  const patch = canvasMap(64, 128, (c) => {
    c.fillStyle = "#000d";
    c.filter = "blur(5px)";
    c.fillRect(9, 10, 46, 109);
  });
  const contact = batch(
    new T.PlaneGeometry(2.95, 5.9).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: patch, transparent: true, depthWrite: false }),
    capacity,
  );
  function put(mesh, x, y, z, w, h, d, yaw, tint, pitch = 0) {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    unit.position.set(x, y, z);
    unit.scale.set(w, h, d);
    unit.rotation.set(pitch, yaw, 0, "YXZ");
    unit.updateMatrix();
    mesh.setMatrixAt(mesh.count, unit.matrix);
    if (tint != null) mesh.setColorAt(mesh.count, color.setHex(tint));
    mesh.count++;
  }
  function upload(mesh) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function decorate({ near, blocks, available }) {
    const fixed = [posts, bars, bulbs, crowns, pools];
    for (const mesh of fixed) mesh.count = 0;
    const vertices = [],
      uv = [];
    function panel(x, y, z, dx, dz, w, h, id) {
      const u = (id % 4) / 4,
        v = Math.floor(id / 4) / atlas.rows;
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [1, 1],
        [0, 1],
        [0, 0],
      ]) {
        vertices.push(x + (a - 0.5) * w * dz, y + b * h, z - (a - 0.5) * w * dx);
        uv.push(u + (0.004 + 0.992 * a) / 4, v + (0.99 - 0.98 * b) / atlas.rows);
      }
    }
    const sites = [];
    let signs = 0;
    for (const s of near) {
      if (s.distance > 270 ** 2 || sites.length >= 165) break;
      if (s.layer || s.bridge || roads.neighborhoods?.residential(s.r, s.k) || s.width < 5.1) continue;
      const { dx, dz, width } = s;
      const yaw = Math.atan2(-dx, -dz);
      const start = ((s.id * 13) % 23) + 4;
      for (let d = start; d < s.length - 1 && sites.length < 165; d += 20) {
        const seed = (s.id * 73 + Math.floor(d) * 7919) % 65521;
        const side = s.one ? keep : seed % 2 ? 1 : -1;
        const direction = seed % 4 === 0 && width > 8 && signs < 10;
        const offset = (width / 2 + (direction ? 3.45 : 1.55)) * side;
        const x = s.x + d * dx - dz * offset,
          z = s.z + d * dz + dx * offset;
        if ((x - poseX) ** 2 + (z - poseZ) ** 2 > 270 ** 2 || !available(x, z)) continue;
        if (sites.some((p) => (x - p[0]) ** 2 + (z - p[1]) ** 2 < 9 ** 2)) continue;
        if (
          near.some(
            (t) =>
              t !== s && (!t.layer || t.bridge) && dist2(t, x, z) < (t.bridge ? 14 : t.width / 2 + 1) ** 2,
          )
        )
          continue;
        if (
          blocks.some(([u, v, w, l, , a]) => {
            const c = Math.cos(a),
              b = Math.sin(a);
            return (
              Math.abs((x - u) * c + (z - v) * b) < w / 2 + 0.35 &&
              Math.abs((z - v) * c - (x - u) * b) < l / 2 + 0.35
            );
          })
        )
          continue;
        const y = height(x, z);
        sites.push([x, z]);
        if (direction) {
          let target = -1,
            best = Infinity;
          data.places.forEach(([, a, b], i) => {
            const dist = Math.hypot(a - x, b - z);
            if (dist > 280 && dist < best && ((a - x) * dx + (b - z) * dz) * side > dist * 0.94) {
              best = dist;
              target = i;
            }
          });
          if (target >= 0) {
            const base = 2.55;
            for (const q of [-1.64, 1.64])
              put(posts, x + dz * q, y + 1.8, z - dx * q, 0.135, 3.6, 0.135, 0, 0x75818a);
            put(bars, x, y + base + 0.9, z, 5.44, 1.85, 0.12, yaw, 0x647277);
            panel(
              x - dx * side * 0.075,
              y + base,
              z - dz * side * 0.075,
              -dx * side,
              -dz * side,
              5.4,
              1.8,
              target + stores.length,
            );
            signs++;
            continue;
          }
        }
        if (seed % 3 !== 0 && bulbs.count < 110) {
          const h = width > 11 ? 9.4 : 7.2;
          const paint = ny ? 0x505963 : 0x93a1a5;
          put(posts, x, y + h * 0.5, z, 0.157, h, 0.157, 0, paint);
          put(posts, x, y + 0.49, z, 0.27, 0.98, 0.27, 0, paint);
          put(bars, x + dz * side, y + h, z - dx * side, 2.2, 0.097, 0.097, yaw, paint);
          const a = x + dz * side * 1.95,
            b = z - dx * side * 1.95;
          put(bars, a, y + h - 0.016, b, 0.76, 0.145, 0.33, yaw, 0x53636e);
          put(bulbs, a, y + h - 0.105, b, 0.61, 0.08, 0.29, yaw, ny ? 0xffdaa0 : 0xffedca);
          const px = a + dz * side * 1.6,
            pz = b - dx * side * 1.6;
          const slope = height(px + dx, pz + dz) - height(px - dx, pz - dz);
          put(pools, px, height(px, pz) + 0.154, pz, h, 1, h * 1.55, yaw, null, Math.atan2(slope, 2));
        } else if (width < 14 || dubai) {
          const h = (dubai ? 6.2 : 3.9) + (seed % 17) * 0.109;
          put(posts, x, y + h * 0.5, z, 0.31, h, 0.31, 0, 0x79624a);
          const scale = dubai ? 1 : 1.7 + (seed % 11) * 0.07;
          put(
            crowns,
            x,
            y + h,
            z,
            scale,
            scale * 1.2,
            scale,
            seed,
            [0x577037, 0x445e33, 0x738446, 0x4b673d][seed % 4],
          );
        }
      }
    }
    // select an existing street-facing wall, never a floating roadside shop.
    let shops = 0;
    for (const [x, z, w, d, h, a] of blocks) {
      if (shops >= 44) break;
      if (h < 4 || Math.max(w, d) > 75 || (x - poseX) ** 2 + (z - poseZ) ** 2 > 160 ** 2 || !available(x, z))
        continue;
      let nearest,
        quality = Infinity;
      for (const s of near) {
        if (s.layer || s.width > 14) continue;
        const q = dist2(s, x, z);
        if (q < quality) {
          quality = q;
          nearest = s;
        }
      }
      if (!nearest) continue;
      const along = projection(nearest, x, z);
      const u = nearest.x + along * nearest.dx - x,
        v = nearest.z + along * nearest.dz - z;
      const c = Math.cos(a),
        b = Math.sin(a);
      const normalX = u * c + v * b,
        normalZ = v * c - u * b;
      const across = Math.abs(normalX) > Math.abs(normalZ);
      const span = across ? d : w,
        depth = across ? w : d;
      const sign = Math.sign(across ? normalX : normalZ);
      const dx = sign * (across ? c : -b),
        dz = sign * (across ? b : c);
      const setback = u * dx + v * dz - depth / 2 - nearest.width / 2;
      if (span < 6 || setback < 0.35 || setback > 14) continue;
      const m = x + dx * (depth / 2 + 0.08),
        n = z + dz * (depth / 2 + 0.08);
      const base = height(m, n);
      if (Math.abs(base - height(x, z)) > 1) continue;
      // a wall with a real mapped business keeps that sign, not a generic one.
      if (place.storeAt?.(m, n)) continue;
      const width = Math.min(12, span - 0.4);
      panel(m, base + 0.08, n, dx, dz, width, 3.28, Math.floor(Math.abs(x + z)) % stores.length);
      put(
        bars,
        m + dx * 0.32,
        base + 3.43,
        n + dz * 0.32,
        width + 0.16,
        0.14,
        0.83,
        Math.atan2(dx, dz),
        0x4f4941,
      );
      shops++;
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    boards.geometry.dispose();
    boards.geometry = geometry;
    fixed.forEach(upload);
  }

  let local,
    poseX,
    poseZ,
    serial = 0,
    tick = 0;
  const vehicles = [];
  const colours = [0xe1e2e6, 0x314657, 0x65798c, 0xb5b7bd, ny ? 0xffbb23 : 0xf7efda, 0x5d6770, 0xf7fbff];
  function point(lane, d) {
    const { s, dir, dx, dz } = lane;
    const t = dir === 1 ? d : s.length - d;
    const offset = Math.min(3.3, s.width * 0.24) * (s.one && s.width < 6.4 ? 0 : keep);
    return { x: s.x + t * s.dx - dz * offset, z: s.z + t * s.dz + dx * offset, t: t / s.length };
  }
  function cruise(lane, d, id) {
    const s = lane.s;
    const pace =
      s.trafficSpeed ??
      (dhaka ? (s.width > 13 ? 11 : s.width > 8 ? 8 : 5.5) : s.width > 13 ? 19 : s.width > 8 ? 13 : 9);
    const factor = 0.88 + 0.05 * (id % 5);
    // brake on the approach so traffic enters tight bends at the target speed.
    const remaining = s.length - d;
    if (roads.neighborhoods && !s.trafficSpeed && remaining < 32) {
      const next = continuation(lane, local.graph)?.s.trafficSpeed;
      if (next) return Math.min(pace * factor, Math.sqrt((next * factor) ** 2 + 7 * remaining));
    }
    return pace * factor;
  }
  function populate(pose, target, initial) {
    for (const s of local.near) {
      if (vehicles.length >= target || s.distance > 245 ** 2) break;
      if (!s.forward) continue;
      for (const lane of [s.forward, s.reverse]) {
        if (!lane) continue;
        for (let d = (s.id % 17) + 1; d < s.length && vehicles.length < target; d += dhaka ? 31 : 62) {
          const p = point(lane, d);
          const range = (p.x - pose.x) ** 2 + (p.z - pose.z) ** 2;
          if (range < (initial ? 22 : 92) ** 2 || range > 250 ** 2 || !local.available(p.x, p.z)) continue;
          if (vehicles.some((v) => (v.x - p.x) ** 2 + (v.z - p.z) ** 2 < (dhaka ? 10 : 17) ** 2)) continue;
          const id = ++serial;
          const speed = cruise(lane, d, id);
          vehicles.push({ ...p, id, lane, d, speed, yaw: Math.atan2(lane.dx, lane.dz) });
        }
      }
    }
  }
  function advance(v, dt, pose) {
    const { dx, dz } = v.lane;
    let speed = cruise(v.lane, v.d, v.id);
    const brake = (other) => {
      const x = other.x - v.x,
        z = other.z - v.z;
      const gap = x * dx + z * dz;
      if (gap > 0 && gap < 32 && Math.abs(z * dx - x * dz) < 2.3)
        speed = Math.min(speed, Math.max(0, (gap - (dhaka ? 4.6 : 6)) * 0.8));
    };
    brake(pose);
    for (const other of vehicles) if (other !== v) brake(other);
    v.braking = speed < v.speed - 0.7;
    v.speed += Math.max(-7 * dt, Math.min(2.5 * dt, speed - v.speed));
    v.d += dt * v.speed;
    while (v.d > v.lane.s.length) {
      v.d -= v.lane.s.length;
      v.lane = continuation(v.lane, local.graph);
      if (!v.lane) return false;
    }
    const p = point(v.lane, v.d);
    const angle = Math.atan2(v.lane.dx, v.lane.dz) - v.yaw;
    const ease = 1 - Math.exp(-dt * 9);
    v.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * ease;
    v.x += (p.x - v.x) * ease;
    v.z += (p.z - v.z) * ease;
    v.t = p.t;
    return (v.x - pose.x) ** 2 + (v.z - pose.z) ** 2 < 285 ** 2 && local.available(v.x, v.z);
  }
  function draw(v, dark) {
    const {
      id,
      x,
      z,
      yaw,
      lane: { s, dir },
      t,
    } = v;
    const y = height(x, z) + roads.rise(s.r, s.k, t, x, z) + 0.16;
    const dx = Math.sin(yaw),
      dz = Math.cos(yaw);
    const slope = height(x + dx, z + dz) - height(x - dx, z - dz);
    const f = Math.min(1, 1 / s.length);
    const rise = dir * (roads.rise(s.r, s.k, Math.min(1, t + f)) - roads.rise(s.r, s.k, Math.max(0, t - f)));
    const pitch = -Math.atan2(slope + rise, 2);
    const suv = id % 5 === 0,
      scale = suv ? 2.16 : 2.39;
    const mesh = fleet[+suv];
    put(
      mesh,
      x,
      y - scale * mesh.geometry.boundingBox.min.y,
      z,
      scale,
      scale,
      scale,
      yaw,
      suv ? 0xffffff : colours[id % colours.length],
      pitch,
    );
    put(contact, x, y + 0.02, z, 1, 1, 1, yaw, null, pitch);
    // fit each strip to the sampled body at lens height. pitch around the mesh
    // origin, which is above the tyres on both cars.
    const floor = -scale * mesh.geometry.boundingBox.min.y;
    const sin = Math.sin(pitch),
      cos = Math.cos(pitch);
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const front = end > 0;
        const across = side * (front ? (suv ? 0.65 : 0.63) : suv ? 0.62 : 0.535);
        const depth = front ? (suv ? 1.796 : 2.05) : suv ? -1.9 : -2.11;
        const vertical = (front ? (suv ? 0.94 : 0.755) : suv ? 1.08 : 0.943) - floor;
        const along = depth * cos + vertical * sin;
        const angle = side * (front ? (suv ? 0.56 : 0.71) : suv ? -0.37 : -0.32);
        const tint =
          end > 0
            ? dark > 0.2
              ? 0xfff9d5
              : 0x90989b
            : v.braking
              ? 0xff3422
              : dark > 0.2
                ? 0xfa2d18
                : 0x962335;
        put(
          lights,
          x + along * dx + across * dz,
          y + floor + vertical * cos - depth * sin,
          z + along * dz - across * dx,
          0.316,
          front ? 0.044 : v.braking ? 0.084 : 0.065,
          0.026,
          yaw + angle,
          tint,
          pitch,
        );
      }
    }
  }
  signal?.addEventListener(
    "abort",
    () => {
      root.removeFromParent();
      for (const child of root.children) {
        if (child.isInstancedMesh) child.dispose();
        if (fleet.includes(child)) continue;
        child.geometry.dispose();
        child.material.dispose();
      }
      patch.dispose();
      pool.dispose();
      atlas.map.dispose();
    },
    { once: true },
  );
  return function update(pose, dt, hour, flight, activity) {
    root.visible =
      !!pose &&
      !signal?.aborted &&
      !flight &&
      !pose.room &&
      !pose.tunnel &&
      roads.gap(pose.x, pose.z) > 0 &&
      !clear(pose.x, pose.z);
    if (!root.visible) {
      local = null;
      vehicles.length = 0;
      return;
    }
    const distance = local ? Math.hypot(pose.x - poseX, pose.z - poseZ) : Infinity;
    const initial = distance > 240;
    if (distance > 65) {
      if (initial) vehicles.length = 0;
      poseX = pose.x;
      poseZ = pose.z;
      local = neighborhood(pose, roads, data, clear);
      decorate(local);
      tick = 0;
    }
    const dark = sunlight(hour).lights;
    lamps.color.setScalar(0.4 + dark * 3.2);
    pools.visible = dark > 0.04;
    pools.material.opacity = dark * 0.22;
    atlas.material.emissiveIntensity = 0.1 + dark * (0.42 + 0.2 * (activity?.walking ?? 1));
    tick -= dt;
    if (tick <= 0) {
      const target = Math.min(capacity, Math.max(0, Math.round((dhaka ? 12 : 14) * (activity?.traffic ?? 1))));
      populate(pose, target, initial);
      tick = 0.82;
    }
    const moving = [...fleet, lights, contact];
    for (const mesh of moving) mesh.count = 0;
    for (let i = vehicles.length - 1; i >= 0; i--) {
      const v = vehicles[i];
      if (!advance(v, Math.min(0.1, Math.max(0, dt)), pose)) {
        vehicles.splice(i, 1);
        continue;
      }
      draw(v, dark);
    }
    moving.forEach(upload);
  };
}
