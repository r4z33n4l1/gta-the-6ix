// the city's other recognisable buildings, as original low-poly models built
// from primitives in metres. landmarks.js owns the geometry kit and passes it in,
// so this module imports nothing and has no cycle with it.

// openstreetmap, (c) openstreetmap contributors, odbl. outlines from the
// 2026-12-12 bangladesh snapshot; [latitude, longitude] rounded to 6 places.
// anchors and headings that are not an outline's own come from the mapped
// building outlines in the regional pack (see notes beside each).
const SURVEY = {
  "novo-theatre": {
    name: "Bangabandhu Novo Theatre",
    osm: [737591047],
    anchor: [23.763732, 90.387291], // the dome, from its mapped 30 m building
    ring: [23.763579, 90.387281], // the low round hall behind it
    outline: [[23.764428, 90.386665], [23.764091, 90.386742], [23.763157, 90.386957], [23.763241, 90.38774], [23.763589, 90.387749], [23.763648, 90.388868], [23.764054, 90.388845], [23.76408, 90.388822], [23.764097, 90.38879], [23.764287, 90.387997], [23.76417, 90.387893], [23.764226, 90.387771], [23.764282, 90.387649], [23.764421, 90.386883], [23.764424, 90.38681], [23.764427, 90.386738], [23.764428, 90.386669]],
  },
  sonargaon: {
    name: "Pan Pacific Sonargaon Hotel",
    osm: [32562242],
    outline: [[23.749635, 90.393889], [23.749254, 90.394045], [23.749075, 90.39412], [23.749427, 90.395127], [23.749467, 90.39525], [23.750016, 90.395023], [23.749814, 90.394439], [23.749775, 90.394455], [23.749511, 90.394565], [23.749403, 90.394254], [23.749671, 90.394143], [23.749716, 90.394124]],
  },
  intercontinental: {
    name: "InterContinental Dhaka",
    osm: [741140903],
    anchor: [23.741158, 90.396967], // the guest-room slab, from its mapped 65 m x 29 m outline
    heading: 0.616, // the slab's long side runs 35 degrees north of east
    // the mapped hotel grounds; the model and its forecourt stand inside them.
    grounds: [[23.741192, 90.396209], [23.740815, 90.39626], [23.740669, 90.396268], [23.740511, 90.396249], [23.740463, 90.397436], [23.74048, 90.397892], [23.741735, 90.397671], [23.741668, 90.397439], [23.741304, 90.396295], [23.741289, 90.396265], [23.74127, 90.396239], [23.741246, 90.39622], [23.741219, 90.396211]],
  },
  "jamuna-future-park": {
    name: "Jamuna Future Park",
    osm: [586535435],
    outline: [[23.81386, 90.422879], [23.813285, 90.422992], [23.813079, 90.423034], [23.812941, 90.423148], [23.812655, 90.423286], [23.812377, 90.423475], [23.812585, 90.424413], [23.812793, 90.425388], [23.813712, 90.42518], [23.814649, 90.424921], [23.814215, 90.422974]],
  },
  "airport-t3": {
    name: "Shahjalal International Airport Terminal 3",
    osm: [1172183216],
    outline: [[23.845213, 90.408395], [23.844863, 90.408675], [23.844812, 90.408716], [23.844906, 90.408889], [23.844857, 90.409019], [23.84476, 90.409101], [23.844825, 90.409202], [23.84479, 90.409402], [23.84403, 90.410005], [23.843518, 90.410413], [23.842981, 90.41084], [23.842494, 90.411227], [23.841908, 90.411693], [23.841085, 90.412347], [23.84092, 90.412478], [23.840743, 90.412453], [23.840665, 90.412347], [23.840569, 90.412412], [23.840365, 90.41239], [23.840299, 90.412294], [23.839898, 90.412605], [23.840089, 90.41289], [23.840312, 90.413224], [23.840783, 90.413927], [23.841923, 90.41303], [23.8421, 90.41307], [23.842172, 90.413173], [23.842268, 90.413089], [23.842468, 90.41311], [23.842613, 90.413332], [23.842403, 90.413511], [23.842679, 90.413927], [23.845546, 90.411677], [23.84526, 90.411252], [23.845046, 90.411407], [23.844905, 90.41118], [23.844929, 90.410983], [23.845029, 90.410903], [23.844959, 90.410796], [23.844979, 90.410605], [23.846104, 90.409721], [23.84581, 90.40928], [23.84558, 90.408937], [23.845369, 90.408621], [23.84534, 90.408579]],
  },
  "hatirjheel-amphitheatre": {
    name: "Hatirjheel Amphitheatre",
    osm: [1065574904],
    anchor: [23.771095, 90.413625], // the round stage at the water, the east lobe of the outline
    outline: [[23.771073, 90.412972], [23.771003, 90.412973], [23.770922, 90.412983], [23.770983, 90.413235], [23.770924, 90.413272], [23.77087, 90.413331], [23.770796, 90.413423], [23.770818, 90.41344], [23.77081, 90.413478], [23.770948, 90.413545], [23.770988, 90.413558], [23.770988, 90.413595], [23.770992, 90.413626], [23.771006, 90.413653], [23.771019, 90.413669], [23.771041, 90.413688], [23.771069, 90.413699], [23.771107, 90.413701], [23.771143, 90.41369], [23.771167, 90.413668], [23.771183, 90.413643], [23.771192, 90.413616], [23.77142, 90.41367], [23.771426, 90.413632], [23.771445, 90.413629], [23.771447, 90.413574], [23.771445, 90.413525], [23.771434, 90.413476], [23.771417, 90.413432], [23.771382, 90.413377], [23.771486, 90.413308], [23.771451, 90.413251], [23.771414, 90.41319], [23.771343, 90.413112], [23.77125, 90.413037], [23.77116, 90.412988]],
  },
};

