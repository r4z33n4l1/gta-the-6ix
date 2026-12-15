// the waters a noka may use, baked for the deck (deck/noka-waters.js) and for
// rust (noka_water.rs), so both read the same numbers.
//
//   bun scene/dhaka/water/noka.mjs sources <district.json>
//       refresh water/noka-sources.json from a built district: banani lake's
//       outline, the streets that cross the lakes at grade, and the ghats.
//   bun scene/dhaka/water/noka.mjs
//       write deck/noka-waters.js and noka_water.rs from the sources, the
//       openstreetmap water (deck/water-routes.js) and the hatirjheel bridges
//       (deck/landmarks.js). noka.test.mjs checks both are current.
//
// everything is © OpenStreetMap contributors, ODbL 1.0, like water-routes.js.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const here = import.meta.dir;
const dhaka = join(here, "..");
const repo = join(dhaka, "../..");
const SOURCES = join(here, "noka-sources.json");
const JS_OUT = join(dhaka, "deck/noka-waters.js");
const RS_OUT = join(dhaka, "noka_water.rs");

// the deck is staged flat, so stage it beside the shared three.js.
export async function stageDeck() {
  const stage = mkdtempSync(join(tmpdir(), "dhaka-noka-"));
  copyFileSync(join(repo, "deck/three.js"), join(stage, "three.js"));
  for (const name of readdirSync(join(dhaka, "deck"))) if (name.endsWith(".js")) copyFileSync(join(dhaka, "deck", name), join(stage, name));
  return { stage, done: () => rmSync(stage, { recursive: true, force: true }) };
}

const r2 = (n) => Math.round(n * 100) / 100;

// the ghats where a majhi hires out nokas: beside a water taxi jetty, sharing
// its landing, or on a lake bank by a street.
const GHATS = [
  { id: "plaza", name: "Police Plaza Ghat", bn: "পুলিশ প্লাজা ঘাট", jetty: "police-plaza" },
  { id: "fdc", name: "FDC Ghat", bn: "এফডিসি ঘাট", jetty: "fdc" },
  { id: "rampura", name: "Rampura Ghat", bn: "রামপুরা ঘাট", jetty: "rampura" },
  { id: "gulshan", name: "Gulshan Lake Ghat", bn: "গুলশান লেক ঘাট", jetty: "gulshan-lake" },
  { id: "banani", name: "Banani Lake Ghat", bn: "বনানী লেক ঘাট", street: [-530.42, 318.91] },
  { id: "sadarghat", name: "Sadarghat Noka Ghat", bn: "সদরঘাট নৌকাঘাট", jetty: "sadarghat" },
];