// a few tones the shared palette lacks.
const local = {
  silver: "#d6dade",
  terracotta: "#9a4b35",
  pale: "#e3ddd0",
  sign: "#b3302b",
  roof: "#e8eae7",
};

// ---------------------------------------------------------------- small helpers

// grow (d > 0) or shrink an [x, z] outline by d metres, mitred at the corners.
function offset(k, points, d) {
  const s = Math.sign(k.signedArea(points)) || 1;
  const normal = (a, b) => {
    const dx = b[0] - a[0],
      dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, (-s * dx) / l];
  };
  return points.map((p, i) => {
    const n0 = normal(points[(i - 1 + points.length) % points.length], p);
    const n1 = normal(p, points[(i + 1) % points.length]);
    const m = Math.max(0.35, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    return [p[0] + (d * (n0[0] + n1[0])) / m, p[1] + (d * (n0[1] + n1[1])) / m];
  });
}

// a shallow spherical cap standing on its base: base radius a, rise h.
function dome(k, a, h, segments = 16, rings = 4) {
  const r = (a * a + h * h) / (2 * h);
  return new k.T.SphereGeometry(r, segments, rings, 0, Math.PI * 2, 0, Math.asin(Math.min(1, a / r))).translate(0, h - r, 0);
}

// the same surface seen from inside: every triangle wound the other way.
function inward(geometry) {
  const g = geometry.toNonIndexed();
  const p = g.attributes.position.array;
  for (let i = 0; i < p.length; i += 9)
    for (let c = 0; c < 3; c++) [p[i + 3 + c], p[i + 6 + c]] = [p[i + 6 + c], p[i + 3 + c]];
  g.deleteAttribute("normal");
  g.computeVertexNormals();
  return g;
}

// a thin band standing along a world segment, pushed out by `out` metres.
// sign is the outline's winding, as signedArea gives it.
function band(k, builder, sign, a, b, y0, y1, out, depth, colour, bucket = "solid") {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  const nx = (sign * dz) / l,
    nz = (-sign * dx) / l;
  const p = [];
  const o = (q, t) => [q[0] + nx * t, q[1] + nz * t];
  const [a0, b0, a1, b1] = [o(a, out - depth), o(b, out - depth), o(a, out), o(b, out)];
  const v = (q, y) => [q[0], y, q[1]];
  k.quad(p, v(a1, y0), v(b1, y0), v(b1, y1), v(a1, y1), [nx, 0, nz]);
  k.quad(p, v(a0, y1), v(b0, y1), v(b1, y1), v(a1, y1), [0, 1, 0]);
  k.quad(p, v(a0, y0), v(b0, y0), v(b1, y0), v(a1, y0), [0, -1, 0]);
  builder.world();
  builder.add(bucket, k.mesh(p), colour);
}

// the [lat, lon] of a world point, by inverting the projection kit.project uses.
function unproject(k, x, z) {
  const [ox, oz] = k.project(0, 0),
    [ux, uz] = k.project(1, 1);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  return [r6((x - ox) / (ux - ox)), r6((z - oz) / (uz - oz))];
}