async function sources(districtPath) {
  const { stage, done } = await stageDeck();
  try {
    const R = await import(join(stage, "water-routes.js"));
    const L = await import(join(stage, "landmarks.js"));
    const P = await import(join(stage, "noka-physics.js"));
    const district = await Bun.file(districtPath).json();
    const box = (r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))];
    // banani lake: the district's water polygon between banani and gulshan 2.
    const banani = district.water.find((r) => {
      const [x0, x1, z0, z1] = box(r);
      return x0 < -1000 && x1 > 0 && z0 > 200 && z1 > 800 && z1 < 900;
    });
    if (!banani) throw Error("banani lake is not in " + districtPath);
    // a polygon per area keeps holes with their outer ring; water-routes has none.
    for (const a of R.water) if (a.polygons.some((p) => p.length > 1)) throw Error("holes are not supported: " + a.name);
    const all = [...R.water.flatMap((a) => a.polygons.map(([outer]) => ({ id: a.name, kind: a.name === "Buriganga" ? "river" : "lake", rings: [outer] }))), { id: "Banani Lake", kind: "lake", rings: [banani] }];
    const bridgeSites = L.sites.filter((s) => s.group === "Hatirjheel bridges");
    const waters = P.createWaters({ areas: all, bridges: [], walls: [], piers: [] });
    // streets that cross open water at grade: the hatirjheel bridges are the
    // landmarks' own, so a street under one of their decks is left out.
    const walls = [];
    for (const road of district.roads) {
      const pts = road.points;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1],
          [bx, bz] = pts[i];
        const l = Math.hypot(bx - ax, bz - az);
        let wet = 0;
        for (let s = 0; s <= l; s += 2) {
          const x = ax + ((bx - ax) * s) / (l || 1),
            z = az + ((bz - az) * s) / (l || 1);
          if (waters.areaAt(x, z) < 0) continue;
          if (L.roadDeckAt(x, z) || bridgeSites.some((site) => L.bridgeSoffit(site, x, z, 2) !== null)) continue;
          // only a street over the water, not one along the bank.
          if (waters.shore(waters.areaAt(x, z), x, z) < road.width / 2 + 1) continue;
          wet++;
        }
        if (wet) walls.push({ name: road.name ?? "", a: [ax, az], b: [bx, bz], half: r2(road.width / 2 + 0.5) });
      }
    }
    // the water taxis must still pass every street the bake keeps.
    for (const line of R.lines)
      for (let i = 1; i < line.points.length; i++)
        for (const w of walls) {
          const [ax, az] = line.points[i - 1],
            [bx, bz] = line.points[i];
          for (let t = 0; t <= 1; t += 0.02) {
            const x = ax + (bx - ax) * t,
              z = az + (bz - az) * t;
            if (P.segmentDistance(w.a[0], w.a[1], w.b[0], w.b[1], x, z) < w.half) throw Error(`${w.name} crosses the ${line.id} fairway at ${x}, ${z}`);
          }
        }
    // each ghat's berth: open water 10 to 40 m from its anchor where a noka
    // lies along the bank with room around it, clear of the taxi fairways.
    const full = P.createWaters({ areas: all, bridges: [], walls, piers: [] });
    const fairway = (x, z) => Math.min(...R.lines.flatMap((l) => l.points.slice(1).map((p, i) => P.segmentDistance(l.points[i][0], l.points[i][1], p[0], p[1], x, z))));
    const ghats = [];
    for (const g of GHATS) {
      const jetty = g.jetty && R.jetties.find((j) => j.id === g.jetty);
      const anchor = jetty ? jetty.berth : g.street;
      let best = null;
      for (let r = 8; r <= 60 && !best; r += 2)
        for (let a = 0; a < 72; a++) {
          const x = anchor[0] + Math.cos((a * Math.PI) / 36) * r,
            z = anchor[1] + Math.sin((a * Math.PI) / 36) * r;
          const k = full.areaAt(x, z);
          if (k < 0) continue;
          const shore = full.shore(k, x, z);
          if (shore < 4 || shore > 12) continue;
          if (jetty && Math.hypot(x - jetty.berth[0], z - jetty.berth[1]) < 16) continue;
          if (fairway(x, z) < 12) continue;
          // lie along the bank: the tangent of the nearest edge.
          let edge = null,
            d = Infinity;
          for (const ring of full.areas[k].rings)
            for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
              const e = P.segmentDistance(ring[j][0], ring[j][1], ring[i][0], ring[i][1], x, z);
              if (e < d) {
                d = e;
                edge = [ring[i][0] - ring[j][0], ring[i][1] - ring[j][1]];
              }
            }
          const l = Math.hypot(...edge);
          const hx = edge[0] / l,
            hz = edge[1] / l;
          let room = true;
          for (const s of [1.6, 1.3, 1.0])
            if (P.hullBlocked(full, x, z, hx, hz, 0) || P.hullBlocked(full, x - hz * s * 1.4, z + hx * s * 1.4, hx, hz, 0)) room = false;
          if (!room) continue;
          const score = r;
          if (!best || score < best.score) best = { score, x: r2(x), z: r2(z), heading: [Math.round(hx * 1e4) / 1e4, Math.round(hz * 1e4) / 1e4] };
        }
      if (!best) throw Error("no berth for " + g.id);
      const landing = jetty ? jetty.landing : [g.street[0], g.street[1], r2(Math.atan2(best.x - g.street[0], -(best.z - g.street[1])) * 100) / 100];
      ghats.push({ id: g.id, name: g.name, bn: g.bn, jetty: g.jetty ?? null, area: full.areas[full.areaAt(best.x, best.z)].id, berth: [best.x, best.z], heading: best.heading, landing });
    }
    const out = { credit: "© OpenStreetMap contributors", banani: banani.map(([x, z]) => [r2(x), r2(z)]), walls: walls.map(({ name, a, b, half }) => ({ name, a: a.map(r2), b: b.map(r2), half })), ghats };
    await Bun.write(SOURCES, JSON.stringify(out, null, 1) + "\n");
    console.log(`${SOURCES}: banani ${banani.length} points, ${walls.length} walls, ${ghats.length} ghats`);
    for (const g of ghats) console.log(" ", g.id, g.area, g.berth, g.heading);
  } finally {
    done();
  }
}

// ------------------------------------------------------------------- bake

const STEP = 2;
const PIER_SPACING = 24;

// the deck module and the rust table, from the sources and the staged deck.
export async function bake(stage) {
  const R = await import(join(stage, "water-routes.js"));
  const L = await import(join(stage, "landmarks.js"));
  const P = await import(join(stage, "noka-physics.js"));
  const src = await Bun.file(SOURCES).json();
  const areas = [
    ...R.water.flatMap((a) => a.polygons.map(([outer]) => ({ id: a.name, kind: a.name === "Buriganga" ? "river" : "lake", rings: [outer] }))),
    { id: "Banani Lake", kind: "lake", rings: [src.banani] },
  ];
  // every hatirjheel bridge: its soffit every STEP metres along its line.
  const bridges = L.sites
    .filter((s) => s.group === "Hatirjheel bridges")
    .map((s) => {
      const profile = [];
      for (let d = 0; d <= s.length + STEP; d += STEP) {
        const rise = L.deckRise(s, Math.min(d, s.length));
        const soffit = s.kind === "foot" ? rise - 0.5 : L.RAISED_ROADS[s.id] ? rise - 0.9 : -0.7;
        profile.push(Math.round(soffit * 1000) / 1000);
      }
      return { id: s.id, name: s.name, line: s.line.map(([x, z]) => [r2(x), r2(z)]), width: s.width, step: STEP, profile };
    });
  // the raised decks stand on columns: one on the centreline every 24 m where
  // it is wet, clear of the water taxi's channel and of every berth.
  const plain = P.createWaters({ areas, bridges: [], walls: [], piers: [] });
  const berths = [...R.jetties.map((j) => j.berth), ...src.ghats.map((g) => g.berth)];
  const fairway = (x, z) => Math.min(...R.lines.flatMap((l) => l.points.slice(1).map((p, i) => P.segmentDistance(l.points[i][0], l.points[i][1], p[0], p[1], x, z))));
  const piers = [];
  for (const b of bridges) {
    const site = L.sites.find((s) => s.id === b.id);
    if (!L.RAISED_ROADS[b.id]) continue;
    let walked = 0;
    for (let i = 1; i < b.line.length; i++) {
      const [ax, az] = b.line[i - 1],
        [bx, bz] = b.line[i];
      const l = Math.hypot(bx - ax, bz - az);
      for (let d = Math.ceil(walked / PIER_SPACING) * PIER_SPACING; d < walked + l; d += PIER_SPACING) {
        if (d < 6 || d > site.length - 6) continue;
        const x = ax + ((bx - ax) * (d - walked)) / l,
          z = az + ((bz - az) * (d - walked)) / l;
        if (plain.areaAt(x, z) < 0 || plain.shore(plain.areaAt(x, z), x, z) < 3) continue;
        if (fairway(x, z) < 16 || berths.some(([u, v]) => Math.hypot(u - x, v - z) < 30)) continue;
        piers.push({ x: r2(x), z: r2(z), r: 0.9, bridge: b.id });
      }
      walked += l;
    }
  }
  const flow = { line: [...R.lines.find((l) => l.id === "buriganga-launch").points, ...R.scenery.find((l) => l.id === "chandpur-launch").points], speed: 0.45 };
  const walls = src.walls;
  const ghats = src.ghats;
  const js = [
    "// generated by scene/dhaka/water/noka.mjs from water/noka-sources.json, water-routes.js",
    "// and landmarks.js. do not edit. © OpenStreetMap contributors, Open Database License 1.0.",
    "// banani lake's outline, the streets over the lakes at grade, the hatirjheel bridges'",
    "// soffits every " + STEP + " m, the raised decks' piers, the buriganga's flow line and the ghats.",
    "export const banani = " + JSON.stringify(src.banani) + ";",
    "export const bridges = " + JSON.stringify(bridges) + ";",
    "export const walls = " + JSON.stringify(walls.map(({ a, b, half }) => ({ a, b, half }))) + ";",
    "export const piers = " + JSON.stringify(piers.map(({ x, z, r }) => ({ x, z, r }))) + ";",
    "export const flow = " + JSON.stringify({ ids: ["buriganga-launch", "chandpur-launch"], speed: flow.speed }) + ";",
    "export const ghats = " + JSON.stringify(ghats) + ";",
    "",
  ].join("\n");
  // rust: the same numbers as f64 literals, which parse to the same doubles.
  const f = (n) => {
    const s = String(n);
    return /[.e]/.test(s) ? s : s + ".0";
  };
  const pts = (list) => "&[" + list.map(([x, z]) => `[${f(x)}, ${f(z)}]`).join(", ") + "]";
  const rs = [
    "// generated by scene/dhaka/water/noka.mjs. do not edit. the same waters, bridges, walls,",
    "// piers and ghats as deck/noka-waters.js. © OpenStreetMap contributors, ODbL 1.0.",
    "pub const AREAS: &[Area] = &[",
    ...areas.map((a) => `    Area { id: ${JSON.stringify(a.id)}, river: ${a.kind === "river"}, ring: ${pts(a.rings[0])} },`),
    "];",
    "pub const BRIDGES: &[Bridge] = &[",
    ...bridges.map((b) => `    Bridge { id: ${JSON.stringify(b.id)}, width: ${f(b.width)}, step: ${f(b.step)}, line: ${pts(b.line)}, profile: &[${b.profile.map(f).join(", ")}] },`),
    "];",
    "pub const WALLS: &[Wall] = &[",
    ...walls.map((w) => `    Wall { a: [${f(w.a[0])}, ${f(w.a[1])}], b: [${f(w.b[0])}, ${f(w.b[1])}], half: ${f(w.half)} },`),
    "];",
    "pub const PIERS: &[Pier] = &[",
    ...piers.map((p) => `    Pier { x: ${f(p.x)}, z: ${f(p.z)}, r: ${f(p.r)} },`),
    "];",
    `pub const FLOW_SPEED: f64 = ${f(flow.speed)};`,
    `pub const FLOW: &[[f64; 2]] = ${pts(flow.line)};`,
    "pub const GHATS: &[Ghat] = &[",
    ...ghats.map((g) => `    Ghat { id: ${JSON.stringify(g.id)}, berth: [${f(g.berth[0])}, ${f(g.berth[1])}], heading: [${f(g.heading[0])}, ${f(g.heading[1])}] },`),
    "];",
    "",
  ].join("\n");
  return { js, rs, piers, bridges };
}

if (import.meta.main) {
  const [mode, path] = process.argv.slice(2);
  if (mode === "sources") await sources(path);
  else {
    const { stage, done } = await stageDeck();
    try {
      const { js, rs, piers } = await bake(stage);
      await Bun.write(JS_OUT, js);
      await Bun.write(RS_OUT, rs);
      console.log(`wrote ${JS_OUT} and ${RS_OUT}: ${piers.length} piers`);
    } finally {
      done();
    }
  }
}