function record(k, id, x, z, heading, height, footprint, view, extra = {}) {
  const s = SURVEY[id];
  const [latitude, longitude] = unproject(k, x, z);
  return { id, name: s.name, latitude, longitude, osm: s.osm, x, z, heading, height, footprint, view, ...extra };
}

// a view from local [east, south] about a site, looking at its middle.
function look(k, x, z, heading, e, s, y, aim) {
  const [vx, vz] = k.placed(x, z, heading, [[e, s]])[0];
  return { from: [vx, y, vz], at: [x, aim, z] };
}

// ------------------------------------------------------------------- the sites

export function describeCity(k) {
  const sites = [];

  {
    // the dome faces its forecourt and bijoy sarani to the north.
    const s = SURVEY["novo-theatre"];
    const [x, z] = k.project(...s.anchor);
    const ring = k.project(...s.ring);
    const back = -(ring[1] - z),
      south = ring[0] - x;
    sites.push(
      record(k, "novo-theatre", x, z, 0, 23, k.placed(x, z, 0, k.box(-40, 38, -78, 55)), look(k, x, z, 0, -70, -150, 26, 12), {
        hall: [back, south],
      }),
    );
  }

  {
    // the guest-room slab follows the outline's long south side.
    const s = SURVEY.sonargaon;
    const outline = k.ring(s.outline);
    const [x, z] = k.centroid(outline);
    const [a, b] = [outline[2], outline[3]];
    const heading = -Math.atan2(b[0] - a[0], -(b[1] - a[1]));
    // the porte-cochere reaches out from the west lobe toward kazi nazrul islam avenue.
    const [p, q] = [outline[0], outline[1]];
    const porch = porchFrame(k, outline, p, q);
    const corners = k.placed(porch.x, porch.z, porch.heading, k.box(-10, 10, -1, 11));
    sites.push(
      record(k, "sonargaon", x, z, heading, 22, k.hull([...outline, ...corners]), look(k, x, z, heading, 60, 150, 30, 10), {
        outline,
        porch,
      }),
    );
  }

  {
    const s = SURVEY.intercontinental;
    const [x, z] = k.project(...s.anchor);
    sites.push(
      record(k, "intercontinental", x, z, s.heading, 34.5, k.placed(x, z, s.heading, k.box(-42, 42, -37, 41)), look(k, x, z, s.heading, -60, -150, 30, 16), {
        grounds: k.ring(s.grounds),
      }),
    );
  }

  {
    // glazed entrance drums stand half out of the west face, toward progoti shoroni.
    const s = SURVEY["jamuna-future-park"];
    const outline = k.ring(s.outline);
    const [x, z] = k.centroid(outline);
    const atria = [0.18, 0.5, 0.8].map((f) => alongOutline(outline, 0, 5, f));
    const rims = atria.flatMap(([ax, az]) => Array.from({ length: 12 }, (_, i) => [ax + 9.5 * Math.cos((i * Math.PI) / 6), az + 9.5 * Math.sin((i * Math.PI) / 6)]));
    sites.push(
      record(k, "jamuna-future-park", x, z, k.axis(outline), 35, k.hull([...outline, ...rims]), look(k, x, z, 0, -260, 120, 60, 18), {
        outline,
        atria,
      }),
    );
  }

  {
    const s = SURVEY["airport-t3"];
    const outline = k.ring(s.outline);
    const [x, z] = k.centroid(outline);
    const terminal = terminalPlan(k, outline, x, z);
    sites.push(
      record(k, "airport-t3", x, z, terminal.heading, 34, terminal.footprint, look(k, x, z, terminal.heading, 120, -420, 70, 18), {
        outline,
        plan: terminal,
      }),
    );
  }

  {
    const s = SURVEY["hatirjheel-amphitheatre"];
    const outline = k.ring(s.outline);
    const [x, z] = k.project(...s.anchor);
    sites.push(
      record(k, "hatirjheel-amphitheatre", x, z, 0, 6.5, outline, look(k, x, z, 0, 70, 50, 18, 2), {
        outline,
      }),
    );
  }

  return sites;
}

// a frame on the outside of an outline edge: local x along it, local z outward.
function porchFrame(k, outline, p, q) {
  const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let heading = -Math.atan2(q[0] - p[0], -(q[1] - p[1]));
  const [ox, oz] = k.placed(mx, mz, heading, [[0, 4]])[0];
  if (k.inside(outline, ox, oz)) heading += Math.PI;
  return { x: mx, z: mz, heading };
}

// a point a fraction of the way along outline vertices [from, to].
function alongOutline(outline, from, to, f) {
  const legs = [];
  let total = 0;
  for (let i = from; i < to; i++) {
    const l = Math.hypot(outline[i + 1][0] - outline[i][0], outline[i + 1][1] - outline[i][1]);
    legs.push([outline[i], outline[i + 1], l]);
    total += l;
  }
  let d = f * total;
  for (const [a, b, l] of legs) {
    if (d <= l) return [a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l];
    d -= l;
  }
  return legs.at(-1)[1];
}

// ------------------------------------------------------------- terminal plan

// the terminal is a long strip on a north-west to south-east axis. its roof
// is laid in slices across that axis, each as wide as the mapped outline,
// running out over the landside kerb to the east.
const T3 = { slice: 7.5, wave: 64, kerb: 13, airside: 2, eaves: 23 };

function terminalPlan(k, outline, x, z) {
  // the axis from the long straight landside edge (vertices 31 to 32).
  const [a, b] = [outline[32], outline[31]];
  let heading = -Math.atan2(b[0] - a[0], -(b[1] - a[1]));
  // local +z must point west, to the runway (world z is west).
  if (k.placed(0, 0, heading, [[0, 1]])[0][1] < 0) heading += Math.PI;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  // world to local (along, across).
  const local = outline.map(([wx, wz]) => {
    const east = -(wz - z),
      south = wx - x;
    return [east * c - south * s, east * s + south * c];
  });
  const along = local.map((p) => p[0]);
  const [a0, a1] = [Math.min(...along), Math.max(...along)];
  const span = (u) => {
    let lo = Infinity,
      hi = -Infinity;
    for (let i = 0; i < local.length; i++) {
      const [p, q] = [local[i], local[(i + 1) % local.length]];
      if ((p[0] - u) * (q[0] - u) > 0 || p[0] === q[0]) continue;
      const v = p[1] + ((q[1] - p[1]) * (u - p[0])) / (q[0] - p[0]);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return [lo, hi];
  };
  const n = Math.ceil((a1 - a0 - 1) / T3.slice);
  const raw = Array.from({ length: n + 1 }, (_, i) => {
    const u = a0 + 0.5 + ((a1 - a0 - 1) * i) / n;
    return [u, ...span(u)];
  });
  // the eaves run straight past the outline's small jogs: each slice takes
  // the outermost wall within three slices of it.
  const near = (i, k) => raw.slice(Math.max(0, i - 3), i + 4).map((r) => r[k]);
  const slices = raw.map(([u], i) => {
    const inner = Math.min(...near(i, 1));
    return { u, inner, lo: inner - T3.kerb, hi: Math.max(...near(i, 2)) + T3.airside };
  });
  // the footprint is the roof's own plan, a metre past each end.
  const [first, last] = [slices[0], slices.at(-1)];
  const edge = [
    [first.u - 1, first.lo],
    ...slices.map((q) => [q.u, q.lo]),
    [last.u + 1, last.lo],
    [last.u + 1, last.hi],
    ...slices.map((q) => [q.u, q.hi]).reverse(),
    [first.u - 1, first.hi],
  ];
  const footprint = k.placed(x, z, heading, edge);
  return { heading, local, slices, footprint };
}

// the roof's underside over local (along, across): waves along the length
// and a camber across, rising to the middle.
function eaves(q, u, v) {
  const across = (2 * (v - q.lo)) / (q.hi - q.lo) - 1;
  return T3.eaves + 3 * (1 + Math.sin((2 * Math.PI * u) / T3.wave)) + 3.2 * (1 - across * across);
}

// --------------------------------------------------------------------- builders

export function buildCity(builder, site, k) {
  if (site.id === "novo-theatre") novo(builder, site, k);
  else if (site.id === "sonargaon") sonargaon(builder, site, k);
  else if (site.id === "intercontinental") intercontinental(builder, site, k);
  else if (site.id === "jamuna-future-park") jamuna(builder, site, k);
  else if (site.id === "airport-t3") terminal(builder, site, k);
  else if (site.id === "hatirjheel-amphitheatre") amphitheatre(builder, site, k);
}

// ------------------------------------------------------------- novo theatre

// the planetarium: a silver dome on a drum, rising from the north side of a
// low round hall in two tiers, with a paved forecourt and fountain in front.
function novo(b, site, k) {
  const { at, tone } = k;
  b.site(site.x, site.z, 0);
  const [hx, hz] = site.hall;
  // forecourt, fountain and a drive to the entrance.
  b.box(tone.paving, 74, 0.15, 60, at(-1, 0, -46));
  b.cylinder(tone.granite, 9, 0.6, 20, at(0, 0, -50));
  b.cylinder(tone.water, 8.2, 0.7, 20, at(0, 0, -50), { bucket: "water", top: 8.2 });
  b.cylinder(local.silver, 0.5, 3.2, 8, at(0, 0, -50));

  // the round hall: two tiers with glazed bands.
  b.cylinder(tone.white, 35, 5.5, 24, at(hx, 0, hz));
  b.cylinder(tone.glass, 35.25, 2.4, 24, at(hx, 1.6, hz), { bucket: "glass", open: true });
  b.cylinder(tone.cream, 28.5, 4.5, 24, at(hx, 5.5, hz));
  b.cylinder(tone.glass, 28.75, 1.8, 24, at(hx, 6.8, hz), { bucket: "glass", open: true });

  // the drum and the dome, 21 m across inside, about 30 m outside.
  b.cylinder(tone.white, 15.6, 2.6, 24, at(0, 9.6, 0));
  b.cylinder(tone.lamp, 15.7, 0.5, 24, at(0, 11.2, 0), { bucket: "glow", open: true });
  b.add("solid", dome(k, 15.2, 10.2, 24, 6), local.silver, at(0, 12.2, 0));
  b.cylinder(tone.white, 1.8, 0.6, 10, at(0, 22.3, 0));

  // the entrance canopy on the north, and lamps along the forecourt.
  b.box(tone.white, 22, 0.6, 9, at(0, 5.2, -21.5));
  for (const x of [-10, 10]) b.box(tone.white, 0.6, 5.2, 0.6, at(x, 0, -25.5));
  for (const x of [-30, 30])
    for (let zz = -72; zz <= -24; zz += 16) {
      b.box(tone.steel, 0.2, 4.5, 0.2, at(x, 0, zz));
      b.box(tone.lamp, 0.6, 0.4, 0.6, at(x, 4.5, zz), "glow");
    }
}

// ---------------------------------------------------------- pan pacific sonargaon

// a low brick-red hotel: a two-storey podium on the whole mapped outline, a
// guest-room wing along the south side stepping back in terraces toward the
// pool court, and a porte-cochere on the avenue.
function sonargaon(b, site, k) {
  const { at, tone, mesh, prism } = k;
  const outline = site.outline;
  b.world();
  b.add("solid", mesh(prism(outline, 0, 7)), local.terracotta);
  b.add("glass", mesh(prism(offset(k, outline, 0.25), 0.9, 3.6, { top: false })), tone.glass);
  b.add("solid", mesh(prism(offset(k, outline, 0.3), 6.6, 7.6, { top: false })), tone.cream);
  // the pool in the court the outline wraps.
  const court = [6, 7, 8, 9, 10, 11].map((i) => outline[i]);
  b.add("water", mesh(prism(offset(k, court, -4), 0, 0.25, { walls: false })), tone.water);

  // the guest wing: its south face is the outline's south side.
  const [p, q] = [outline[2], outline[3]];
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const depth = 21;
  const frame = { x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, heading: site.heading };
  // local z must run into the building, so the wing stands inside the outline.
  const [ix, iz] = k.placed(frame.x, frame.z, frame.heading, [[0, -depth / 2]])[0];
  const inward = k.inside(outline, ix, iz) ? -1 : 1;
  b.site(frame.x, frame.z, frame.heading);
  const tiers = [
    [7, 10.5, depth, length - 6],
    [10.5, 14, depth - 3.5, length - 10],
    [14, 17.5, depth - 7, length - 14],
    [17.5, 21, depth - 10.5, length - 18],
  ];
  for (const [y0, y1, d, w] of tiers) {
    const zc = inward * (d / 2 + 0.3);
    b.box(local.terracotta, w, y1 - y0, d, at(0, y0, zc));
    b.box(tone.glass, w + 0.2, 1.3, d + 0.2, at(0, y0 + 1.2, zc), "glass");
    // a cream parapet along each terrace edge.
    b.box(tone.cream, w + 0.4, 0.5, 0.4, at(0, y1, inward * (d - 0.5)));
  }
  b.box(tone.core, 18, 1.2, 6, at(0, 21, (inward * (depth - 10.5)) / 2));

  // the porte-cochere: a flat canopy on four columns.
  const porch = site.porch;
  b.site(porch.x, porch.z, porch.heading);
  b.box(tone.cream, 20, 0.8, 11, at(0, 5, 5.5));
  for (const x of [-8.5, 8.5]) for (const zz of [3, 9.5]) b.box(tone.white, 0.7, 5, 0.7, at(x, 0, zz));
  b.box(tone.paving, 20, 0.12, 11, at(0, 0, 5.5));
}

// ------------------------------------------------------------ intercontinental

// william tabler's 1966 hotel as massing: a pale guest-room slab of nine
// floors with horizontal window bands, on a two-storey podium with a glazed
// ground floor, a porte-cochere to the north-west and a pool to the south-east.
function intercontinental(b, site, k) {
  const { at, tone } = k;
  b.site(site.x, site.z, site.heading);
  b.box(tone.paving, 80, 0.12, 22, at(0, 0, -25));
  b.box(local.pale, 76, 8, 32, at(0, 0, 1));
  b.box(tone.glass, 76.3, 3.2, 32.3, at(0, 0.6, 1), "glass");
  b.box(tone.white, 76.6, 0.7, 32.6, at(0, 7.6, 1));
  // the slab: 25 m of rooms above the podium.
  b.box(local.pale, 64, 25, 16, at(0, 8, 0));
  for (let y = 9.1; y < 32; y += 2.8) b.box(tone.mirror, 63, 1.5, 16.2, at(0, y, 0), "glass");
  for (const x of [-32.2, 32.2]) b.box(tone.white, 1.4, 25.6, 17, at(x, 8, 0));
  b.box(tone.white, 65, 0.8, 17, at(0, 33, 0));
  b.box(tone.core, 18, 1.2, 8, at(6, 33.3, 0));
  // porte-cochere.
  b.box(tone.white, 24, 0.8, 12, at(-8, 5.2, -21));
  for (const x of [-18, 2]) b.box(tone.white, 0.8, 5.2, 0.8, at(x, 0, -26));
  // the pool deck behind.
  b.box(tone.paving, 50, 0.2, 22, at(4, 0, 28));
  b.box(tone.water, 26, 0.3, 9, at(4, 0, 28), "water");
  for (const x of [-18, -6, 6, 18]) {
    b.box(tone.steel, 0.2, 3.5, 0.2, at(x, 0, 38));
    b.box(tone.lamp, 0.5, 0.35, 0.5, at(x, 3.5, 38), "glow");
  }
}

// ---------------------------------------------------------- jamuna future park

// the mall as one long block on its mapped outline: glazed floor bands, a
// white cornice over a red sign band, three glass entrance drums on the west
// face, and a glazed dome over the central atrium.
function jamuna(b, site, k) {
  const { at, tone, mesh, prism } = k;
  const outline = site.outline;
  b.world();
  b.add("solid", mesh(prism(outline, 0, 28)), tone.cream);
  for (const y of [1, 7, 12.5, 18]) b.add("glass", mesh(prism(offset(k, outline, 0.25), y, y + 2.8, { top: false })), tone.glass);
  b.add("solid", mesh(prism(offset(k, outline, 0.35), 28, 29.8, { top: false })), tone.white);
  // the sign band along the avenue front, and lamps under it.
  const sign = Math.sign(k.signedArea(outline)) || 1;
  for (let i = 0; i < 5; i++) {
    band(k, b, sign, outline[i], outline[i + 1], 23.4, 26.6, 0.5, 0.6, local.sign);
    band(k, b, sign, outline[i], outline[i + 1], 22.6, 23.1, 0.4, 0.3, tone.lamp, "glow");
  }
  for (const [x, z] of site.atria) {
    b.cylinder(tone.glass, 9, 31, 16, at(x, 0, z), { bucket: "glass" });
    b.cylinder(tone.white, 9.4, 0.8, 16, at(x, 31, z));
    b.add("glass", dome(k, 8.6, 3.2, 16, 3), tone.glass, at(x, 31.8, z));
    b.cylinder(tone.white, 9.4, 0.6, 16, at(x, 6, z), { open: true });
  }
  // roof: a central glazed dome, two smaller skylights and plant.
  b.site(site.x, site.z, site.heading);
  b.cylinder(tone.white, 23, 1, 24, at(0, 28, 0));
  b.add("glass", dome(k, 22, 6, 24, 4), tone.glass, at(0, 29, 0));
  for (const x of [-60, 60]) b.add("glass", dome(k, 10, 3.5, 12, 3), tone.glass, at(x, 28, 0));
  for (const [x, zz] of [
    [-30, -40],
    [30, 40],
    [35, -45],
    [-35, 45],
  ])
    b.box(tone.core, 14, 2.4, 8, at(x, 28, zz));
}

// ----------------------------------------------------------------- terminal 3

// a long glazed terminal under one undulating roof. the roof waves along the
// building, cambers across it, and cantilevers over the landside kerb on
// tree columns; an elevated departures road runs under its edge.
function terminal(b, site, k) {
  const { tone, mesh, tri, quad, prism } = k;
  const plan = site.plan;
  const slices = plan.slices;
  const across = 6;
  // the roof, in the terminal's own frame.
  b.site(site.x, site.z, plan.heading);
  const roof = [];
  const grid = slices.map((q) =>
    Array.from({ length: across + 1 }, (_, j) => {
      const v = q.lo + ((q.hi - q.lo) * j) / across;
      const y = eaves(q, q.u, v);
      return { low: [q.u, y, v], high: [q.u, y + 1.6, v] };
    }),
  );
  for (let i = 0; i + 1 < grid.length; i++) {
    for (let j = 0; j < across; j++) {
      const [p, q, r, s] = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
      quad(roof, p.high, q.high, r.high, s.high, [0, 1, 0]);
      quad(roof, p.low, q.low, r.low, s.low, [0, -1, 0]);
    }
    for (const [j, side] of [
      [0, -1],
      [across, 1],
    ]) {
      const [p, q] = [grid[i][j], grid[i + 1][j]];
      quad(roof, p.low, q.low, q.high, p.high, [0, 0, side]);
    }
  }
  for (const [i, side] of [
    [0, -1],
    [grid.length - 1, 1],
  ])
    for (let j = 0; j < across; j++) {
      const [p, q] = [grid[i][j], grid[i][j + 1]];
      quad(roof, p.low, q.low, q.high, p.high, [side, 0, 0]);
    }
  b.add("solid", mesh(roof), local.roof);

  // glazed walls rise from the outline to the roof's underside.
  const at = (u) => {
    const f = Math.max(0, Math.min(slices.length - 1.001, (u - slices[0].u) / (slices[1].u - slices[0].u)));
    const i = Math.floor(f),
      t = f - i;
    const [p, q] = [slices[i], slices[i + 1]];
    return { u, lo: p.lo + (q.lo - p.lo) * t, hi: p.hi + (q.hi - p.hi) * t };
  };
  const walls = [];
  const sign = Math.sign(k.signedArea(plan.local)) || 1;
  for (let i = 0; i < plan.local.length; i++) {
    const [p, q] = [plan.local[i], plan.local[(i + 1) % plan.local.length]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.ceil(l / T3.slice));
    const out = [sign * (q[1] - p[1]), 0, -sign * (q[0] - p[0])];
    for (let m = 0; m < n; m++) {
      const [f0, f1] = [m / n, (m + 1) / n];
      const a = [p[0] + (q[0] - p[0]) * f0, p[1] + (q[1] - p[1]) * f0];
      const c = [p[0] + (q[0] - p[0]) * f1, p[1] + (q[1] - p[1]) * f1];
      const ya = eaves(at(a[0]), a[0], a[1]) + 0.2,
        yc = eaves(at(c[0]), c[0], c[1]) + 0.2;
      quad(walls, [a[0], 0, a[1]], [c[0], 0, c[1]], [c[0], yc, c[1]], [a[0], ya, a[1]], out);
    }
  }
  b.add("glass", mesh(walls), tone.glass);
  // floor slabs read through the glass as white bands.
  b.world();
  const grown = offset(k, site.outline, 0.3);
  for (const y of [0, 7.5, 14.5]) b.add("solid", mesh(prism(grown, y, y + (y ? 0.8 : 0.9), { top: false })), tone.white);

  // the elevated departures road along the kerb, and the roof's tree columns.
  b.site(site.x, site.z, plan.heading);
  const road = [];
  for (let i = 0; i + 1 < slices.length; i++) {
    const [p, q] = [slices[i], slices[i + 1]];
    const [p0, p1, q0, q1] = [p.inner - 11.5, p.inner - 1, q.inner - 11.5, q.inner - 1];
    quad(road, [p.u, 8.4, p0], [q.u, 8.4, q0], [q.u, 8.4, q1], [p.u, 8.4, p1], [0, 1, 0]);
    quad(road, [p.u, 7.4, p0], [q.u, 7.4, q0], [q.u, 7.4, q1], [p.u, 7.4, p1], [0, -1, 0]);
    quad(road, [p.u, 7.4, p0], [q.u, 7.4, q0], [q.u, 8.4, q0], [p.u, 8.4, p0], [0, 0, -1]);
    tri(road, [p.u, 8.4, p0], [q.u, 8.4, q0], [p.u, 9.4, p0], [0, 0, -1]);
  }
  b.add("solid", mesh(road), tone.concrete);
  for (let i = 2; i < slices.length - 2; i += 4) {
    const q = slices[i];
    b.strut(tone.concrete, [q.u, 0, q.inner - 6], [q.u, 7.4, q.inner - 6], 1.6);
    // a tree column at the canopy's edge, branching into the roof.
    const base = [q.u, 0, q.lo + 1.5];
    const fork = [q.u, 13, q.lo + 1.5];
    b.strut(tone.white, base, fork, 1.1);
    for (const du of [-5, 5]) {
      const tip = [q.u + du, 0, at(q.u + du).lo + 0.6];
      tip[1] = eaves(at(tip[0]), tip[0], tip[2]) - 0.1;
      b.strut(tone.white, fork, tip, 0.5);
    }
  }
}

// --------------------------------------------------------- hatirjheel amphitheatre

// concentric stepped seating rising westward from a round stage at the water,
// clipped to the mapped outline, with a low shell over the stage.
const BOWL = { inner: 11, tread: 2.8, rise: 0.33, tiers: 18, step: (5 * Math.PI) / 180 };

function amphitheatre(b, site, k) {
  const { at, tone, mesh, quad } = k;
  const outline = site.outline;
  b.site(site.x, site.z, 0);
  // local points are [east, south]; the frame maps them to world.
  const world = (e, s) => k.placed(site.x, site.z, 0, [[e, s]])[0];
  const fits = (e, s) => k.inside(outline, ...world(e, s));
  const P = (r, a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
  const n = Math.round((2 * Math.PI) / BOWL.step);
  const radius = (i) => BOWL.inner + i * BOWL.tread;
  const keep = (i, j) => {
    if (i < 0 || i >= BOWL.tiers) return false;
    const [a0, a1] = [j * BOWL.step, (j + 1) * BOWL.step];
    const [r0, r1] = [radius(i), radius(i + 1)];
    return [
      [r0, a0],
      [r1, a0],
      [r0, a1],
      [r1, a1],
    ].every(([r, a]) => fits(r * Math.cos(a), r * Math.sin(a)));
  };
  const treads = [],
    risers = [];
  for (let i = 0; i < BOWL.tiers; i++) {
    const y = (i + 1) * BOWL.rise;
    const [r0, r1] = [radius(i), radius(i + 1)];
    for (let j = 0; j < n; j++) {
      if (!keep(i, j)) continue;
      const [a0, a1] = [j * BOWL.step, (j + 1) * BOWL.step];
      const mid = (a0 + a1) / 2;
      quad(treads, P(r0, a0, y), P(r1, a0, y), P(r1, a1, y), P(r0, a1, y), [0, 1, 0]);
      // the riser faces the stage; open sides and backs are closed to the ground.
      const below = keep(i - 1, j) ? y - BOWL.rise : 0;
      quad(risers, P(r0, a0, below), P(r0, a1, below), P(r0, a1, y), P(r0, a0, y), [-Math.cos(mid), 0, -Math.sin(mid)]);
      if (!keep(i + 1, j)) quad(risers, P(r1, a0, 0), P(r1, a1, 0), P(r1, a1, y), P(r1, a0, y), [Math.cos(mid), 0, Math.sin(mid)]);
      for (const [dj, a] of [
        [-1, a0],
        [1, a1],
      ])
        if (!keep(i, j + dj)) quad(risers, P(r0, a, 0), P(r1, a, 0), P(r1, a, y), P(r0, a, y), [-Math.sin(a) * dj, 0, Math.cos(a) * dj]);
    }
  }
  b.add("solid", mesh(treads), tone.paving);
  b.add("solid", mesh(risers), tone.brick);

  // the stage, a round platform at the water, under a low open shell that
  // turns its back to the lake.
  b.cylinder(tone.marble, 7.6, 1.1, 24, at(0, 0, 0));
  const shell = (r) => new k.T.SphereGeometry(r, 12, 4, 0, Math.PI, 0, Math.PI / 2).scale(1, 0.78, 1);
  b.add("solid", shell(6.8), tone.white, at(0, 1.1, 0, Math.PI / 2));
  b.add("solid", inward(shell(6.6)), tone.white, at(0, 1.1, 0, Math.PI / 2));
  for (let j = 0; j < 8; j++) {
    const a = Math.PI / 2 + (j * Math.PI) / 7;
    b.box(tone.lamp, 0.3, 0.6, 0.3, at(7.2 * Math.cos(a), 1.1, 7.2 * Math.sin(a)), "glow");
  }
}
