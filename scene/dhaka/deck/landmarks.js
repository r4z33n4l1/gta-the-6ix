import * as T from "./three.js";
import { buildCity, describeCity } from "./landmarks-city.js";

// modules with more sites, each with describe(kit) and build(builder, site, kit).
export const MODULES = {
  city: { describe: describeCity, build: buildCity },
};
export const FILES = ["landmarks.js", ...Object.keys(MODULES).map((name) => `landmarks-${name}.js`)];

// original low-poly landmarks for the dhaka regional world. every shape here is
// modelled from primitives in metres; nothing is copied art, a texture or a logo.
// positions and outlines come from openstreetmap (see SURVEY), projected with
// the regional origin: x runs south, z runs west, y is up, terrain is flat.

export const origin = { latitude: 23.7806, longitude: 90.4168 };

export function project(latitude, longitude) {
  return [(origin.latitude - latitude) * 111100, (origin.longitude - longitude) * 101900];
}

// @survey-begin
// openstreetmap, (c) openstreetmap contributors, odbl. extracted from the
// bangladesh extract; [latitude, longitude] rounded to 6 places.
const SURVEY = {
  parliament: {
    osm: [24448328],
    anchor: [23.76229, 90.378544], // centre of the mapped outline (way 24448328)
    heading: 0,
    spread: 1.2, // the mapped outline spans 151 m east-west and 174 m north-south
    outline: [[23.761919, 90.378405], [23.761863, 90.378361], [23.7618, 90.378312], [23.761831, 90.378271], [23.761904, 90.378171], [23.761915, 90.378172], [23.761928, 90.378165], [23.761937, 90.378156], [23.761944, 90.378144], [23.761949, 90.37813], [23.761949, 90.378113], [23.76205, 90.377984], [23.76217, 90.378089], [23.762187, 90.378088], [23.762186, 90.37805], [23.762247, 90.378048], [23.762247, 90.37804], [23.762237, 90.378041], [23.762215, 90.378041], [23.762198, 90.378034], [23.762181, 90.378026], [23.762168, 90.378014], [23.762156, 90.377997], [23.762146, 90.377976], [23.762141, 90.377952], [23.762139, 90.377922], [23.762146, 90.377893], [23.762168, 90.377858], [23.762189, 90.377831], [23.762215, 90.377819], [23.762238, 90.377815], [23.762295, 90.377813], [23.762304, 90.377997], [23.762342, 90.377997], [23.762337, 90.377807], [23.762398, 90.377804], [23.762429, 90.377808], [23.762461, 90.377824], [23.762488, 90.377848], [23.762503, 90.377874], [23.762511, 90.377909], [23.762507, 90.377948], [23.762492, 90.377978], [23.762461, 90.378011], [23.762438, 90.378022], [23.762406, 90.378033], [23.762471, 90.378031], [23.76247, 90.378069], [23.762484, 90.378069], [23.762593, 90.377946], [23.762709, 90.378051], [23.762711, 90.378068], [23.762718, 90.378083], [23.762727, 90.378092], [23.762737, 90.378098], [23.762749, 90.378101], [23.762762, 90.378098], [23.762886, 90.378207], [23.762772, 90.378329], [23.762786, 90.37834], [23.763053, 90.378333], [23.763063, 90.378454], [23.763014, 90.378457], [23.763018, 90.378524], [23.763067, 90.378524], [23.763072, 90.378646], [23.762813, 90.378652], [23.762799, 90.378667], [23.76293, 90.378792], [23.762828, 90.378921], [23.762807, 90.378923], [23.762787, 90.378937], [23.762779, 90.378959], [23.76278, 90.378982], [23.762679, 90.379112], [23.762553, 90.378986], [23.762536, 90.379006], [23.762555, 90.379023], [23.76257, 90.379047], [23.762577, 90.379068], [23.76258, 90.379086], [23.762581, 90.379118], [23.762553, 90.379121], [23.762567, 90.379263], [23.762282, 90.379284], [23.762268, 90.379147], [23.762234, 90.379149], [23.762233, 90.379131], [23.762233, 90.379112], [23.762233, 90.379094], [23.762235, 90.379076], [23.76224, 90.379063], [23.762248, 90.379051], [23.762256, 90.379038], [23.762241, 90.379022], [23.762142, 90.379163], [23.762025, 90.37905], [23.762025, 90.379037], [23.762019, 90.379028], [23.762012, 90.37902], [23.762003, 90.379016], [23.761995, 90.379013], [23.761982, 90.379012], [23.76185, 90.378886], [23.761941, 90.37875], [23.761939, 90.378727], [23.761918, 90.37873], [23.761893, 90.378724], [23.761878, 90.37872], [23.761863, 90.378713], [23.761847, 90.378703], [23.761832, 90.378689], [23.761811, 90.378656], [23.761816, 90.378672], [23.761817, 90.378692], [23.761816, 90.378714], [23.761806, 90.378732], [23.761794, 90.378751], [23.76178, 90.378762], [23.761761, 90.378767], [23.761741, 90.378767], [23.76173, 90.378764], [23.761717, 90.378758], [23.761707, 90.378747], [23.761698, 90.378736], [23.761692, 90.378718], [23.761691, 90.378703], [23.761636, 90.378705], [23.761635, 90.378722], [23.761633, 90.378732], [23.761623, 90.378748], [23.761609, 90.378762], [23.761595, 90.37877], [23.761579, 90.378776], [23.76157, 90.378777], [23.761553, 90.378775], [23.761537, 90.378765], [23.761521, 90.378752], [23.761509, 90.378727], [23.761508, 90.378709], [23.761513, 90.378683], [23.761522, 90.378664], [23.761529, 90.378649], [23.76154, 90.378637], [23.761555, 90.378628], [23.761568, 90.378627], [23.761568, 90.378572], [23.761549, 90.37857], [23.761536, 90.378565], [23.761525, 90.378555], [23.761511, 90.378533], [23.76151, 90.378508], [23.76151, 90.378482], [23.761519, 90.378459], [23.761533, 90.378441], [23.761554, 90.378428], [23.761577, 90.378424], [23.761592, 90.378425], [23.761608, 90.378435], [23.761623, 90.378446], [23.761634, 90.378462], [23.761639, 90.378488], [23.76169, 90.378485], [23.761692, 90.378459], [23.761704, 90.378442], [23.76172, 90.378423], [23.761739, 90.378415], [23.761762, 90.378413], [23.761782, 90.378415], [23.7618, 90.378429], [23.761813, 90.378445], [23.761817, 90.378466], [23.761815, 90.378501], [23.761843, 90.378469], [23.761858, 90.378454], [23.761874, 90.378445], [23.761889, 90.378435], [23.761909, 90.378431], [23.761918, 90.378431]],
    water: [
      [[23.763171, 90.379993], [23.7632, 90.379994], [23.76444, 90.381128], [23.764461, 90.38144], [23.764768, 90.381423], [23.764869, 90.382665], [23.764818, 90.382632], [23.764775, 90.382136], [23.764526, 90.382156], [23.76451, 90.381797], [23.764159, 90.381825], [23.764141, 90.381517], [23.763704, 90.38154], [23.763686, 90.381113], [23.763433, 90.381127], [23.763422, 90.380792], [23.763043, 90.380806], [23.763032, 90.380501], [23.762626, 90.380516], [23.762612, 90.380035], [23.762372, 90.38003], [23.762346, 90.379952], [23.762343, 90.379923], [23.762359, 90.379902], [23.762368, 90.379877], [23.76237, 90.379851], [23.762365, 90.379824], [23.762353, 90.379801], [23.762336, 90.379782], [23.762339, 90.379739], [23.761944, 90.379749], [23.761921, 90.379477], [23.761517, 90.379519], [23.76147, 90.379505], [23.761431, 90.379507], [23.761406, 90.379182], [23.761367, 90.379184], [23.761308, 90.37863], [23.761307, 90.378575], [23.761331, 90.378497], [23.761325, 90.378397], [23.761321, 90.378333], [23.76131, 90.378155], [23.761332, 90.378153], [23.761313, 90.377809], [23.761896, 90.377769], [23.761797, 90.376447], [23.762027, 90.376433], [23.762064, 90.376777], [23.762505, 90.376741], [23.762481, 90.376305], [23.762894, 90.37626], [23.762865, 90.375853], [23.763254, 90.375813], [23.76325, 90.375448], [23.763608, 90.375432], [23.763652, 90.375366], [23.763628, 90.374836], [23.764146, 90.374806], [23.764056, 90.37366], [23.764178, 90.373648], [23.764284, 90.37492], [23.762795, 90.376832], [23.76289, 90.377975], [23.763057, 90.378079]], // way 443042194, the assembly lake
      [[23.764588, 90.375066], [23.764621, 90.375039], [23.764645, 90.375034], [23.764666, 90.375043], [23.764684, 90.375052], [23.764806, 90.375369], [23.764925, 90.375732], [23.764945, 90.375808], [23.765027, 90.37611], [23.765091, 90.376358], [23.765174, 90.376701], [23.76525, 90.377113], [23.765304, 90.377431], [23.765314, 90.37749], [23.765363, 90.377839], [23.765399, 90.378226], [23.765407, 90.378422], [23.765436, 90.379181], [23.765434, 90.379565], [23.765433, 90.379648], [23.765399, 90.380075], [23.765334, 90.380731], [23.765328, 90.380789], [23.765251, 90.381287], [23.765167, 90.381741], [23.765162, 90.38177], [23.765146, 90.381778], [23.765121, 90.381768], [23.765102, 90.381749], [23.764927, 90.379492], [23.765013, 90.379482], [23.764827, 90.377153], [23.764746, 90.377153], [23.764741, 90.377108]], // way 438559926, crescent lake
    ],
  },
  minar: { osm: [], node: 401826555, anchor: [23.727211, 90.396637], heading: 0 },
  bashundhara: {
    osm: [24448713],
    anchor: [23.751292, 90.390596],
    podium: 36, // 8 mapped levels
    tower: 80, // 19 storeys in all
    outline: [[23.751571, 90.390099], [23.751603, 90.39012], [23.751629, 90.390143], [23.751656, 90.390186], [23.751695, 90.390285], [23.751738, 90.390296], [23.751739, 90.390378], [23.75171, 90.390552], [23.751728, 90.390616], [23.751725, 90.390716], [23.751705, 90.390809], [23.751671, 90.390878], [23.75163, 90.391103], [23.751586, 90.391222], [23.751495, 90.391312], [23.751414, 90.391295], [23.7514, 90.391371], [23.751263, 90.391352], [23.751059, 90.391356], [23.750857, 90.391339], [23.750654, 90.391294], [23.750542, 90.391269], [23.750657, 90.390742], [23.750737, 90.390758], [23.750788, 90.390475], [23.750713, 90.390456], [23.75073, 90.390388], [23.750788, 90.389991], [23.750815, 90.389997], [23.750837, 90.389869], [23.751231, 90.389945], [23.751225, 90.389992], [23.751535, 90.390049], [23.75153, 90.390091]],
  },
  // police plaza concord, gulshan 1, on hatirjheel: the mapped outline (way
  // 366560370) with its curved front to gulshan avenue. heights: 78 m and 70 m
  // towers (google open buildings measures 75-80 m) over a 24 m podium.
  plaza: {
    osm: [366560370],
    outline: [[23.772805, 90.415822], [23.772729, 90.415835], [23.772575, 90.416327], [23.772572, 90.416348], [23.773129, 90.416522], [23.77322, 90.415996], [23.77319, 90.415932], [23.773134, 90.415893], [23.77307, 90.415859], [23.773014, 90.415841], [23.772945, 90.415827], [23.772877, 90.415822]],
    // the kerb of the local street in front of the doors, on the road graph.
    kerb: [23.772958, 90.415691],
  },
  bridges: [
    { id: "modhubag", name: "Modhubag Bridge", kind: "road", width: 12.5, arches: 2, osm: [222972001, 444405431], line: [[23.760467, 90.409958], [23.761306, 90.408334]] },
    { id: "gulshan-link", name: "Hatirjheel Gulshan link bridge", kind: "road", width: 13, arches: 2, osm: [222971703, 444229773], line: [[23.767203, 90.413605], [23.768509, 90.412338]] },
    { id: "west", name: "Hatirjheel west bridge", kind: "road", width: 8.5, arches: 1, osm: [315929354], line: [[23.753766, 90.403415], [23.753786, 90.40231]] },
    { id: "rampura", name: "Hatirjheel Rampura bridge", kind: "road", width: 8.5, arches: 1, osm: [315929358], line: [[23.769071, 90.422611], [23.768197, 90.422287]] },
    // the two short crossings between police plaza and gulshan lake. the link
    // road is a single one-way carriageway; the tertiary pair is drawn on the
    // centreline between its two one-way ways.
    { id: "link-road", name: "Hatir Jheel Link Road bridge", kind: "road", width: 9, arches: 0, oneway: true, osm: [444362405], line: [[23.772957, 90.417225], [23.77297, 90.417307], [23.772975, 90.417402], [23.772973, 90.41748], [23.772967, 90.41754], [23.772951, 90.417637], [23.77293, 90.417713], [23.772893, 90.417815], [23.77285, 90.417893], [23.772805, 90.41796], [23.772755, 90.418019]] },
    { id: "plaza-road", name: "Hatirjheel Police Plaza bridge", kind: "road", width: 10, arches: 0, osm: [606381413, 697817607, 1108264285], line: [[23.773399, 90.41735], [23.77292, 90.418216]] },
    { id: "walk-middle", name: "Hatirjheel footbridge", kind: "foot", width: 4.5, arches: 0, osm: [473550433], line: [[23.764447, 90.411998], [23.764759, 90.410936], [23.76481, 90.41074]] },
    { id: "walk-water", name: "Hatirjheel walkway over water", kind: "foot", width: 3.5, arches: 0, osm: [496265158], line: [[23.767453, 90.409123], [23.768833, 90.409381]] },
    { id: "walk-plaza-a", name: "Hatirjheel plaza footbridge", kind: "foot", width: 3.5, arches: 0, osm: [496264233], line: [[23.771666, 90.412688], [23.771555, 90.412716], [23.771608, 90.412874], [23.771674, 90.413037], [23.7718, 90.413377], [23.77183, 90.413359], [23.771742, 90.413122], [23.771811, 90.413036]] },
    { id: "walk-plaza-b", name: "Hatirjheel plaza footbridge", kind: "foot", width: 3.5, arches: 0, osm: [1065574905], line: [[23.771453, 90.413198], [23.771379, 90.413132], [23.771313, 90.413074], [23.771258, 90.413037], [23.771185, 90.412992], [23.771118, 90.412964], [23.77111, 90.412997], [23.771172, 90.413025], [23.771258, 90.413076], [23.771348, 90.413152], [23.771401, 90.413214], [23.771496, 90.413333], [23.771682, 90.413507]] },
  ],
};
// @survey-end

const tone = {
  concrete: "#a29d92",
  core: "#77726a",
  shade: "#4a4741",
  marble: "#ece7dc",
  paving: "#b3ab9c",
  brick: "#a4543c",
  steel: "#3f454c",
  white: "#f2f0ea",
  cream: "#ddd3c1",
  sun: "#b51f2b",
  granite: "#8b857a",
  glass: "#6a8899",
  mirror: "#3b5566",
  water: "#ffffff",
  lamp: "#ffd7a1",
  asphalt: "#3d4044",
};

// ---------------------------------------------------------------- geometry kit

function at(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
  const m = new T.Matrix4().makeTranslation(x, y, z);
  if (ry) m.multiply(new T.Matrix4().makeRotationY(ry));
  if (rx) m.multiply(new T.Matrix4().makeRotationX(rx));
  if (rz) m.multiply(new T.Matrix4().makeRotationZ(rz));
  return m;
}

const nest = (parent, child) => parent.clone().multiply(child);

// a triangle wound so that its face normal agrees with the hint.
function tri(out, a, b, c, hint) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2];
  const vx = c[0] - a[0],
    vy = c[1] - a[1],
    vz = c[2] - a[2];
  const dot = (uy * vz - uz * vy) * hint[0] + (uz * vx - ux * vz) * hint[1] + (ux * vy - uy * vx) * hint[2];
  if (dot < 0) out.push(...a, ...c, ...b);
  else out.push(...a, ...b, ...c);
}

function quad(out, a, b, c, d, hint) {
  tri(out, a, b, c, hint);
  tri(out, a, c, d, hint);
}

function mesh(positions) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

export function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i],
      [x1, z1] = points[(i + 1) % points.length];
    area += x0 * z1 - x1 * z0;
  }
  return area / 2;
}

// a vertical extrusion of an [x, z] outline, open at the bottom.
export function prism(points, y0, y1, { top = true, walls = true, out = [] } = {}) {
  const s = Math.sign(signedArea(points)) || 1;
  if (walls)
    for (let i = 0; i < points.length; i++) {
      const [x0, z0] = points[i],
        [x1, z1] = points[(i + 1) % points.length];
      const dx = x1 - x0,
        dz = z1 - z0;
      quad(out, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [s * dz, 0, -s * dx]);
    }
  if (top) {
    const contour = points.map(([x, z]) => new T.Vector2(x, z));
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(contour, [])) {
      const p = (i) => [points[i][0], y1, points[i][1]];
      tri(out, p(a), p(b), p(c), [0, 1, 0]);
    }
  }
  return out;
}

// a wall in its own frame: x across [-w/2, w/2], y up [0, h], thickness on z,
// pierced by convex [x, y] apertures with deep reveals.
export function perforated(w, h, t, holes = []) {
  const out = [];
  const outer = [
    [-w / 2, 0],
    [w / 2, 0],
    [w / 2, h],
    [-w / 2, h],
  ];
  const points = [...outer, ...holes.flat()];
  const faces = T.ShapeUtils.triangulateShape(
    outer.map(([x, y]) => new T.Vector2(x, y)),
    holes.map((hole) => hole.map(([x, y]) => new T.Vector2(x, y))),
  );
  for (const side of [1, -1]) {
    const p = (i) => [points[i][0], points[i][1], (side * t) / 2];
    for (const [a, b, c] of faces) tri(out, p(a), p(b), p(c), [0, 0, side]);
  }
  const ring = (loop, centre, sign) => {
    for (let i = 0; i < loop.length; i++) {
      const [x0, y0] = loop[i],
        [x1, y1] = loop[(i + 1) % loop.length];
      const hint = [sign * ((x0 + x1) / 2 - centre[0]), sign * ((y0 + y1) / 2 - centre[1]), 0];
      quad(out, [x0, y0, t / 2], [x1, y1, t / 2], [x1, y1, -t / 2], [x0, y0, -t / 2], hint);
    }
  };
  ring(outer, [0, h / 2], 1);
  for (const hole of holes) {
    const centre = hole.reduce((c, [x, y]) => [c[0] + x / hole.length, c[1] + y / hole.length], [0, 0]);
    ring(hole, centre, -1);
  }
  return mesh(out);
}

export const aperture = {
  circle: (x, y, r, n = 20) =>
    Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n)]),
  rect: (x, y, w, h) => [
    [x - w / 2, y],
    [x + w / 2, y],
    [x + w / 2, y + h],
    [x - w / 2, y + h],
  ],
  triangle: (x, y, w, h) => [
    [x - w / 2, y],
    [x + w / 2, y],
    [x, y + h],
  ],
  // a round-headed opening: a rectangle with a semicircle above it.
  arch: (x, y, w, h, n = 10) => [
    [x - w / 2, y],
    [x + w / 2, y],
    ...Array.from({ length: n + 1 }, (_, i) => {
      const a = (Math.PI * i) / n;
      return [x + (w / 2) * Math.cos(a), y + h - w / 2 + (w / 2) * Math.sin(a)];
    }),
  ],
};

// surfaces drawn with the dhaka facade kit's window atlases (deck/facades.js), when
// addLandmarks is given its facadeMaterial: the bay, storey and canvas grid of each.
// a model puts glass in "glass" and masonry with punched windows in "dk_office".
export const FACADES = {
  glass: { kind: "dk_curtain", bay: 1.5, storey: 3.6, grid: [6, 4] },
  dk_office: { kind: "dk_office", bay: 2.2, storey: 3.4, grid: [4, 4] },
};
// a model's led screens go in "led": each box face shows one whole screen of the
// facade kit's led canvas (deck/facades.js LED, cols by rows), the next screen for
// each box, untinted. without the kit they join the plain glow in their colours.
export const LED_SCREENS = { kind: "dk_led", grid: [4, 2] };

// split a non-indexed geometry into its walls and its near-horizontal faces.
function splitFlats(g) {
  const position = g.attributes.position.array,
    normal = g.attributes.normal.array;
  const keep = [[], []];
  for (let t = 0; t < position.length; t += 9) {
    const flat = Math.abs(normal[t + 1] + normal[t + 4] + normal[t + 7]) > 1.5;
    keep[flat ? 1 : 0].push(t);
  }
  return keep.map((list) => {
    if (!list.length) return null;
    const p = new Float32Array(list.length * 9),
      n = new Float32Array(list.length * 9);
    list.forEach((t, i) => {
      p.set(position.subarray(t, t + 9), i * 9);
      n.set(normal.subarray(t, t + 9), i * 9);
    });
    const out = new T.BufferGeometry();
    out.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    out.setAttribute("normal", new T.Float32BufferAttribute(n, 3));
    return out;
  });
}

// texture coordinates from world position: one bay across and one storey up per
// cell of the canvas, along each wall's own horizontal direction.
function worldUv(g, { bay, storey, grid }) {
  const position = g.attributes.position.array,
    normal = g.attributes.normal.array;
  const uv = new Float32Array((position.length / 3) * 2);
  for (let t = 0; t < position.length; t += 9) {
    const nx = normal[t] + normal[t + 3] + normal[t + 6],
      ny = normal[t + 1] + normal[t + 4] + normal[t + 7],
      nz = normal[t + 2] + normal[t + 5] + normal[t + 8];
    const h = Math.hypot(nx, nz);
    for (let v = 0; v < 3; v++) {
      const [x, y, z] = [position[t + v * 3], position[t + v * 3 + 1], position[t + v * 3 + 2]];
      const o = (t / 3 + v) * 2;
      if (h < Math.abs(ny) * 0.5) {
        uv[o] = x / (bay * grid[0]);
        uv[o + 1] = z / (bay * grid[0]);
      } else {
        uv[o] = (x * -nz + z * nx) / h / (bay * grid[0]);
        uv[o + 1] = -y / storey / grid[1];
      }
    }
  }
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
}

class Kit {
  constructor() {
    this.buckets = { solid: [], glass: [], water: [], glow: [] };
    this.frame = new T.Matrix4();
  }
  // a site frame: local x east, local z south, y up, rotated by heading
  // (counter-clockwise from above). spread stretches plans, never heights.
  site(x, z, heading = 0, spread = 1) {
    this.frame = at(x, 0, z, Math.PI / 2 + heading).multiply(new T.Matrix4().makeScale(spread, 1, spread));
  }
  world() {
    this.frame = new T.Matrix4();
  }
  add(bucket, geometry, colour, matrix) {
    let g = geometry.index ? geometry.toNonIndexed() : geometry;
    const screen = bucket === "led";
    for (const name of Object.keys(g.attributes))
      if (name !== "position" && name !== "normal" && !(screen && name === "uv")) g.deleteAttribute(name);
    if (screen) {
      const [cols, rows] = LED_SCREENS.grid;
      const k = (this.screens = (this.screens ?? 0) + 1) - 1;
      const [c, r] = [k % cols, Math.floor(k / cols) % rows];
      const uv = g.attributes.uv.array;
      for (let i = 0; i < uv.length; i += 2) {
        uv[i] = (c + uv[i]) / cols;
        uv[i + 1] = (r + 1 - uv[i + 1]) / rows;
      }
    }
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    g.applyMatrix4(this.frame);
    const surface = FACADES[bucket];
    if (surface) {
      // glass and facade-kit walls: their roofs and soffits stay plain solid.
      if (bucket !== "glass") {
        const [walls, flats] = splitFlats(g);
        if (flats) this.add("solid", flats, colour);
        if (!walls) return;
        g = walls;
      }
      worldUv(g, surface);
    }
    const c = new T.Color(colour);
    const rgb = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < rgb.length; i += 3) rgb.set([c.r, c.g, c.b], i);
    g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
    (this.buckets[bucket] ??= []).push(g);
  }
  // boxes and cylinders stand on their base, so a rotation pivots there.
  box(colour, w, h, d, matrix, bucket = "solid") {
    this.add(bucket, new T.BoxGeometry(w, h, d).translate(0, h / 2, 0), colour, matrix);
  }
  cylinder(colour, r, h, segments, matrix, { bucket = "solid", top = r, open = false } = {}) {
    this.add(bucket, new T.CylinderGeometry(top, r, h, segments, 1, open).translate(0, h / 2, 0), colour, matrix);
  }
  // a bar between two points, square in section.
  strut(colour, a, b, size, bucket = "solid") {
    const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = d.length();
    const m = new T.Matrix4().makeTranslation(...a);
    m.multiply(new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize())));
    this.add(bucket, new T.BoxGeometry(size, length, size).translate(0, length / 2, 0), colour, m);
  }
}

// ----------------------------------------------------------------- the sites

// the plaza's plan frame: a runs along the long back wall (about north), b
// toward the curved front (about west), in metres from the outline's centre.
export const mall = {
  podium: 24,
  levels: [6, 10.5, 15, 19.5],
  // the walk-in: a corridor through the curved front into a four-storey atrium.
  corridor: { a0: -2, a1: 6, b0: 6 },
  atrium: { a0: -9, a1: 13, b0: -12, b1: 6 },
  fountain: { a: 2, b: -3, r: 2.2 },
  // [a0, a1, b0, b1, top, kind]
  towers: [
    [2, 32, -43, -21, 78, "glass"],
    [-27, -11, -43, -25, 70, "grid"],
  ],
  plazaDepth: 8,
};


const ring = (points) => points.map(([lat, lon]) => project(lat, lon));

function centroid(points) {
  let x = 0,
    z = 0;
  for (const p of points) {
    x += p[0] / points.length;
    z += p[1] / points.length;
  }
  return [x, z];
}

// the long axis of an outline as a heading in the local (east, south) frame.
function axis(points) {
  let best = 0,
    heading = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, z0] = points[i],
      [x1, z1] = points[(i + 1) % points.length];
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (length > best) {
      best = length;
      // world x is south and z is west; east = -dz, south = dx.
      heading = -Math.atan2(x1 - x0, -(z1 - z0));
    }
  }
  return heading;
}

function inside(points, x, z) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i],
      [xj, zj] = points[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

function edgeDistance(points, x, z) {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const [ax, az] = points[i],
      [bx, bz] = points[(i + 1) % points.length];
    const dx = bx - ax,
      dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}

// local [east, south] points about a site, turned by its heading, in world metres.
function placed(x, z, heading, points) {
  const c = Math.cos(heading),
    s = Math.sin(heading);
  return points.map(([e, south]) => {
    const east = e * c + south * s,
      sth = -e * s + south * c;
    return [x + sth, z - east];
  });
}

const box = (west, east, north, south) => [
  [west, north],
  [east, north],
  [east, south],
  [west, south],
];

// the convex hull of [x, z] points, counter-clockwise.
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

const octagon = (r) => Array.from({ length: 8 }, (_, i) => [r * Math.cos((Math.PI * (i + 0.5)) / 4), r * Math.sin((Math.PI * (i + 0.5)) / 4)]);

// the parliament's parts in local [east, south] metres, after spreading.
const assembly = {
  plinth: 66,
  presidential: box(-45, 45, -140, -84),
  causeway: box(-9, 9, 80, 116),
  south: box(-90, 90, 112, 262),
};

// the outline of a strip around a polyline: the hull of every segment's own
// offset corners, so sharp turns stay covered.
function corridor(line, half) {
  const corners = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i],
      [bx, bz] = line[i + 1];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = (-(bz - az) / l) * half,
      nz = ((bx - ax) / l) * half;
    // a little past each end covers the rails' end posts.
    const tx = ((bx - ax) / l) * 0.5,
      tz = ((bz - az) / l) * 0.5;
    for (const side of [1, -1]) corners.push([ax - tx + side * nx, az - tz + side * nz], [bx + tx + side * nx, bz + tz + side * nz]);
  }
  return hull(corners);
}

const lineLength = (line) => line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]), 0);

function describe() {
  const s = SURVEY;
  const sites = [];

  {
    const p = s.parliament;
    const [x, z] = project(...p.anchor);
    const spread = p.spread;
    const parts = [
      ...octagon(assembly.plinth * spread),
      ...assembly.presidential,
      ...assembly.causeway,
      ...assembly.south,
    ];
    const [vx, vz] = placed(x, z, p.heading, [[230, 250]])[0];
    sites.push({
      id: "parliament",
      name: "National Parliament House",
      latitude: p.anchor[0],
      longitude: p.anchor[1],
      osm: p.osm,
      x,
      z,
      heading: p.heading,
      spread,
      height: 52,
      building: ring(p.outline),
      footprint: hull(placed(x, z, p.heading, parts)),
      water: p.water.map(ring),
      view: { from: [vx, 48, vz], at: [x, 22, z] },
    });
  }

  {
    const m = s.minar;
    const [x, z] = project(...m.anchor);
    const front = placed(x, z, m.heading, [[0, 46]])[0];
    sites.push({
      id: "shaheed-minar",
      name: "Central Shaheed Minar",
      latitude: m.anchor[0],
      longitude: m.anchor[1],
      osm: m.osm,
      x,
      z,
      heading: m.heading,
      height: 15,
      footprint: placed(x, z, m.heading, box(-36, 36, -22, 38)),
      view: { from: [front[0], 7, front[1]], at: [x, 7, z] },
    });
  }

  {
    const b = s.bashundhara;
    const outline = ring(b.outline);
    const [x, z] = centroid(outline);
    sites.push({
      id: "bashundhara-city",
      name: "Bashundhara City",
      latitude: b.anchor[0],
      longitude: b.anchor[1],
      osm: b.osm,
      x,
      z,
      heading: axis(outline),
      height: b.tower,
      podium: b.podium,
      footprint: outline,
      view: { from: [x + 200, 70, z + 160], at: [x, 38, z] },
    });
  }

  sites.push(describePlaza(s.plaza));

  for (const bridge of s.bridges) {
    const line = ring(bridge.line);
    const length = lineLength(line);
    const [a, b] = [line[0], line[line.length - 1]];
    const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const back = Math.max(60, length * 0.6);
    sites.push({
      id: "hatirjheel-" + bridge.id,
      name: bridge.name,
      group: "Hatirjheel bridges",
      kind: bridge.kind,
      arches: bridge.arches,
      oneway: !!bridge.oneway,
      osm: bridge.osm,
      x,
      z,
      width: bridge.width,
      length,
      line,
      height: bridge.kind === "foot" ? 6.5 + Math.min(6, 1.5 + length * 0.035) : 1.5 + Math.min(22, Math.min(length * 0.72, 140) * 0.24),
      footprint: corridor(line, bridge.width / 2 + 2),
      view: { from: [x + nx * back, 16, z + nz * back], at: [x, 5, z] },
    });
  }
  for (const [name, module] of Object.entries(MODULES))
    for (const site of module.describe(helpers)) sites.push({ ...site, city: true, module: name });
  for (const site of sites) {
    site.radius = Math.max(...site.footprint.map(([u, v]) => Math.hypot(u - site.x, v - site.z)));
  }
  return sites;
}

// the kit landmarks-city.js builds with. functions are hoisted, so it is
// complete before describe() runs.
const helpers = {
  T,
  tone,
  project,
  ring,
  at,
  nest,
  tri,
  quad,
  mesh,
  prism,
  perforated,
  aperture,
  signedArea,
  centroid,
  axis,
  inside,
  placed,
  box,
  hull,
  corridor,
  lineLength,
};

export const sites = describe();

// the landmark whose footprint (grown by margin metres) holds a world point.
export function landmarkAt(x, z, margin = 0) {
  for (const site of sites) {
    if (Math.hypot(x - site.x, z - site.z) > site.radius + margin) continue;
    if (inside(site.footprint, x, z) || (margin > 0 && edgeDistance(site.footprint, x, z) <= margin)) return site;
  }
  return null;
}

// the road bridges the water taxi passes under hump to this crest. rust drives
// the same profile (scene/dhaka/gardiner.rs, from transit/collect.py), the
// district bake leaves their street out (scene/editions/stage.mjs) and street
// traffic rides them (roadDeckAt).
export const RAISED_ROADS = {
  "hatirjheel-modhubag": 4.6,
  "hatirjheel-gulshan-link": 4.6,
  "hatirjheel-link-road": 4.6,
  "hatirjheel-plaza-road": 4.6,
};

// a bridge deck's height above grade, d metres along its mapped line:
// footbridges arch over the boats, and so do the raised road decks. the other
// road decks stay at grade for traffic.
export function deckRise(site, d) {
  const crest = site.kind === "foot" ? Math.min(6, 1.5 + site.length * 0.035) : RAISED_ROADS[site.id] ?? 0;
  if (!crest) return 0;
  return crest * Math.sin((Math.PI * Math.max(0, Math.min(site.length, d))) / site.length);
}

// the underside of a hatirjheel bridge over a world point, in metres above
// grade, or null when the point is clear of the deck. footbridge decks are
// 0.5 m deep; a road deck's fascia hangs to 0.7 m below grade.
export function bridgeSoffit(site, x, z, margin = 0) {
  if (site.group !== "Hatirjheel bridges") return null;
  let walked = 0,
    best = null;
  for (let i = 0; i + 1 < site.line.length; i++) {
    const [ax, az] = site.line[i],
      [bx, bz] = site.line[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.05) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l)));
    const off = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    if (!best || off < best.off) best = { off, d: walked + l * t };
    walked += l;
  }
  if (!best || best.off > site.width / 2 + 0.8 + margin) return null;
  return site.kind === "foot" ? deckRise(site, best.d) - 0.5 : RAISED_ROADS[site.id] ? deckRise(site, best.d) - 0.9 : -0.7;
}

// the top of a raised road deck under a world point: its height above grade,
// its rise per metre along the mapped line and that line's direction, or null
// off every raised deck. street traffic drives over the hump with this.
export function roadDeckAt(x, z) {
  for (const site of raisedRoads) {
    if (Math.abs(x - site.x) > site.radius || Math.abs(z - site.z) > site.radius) continue;
    let walked = 0,
      best = null;
    for (let i = 0; i + 1 < site.line.length; i++) {
      const [ax, az] = site.line[i],
        [bx, bz] = site.line[i + 1];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const raw = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (l * l);
      const t = Math.max(0, Math.min(1, raw));
      const off = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
      if (!best || off < best.off) best = { off, d: walked + l * raw, tx: (bx - ax) / l, tz: (bz - az) / l };
      walked += l;
    }
    if (!best || best.off > site.width / 2 || best.d < 0 || best.d > site.length) continue;
    const crest = RAISED_ROADS[site.id];
    return {
      y: deckRise(site, best.d),
      grade: ((crest * Math.PI) / site.length) * Math.cos((Math.PI * best.d) / site.length),
      tx: best.tx,
      tz: best.tz,
    };
  }
  return null;
}
const raisedRoads = sites.filter((site) => site.group === "Hatirjheel bridges" && RAISED_ROADS[site.id]);

// ------------------------------------------------- national parliament house

// louis kahn's assembly as an abstraction: an octagonal hall ringed by eight
// blocks whose outer shells are cut with great circles, triangles and arches.
function parliament(kit, site, { skyline = false } = {}) {
  // the lakes go down first; the plinth and plazas stand in them. the far
  // skyline copy keeps only the building, which is what reads at a distance.
  kit.world();
  if (!skyline) for (const lake of site.water) kit.add("water", mesh(prism(lake, 0, 0.06, { walls: false })), tone.water);

  // plans are drawn at about 1:1.2 and spread to the mapped outline; heights
  // are real: 110 ft peripheral blocks and a 155 ft central hall.
  kit.site(site.x, site.z, site.heading, site.spread);
  const r = assembly.plinth;
  kit.cylinder(tone.paving, r, 1.1, 8, at(0, 0, 0, Math.PI / 8));
  kit.cylinder(tone.marble, r - 4, 0.25, 8, at(0, 1.1, 0, Math.PI / 8));
  const floor = 1.2;

  // the hall: an octagon with inlaid marble bands under a shallow lantern.
  kit.cylinder(tone.concrete, 23, 47.2 - floor, 8, at(0, floor, 0, Math.PI / 8));
  for (let y = 5.6; y < 46; y += 4.6) kit.cylinder(tone.marble, 23.22, 0.32, 8, at(0, y, 0, Math.PI / 8), { open: true });
  kit.cylinder(tone.core, 16, 2.4, 8, at(0, 47.2, 0, Math.PI / 8));
  kit.cylinder(tone.concrete, 15.5, 2.4, 8, at(0, 49.6, 0, Math.PI / 8), { top: 6 });

  const { circle, rect, triangle, arch } = aperture;
  const t = 1.4;
  // a warm panel stands behind each pierced shell, inside the light court, so
  // the circles and arches glow at night and read as shadowed rooms by day.
  // inward is the side of the wall's local z that faces the inner building.
  const wall = (w, h, holes, m, inward = -1) => {
    kit.add("solid", perforated(w, h, t, holes), tone.concrete, m);
    kit.box(tone.marble, w + 0.3, 0.45, t + 0.3, nest(m, at(0, h, 0)));
    kit.box(tone.lamp, w - 2.4, h - 2.5, 0.12, nest(m, at(0, 1, inward * 1.55)), "glow");
  };
  const h = 33.5 - floor;
  const kinds = {
    // north, to the presidential plaza: a great round-headed porch.
    entrance: { dist: 60, w: 32, d: 22 },
    // south, over the causeway: the prayer hall with four round corner towers.
    prayer: { dist: 54, w: 30, d: 30 },
    // east and west: drums behind screens.
    drum: { dist: 50, w: 28, d: 24 },
    // the four diagonal office blocks.
    office: { dist: 44, w: 30, d: 26 },
  };

  for (let k = 0; k < 8; k++) {
    const theta = (k * Math.PI) / 4;
    const kind = k === 0 ? "entrance" : k === 4 ? "prayer" : k % 4 === 2 ? "drum" : "office";
    const { dist, w, d } = kinds[kind];
    const frame = at(Math.sin(theta) * dist, floor, -Math.cos(theta) * dist, Math.PI - theta);
    // the inner building, set back behind its pierced shell.
    if (kind === "drum") kit.cylinder(tone.core, w / 2 - 3, h - 2, 16, frame);
    else kit.box(tone.core, w - 6, h - 2, d - 6, frame);
    for (let y = 4.6; y < h - 3; y += 4.6) {
      if (kind === "drum") kit.cylinder(tone.marble, w / 2 - 2.85, 0.3, 16, nest(frame, at(0, y, 0)), { open: true });
      else kit.box(tone.marble, w - 5.8, 0.3, d - 5.8, nest(frame, at(0, y, 0)));
    }

    const front = nest(frame, at(0, 0, d / 2 - t / 2));
    // a side wall's local z turns to +x, so the left wall's inside is +z.
    const sides = [-1, 1].map((side) => [nest(frame, at((side * (w - t)) / 2, 0, 0, Math.PI / 2)), -side]);
    if (kind === "office") {
      wall(w, h, [circle(0, h - 12, 8.5, 24), rect(0, 3, 12, 8)], front);
      for (const [m, i] of sides) wall(d, h, [rect(-5, 4, 4, 17), rect(5, 4, 4, 17), triangle(0, 23.5, 10, 6)], m, i);
    } else if (kind === "drum") {
      wall(w, h, [circle(0, h - 12, 8.5, 24), arch(0, 3, 10, 12)], front);
      for (const [m, i] of sides) wall(d, h, [circle(0, h - 9, 5, 16), rect(0, 3, 5, 13)], m, i);
    } else if (kind === "prayer") {
      wall(w, h, [triangle(-7, 13, 10, 13), triangle(7, 13, 10, 13), rect(0, 3, 6, 8)], front);
      for (const [m, i] of sides) wall(d, h, [triangle(0, 13, 12, 12), rect(0, 3, 6, 8)], m, i);
      for (const u of [-1, 1])
        for (const v of [-1, 1]) kit.cylinder(tone.concrete, 4.4, h + 3, 14, nest(frame, at((u * w) / 2, 0, (v * d) / 2)));
    } else {
      wall(w, h, [arch(0, 3, 18, 20), circle(-11, h - 6, 2.6, 14), circle(11, h - 6, 2.6, 14)], front);
      for (const [m, i] of sides) wall(d, h, [rect(0, 3, 6, 15), circle(0, h - 7, 3.5, 14)], m, i);
    }
  }

  // the lantern over the hall glows through its clerestory at night.
  kit.cylinder(tone.lamp, 15.6, 1.2, 8, at(0, 48.2, 0, Math.PI / 8), { bucket: "glow", open: true });
  if (skyline) return;

  // the plazas keep their own metric frame.
  kit.site(site.x, site.z, site.heading);
  const span = ([[w, n], [e, , ], [, s]]) => ({ w: e - w, d: s - n, x: (w + e) / 2, z: (n + s) / 2, n, s });

  // presidential plaza to the north, towards lake road: brick and marble steps.
  const p = span(assembly.presidential);
  kit.box(tone.brick, p.w, 1.8, p.d - 8, at(p.x, 0, p.z - 4));
  for (let i = 0; i < 5; i++) kit.box(tone.marble, 36, 1.8 - i * 0.36, 1.6, at(0, 0, p.s - 8 + i * 1.6));

  // the causeway carries the prayer hall's axis over the lake to the south plaza.
  const c = span(assembly.causeway);
  kit.box(tone.paving, c.w, 1.2, c.d, at(0, 4.8, c.z));
  for (const z of [c.n + 8, c.z + 6]) kit.box(tone.concrete, c.w - 4, 4.8, 3, at(0, 0, z));
  for (const side of [-1, 1]) kit.box(tone.marble, 0.5, 1.1, c.d, at(side * (c.w / 2 - 0.25), 6, c.z));
  // low bollard lamps along the causeway and up the presidential steps.
  for (const side of [-1, 1]) {
    for (let z = c.n + 3; z < c.s; z += 6) kit.box(tone.lamp, 0.35, 0.9, 0.35, at(side * (c.w / 2 - 0.9), 6, z), "glow");
    for (let x = -16; x <= 16; x += 8) kit.box(tone.lamp, 0.4, 1, 0.4, at(x, 1.8, p.s - 9.5), "glow");
  }

  // the south plaza rises gently towards the building to 20 ft (6 m).
  const q = span(assembly.south);
  const slope = [];
  const top = (zz) => 0.5 + (5.5 * (q.s - zz)) / q.d;
  const corners = [
    [q.x - q.w / 2, q.n],
    [q.x + q.w / 2, q.n],
    [q.x + q.w / 2, q.s],
    [q.x - q.w / 2, q.s],
  ];
  const P = ([x, zz], y) => [x, y, zz];
  quad(slope, P(corners[0], top(q.n)), P(corners[1], top(q.n)), P(corners[2], top(q.s)), P(corners[3], top(q.s)), [0, 1, 0]);
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4];
    const out = [(a[1] === b[1] ? 0 : Math.sign(a[0])), 0, a[1] === b[1] ? (a[1] === q.n ? -1 : 1) : 0];
    quad(slope, P(a, 0), P(b, 0), P(b, top(b[1])), P(a, top(a[1])), out);
  }
  kit.add("solid", mesh(slope), tone.brick);
  // a marble face to the lake along its high edge.
  kit.box(tone.marble, q.w, 6.3, 1.2, at(0, 0, q.n + 0.6));
}

// ------------------------------------------------------ central shaheed minar

// five white frames on a stepped platform: a tall centre frame stooping
// forward over a red sun, two shorter pairs turned towards it, iron grilles.
function minar(kit, site) {
  kit.site(site.x, site.z, site.heading);
  kit.box(tone.granite, 72, 0.12, 60, at(0, 0, 8));
  [
    [56, 34],
    [50, 28],
    [44, 22],
  ].forEach(([w, d], i) => kit.box(tone.marble, w, 0.5, d, at(0, 0.12 + i * 0.5, -1)));
  const base = 1.62;
  // the sun disc stands behind the centre frame.
  kit.cylinder(tone.sun, 3.4, 0.3, 36, at(0, base + 6.6, -4.2, 0, Math.PI / 2));

  const frame = (m, columns, height, bend, tilt) => {
    const span = columns[columns.length - 1] - columns[0] + 0.6;
    const mid = (columns[0] + columns[columns.length - 1]) / 2;
    const top = nest(m, at(0, height, 0, 0, tilt));
    for (const x of columns) {
      kit.box(tone.white, 0.6, height, 0.6, nest(m, at(x, 0, 0)));
      kit.box(tone.white, 0.6, bend, 0.6, nest(top, at(x, 0, 0)));
    }
    kit.box(tone.white, span, 0.5, 0.62, nest(m, at(mid, height - 0.5, 0)));
    kit.box(tone.white, span, 0.45, 0.62, nest(top, at(mid, bend - 0.45, 0)));
    kit.box(tone.white, span, 0.4, 0.62, nest(m, at(mid, 0, 0)));
    for (let i = 0; i < columns.length - 1; i++) {
      const gap = columns[i + 1] - columns[i];
      for (let j = 1; j < 5; j++) {
        const x = columns[i] + (gap * j) / 5;
        kit.box(tone.steel, 0.07, height - 1.4, 0.07, nest(m, at(x, 0.4, 0)));
        kit.box(tone.steel, 0.07, bend - 0.6, 0.07, nest(top, at(x, 0.1, 0)));
      }
    }
    for (const y of [height * 0.35, height * 0.7])
      kit.box(tone.steel, span - 0.4, 0.07, 0.07, nest(m, at(mid, y, 0)));
  };

  // 14 m to the stooping head of the centre frame.
  frame(at(0, base, -2.2), [-3.3, -1.1, 1.1, 3.3], 9.4, 3.8, 0.62);
  for (const side of [-1, 1]) {
    [
      [6.6, 0.9, 7.6, 2.4, 0.22],
      [11.2, 2.4, 6, 2, 0.42],
    ].forEach(([x, z, h, bend, turn]) => {
      frame(at(side * x, base, -2.2 + z, -side * turn), [-1.7, 1.7], h, bend, 0.5);
    });
  }
}

// ----------------------------------------------------------- bashundhara city

// a tall retail podium with glazed bands and a skylit roof, and an office
// slab rising from it. dimensions follow the mapped footprint.
function bashundhara(kit, site) {
  kit.world();
  const outline = site.footprint;
  const podium = site.podium;
  kit.add("solid", mesh(prism(outline, 0, podium)), tone.cream);
  const grown = outline.map(([x, z]) => {
    const [cx, cz] = [site.x, site.z];
    const d = Math.hypot(x - cx, z - cz) || 1;
    return [x + ((x - cx) / d) * 0.25, z + ((z - cz) / d) * 0.25];
  });
  for (let y = 6; y < podium - 3; y += 6)
    kit.add("glass", mesh(prism(grown, y, y + 2.6, { top: false })), tone.glass);
  kit.add("solid", mesh(prism(grown, podium - 0.2, podium + 1.4, { top: false })), tone.white);

  // the office slab, oriented on the footprint's long side.
  let along = 0,
    across = 0;
  const c = Math.cos(site.heading),
    s = Math.sin(site.heading);
  for (const [x, z] of outline) {
    const east = -(z - site.z),
      south = x - site.x;
    along = Math.max(along, Math.abs(east * c - south * s));
    across = Math.max(across, Math.abs(east * s + south * c));
  }
  const w = Math.min(54, along * 0.62),
    d = Math.min(30, across * 0.55);
  kit.site(site.x, site.z, site.heading);
  const rise = site.height - podium;
  kit.box(tone.mirror, w, rise, d, at(0, podium, 0), "glass");
  for (const u of [-1, 1]) for (const v of [-1, 1]) kit.box(tone.cream, 2.2, rise + 1, 2.2, at((u * w) / 2, podium, (v * d) / 2));
  for (let y = podium + 4; y < site.height; y += 4)
    kit.box(tone.cream, w + 0.6, 0.5, d + 0.6, at(0, y, 0));
  kit.box(tone.cream, w + 1, 3, d + 1, at(0, site.height, 0));
  kit.box(tone.steel, w * 0.4, 5, d * 0.4, at(0, site.height + 3, 0));
  // the atrium skylight, a glazed pyramid away from the slab.
  kit.cylinder(tone.glass, Math.min(16, along * 0.25), 7, 4, at(-w * 0.75, podium, 0, Math.PI / 4), { bucket: "glass", top: 0.5 });
}

// ---------------------------------------------------------- police plaza concord


// keep the part of a polygon on the side of a line where f(p) >= 0, for a
// linear f. sutherland-hodgman against one half-plane.
export function clip(points, f) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      q = points[(i + 1) % points.length];
    const fp = f(p),
      fq = f(q);
    if (fp >= 0) out.push(p);
    if (fp >= 0 !== fq >= 0) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

function plazaFrame(outline) {
  const [ox, oz] = centroid(outline);
  let best = 0,
    A = [1, 0];
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i],
      [x1, z1] = outline[(i + 1) % outline.length];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l > best) [best, A] = [l, [(x1 - x0) / l, (z1 - z0) / l]];
  }
  let B = [-A[1], A[0]];
  // the curved front has many short edges, so b points to the side with more vertices.
  const span = outline.map(([x, z]) => (x - ox) * B[0] + (z - oz) * B[1]);
  if (span.filter((v) => v > 0).length < span.filter((v) => v < 0).length) B = [-B[0], -B[1]];
  const world = (a, b) => [ox + a * A[0] + b * B[0], oz + a * A[1] + b * B[1]];
  const plan = ([x, z]) => [(x - ox) * A[0] + (z - oz) * A[1], (x - ox) * B[0] + (z - oz) * B[1]];
  return { origin: [ox, oz], A, B, world, plan };
}

// the front's b at a given a, from the plan outline.
function frontAt(plan, a) {
  let best = -Infinity;
  for (let i = 0; i < plan.length; i++) {
    const [a0, b0] = plan[i],
      [a1, b1] = plan[(i + 1) % plan.length];
    if ((a0 - a) * (a1 - a) > 0 || a0 === a1) continue;
    best = Math.max(best, b0 + ((b1 - b0) * (a - a0)) / (a1 - a0));
  }
  return best;
}

function describePlaza(p) {
  const outline = ring(p.outline);
  const frame = plazaFrame(outline);
  const plan = outline.map(frame.plan);
  const { corridor: c, atrium: r, fountain } = mall;
  // collision: the podium less the corridor and the atrium, as convex pieces.
  const pieces = [
    clip(plan, ([, b]) => r.b0 - b),
    clip(clip(plan, ([, b]) => b - r.b0), ([a]) => a - r.a1),
    clip(clip(plan, ([, b]) => b - r.b0), ([a]) => r.a0 - a),
    clip(clip(clip(plan, ([, b]) => b - r.b1), ([a]) => a - c.a1), ([a]) => r.a1 - a),
    clip(clip(clip(plan, ([, b]) => b - r.b1), ([a]) => c.a0 - a), ([a]) => a - r.a0),
  ].filter((piece) => piece.length >= 3);
  // bollards across the doors: walkers (0.35 m) pass, cars (0.98 m) do not.
  const doorLine = Math.max(frontAt(plan, c.a0), frontAt(plan, c.a1)) + 1.1;
  const bollards = [];
  for (let a = c.a0 + 0.6; a <= c.a1 - 0.5; a += 1.4) bollards.push([...frame.world(a, doorLine), 0.15]);
  // the forecourt: the curved front pushed out by the plaza depth.
  const front = plan.filter(([, b]) => b > 6);
  const centre = [(c.a0 + c.a1) / 2, -30];
  const pushed = front.map(([a, b]) => {
    const d = Math.hypot(a - centre[0], b - centre[1]);
    return [a + ((a - centre[0]) / d) * mall.plazaDepth, b + ((b - centre[1]) / d) * mall.plazaDepth];
  });
  const toWorld = ([a, b]) => frame.world(a, b);
  const plaza = hull([...front, ...pushed]).map(toWorld);
  const footprint = hull([...outline, ...plaza]);
  const [x, z] = frame.origin;
  const door = frame.world((c.a0 + c.a1) / 2, doorLine + 2.5);
  const [vx, vz] = frame.world(30, 75);
  return {
    id: "police-plaza",
    name: "Police Plaza Concord",
    hero: true,
    latitude: p.outline.reduce((t, q) => t + q[0] / p.outline.length, 0),
    longitude: p.outline.reduce((t, q) => t + q[1] / p.outline.length, 0),
    osm: p.osm,
    x,
    z,
    heading: Math.atan2(-frame.A[1], frame.A[0]),
    height: Math.max(...mall.towers.map((t) => t[4])) + 9,
    podium: mall.podium,
    building: outline,
    plaza,
    frame,
    door,
    kerb: project(...p.kerb),
    interior: frame.world(fountain.a, fountain.b + 5),
    footprint,
    collision: {
      solids: pieces.map((piece) => piece.map(toWorld)),
      bollards: [...bollards, [...frame.world(fountain.a, fountain.b), fountain.r]],
      plot: footprint,
    },
    view: { from: [vx, 22, vz], at: [x, 26, z] },
  };
}

// a curved cream podium banded in brown with glass bays, two towers over it
// (one glazed between brown piers, one a brown and cream grid), a paved
// forecourt, and a walk-in corridor to a four-storey atrium under a skylight.
// the collision plan in describePlaza() leaves exactly that space open.
function policePlaza(kit, site) {
  const { frame, building: outline } = site;
  const { A, B, origin } = frame;
  const { podium, levels, corridor: c, atrium: r, fountain } = mall;
  const plan = outline.map(frame.plan);
  const front = (a) => frontAt(plan, a);
  const brown = "#7a4e33",
    cream = "#e6dcc6",
    roof = "#a8a296",
    shop = "#fff1d6";

  // world-space sheets, gathered per bucket and colour.
  const sheets = new Map();
  const sheet = (bucket, colour) => {
    const key = bucket + colour;
    if (!sheets.has(key)) sheets.set(key, { bucket, colour, out: [] });
    return sheets.get(key).out;
  };
  const [cx, cz] = origin;
  const side = (p, q, y0, y1, off, bucket, colour) => {
    const [mx, mz] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    if (nx * (mx - cx) + nz * (mz - cz) < 0) [nx, nz] = [-nx, -nz];
    const P = ([x, z], y) => [x + nx * off, y, z + nz * off];
    quad(sheet(bucket, colour), P(p, y0), P(q, y0), P(q, y1), P(p, y1), [nx, 0, nz]);
    return [nx, nz];
  };

  // the podium's walls, cut open below the first floor across the doors.
  kit.world();
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i],
      q = plan[(i + 1) % plan.length];
    const cuts = [0, 1];
    for (const a of [c.a0, c.a1]) {
      const t = (a - p[0]) / (q[0] - p[0]);
      if (t > 0 && t < 1) cuts.push(t);
    }
    cuts.sort((u, v) => u - v);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const u = plan[i].map((v, j) => v + (q[j] - v) * cuts[k]);
      const w = plan[i].map((v, j) => v + (q[j] - v) * cuts[k + 1]);
      const mid = [(u[0] + w[0]) / 2, (u[1] + w[1]) / 2];
      const facing = mid[1] > 6;
      const door = facing && mid[0] > c.a0 && mid[0] < c.a1;
      const [a, b] = [frame.world(...u), frame.world(...w)];
      side(a, b, door ? 6 : 0, podium, 0, "solid", cream);
      if (!door) side(a, b, 0.4, 5.4, 0.12, "glass", tone.glass);
      for (const y of levels) side(a, b, y - 0.35, y + 0.35, 0.22, "solid", brown);
      side(a, b, podium - 0.7, podium + 0.6, 0.22, "solid", brown);
      if (facing) {
        // one glazed bay per facet, framed by cream piers, and a louvred band.
        const inset = (f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        const [p0, p1] = [inset(0.14), inset(0.86)];
        side(p0, p1, 6.9, 14.3, 0.16, "glass", tone.glass);
        side(p0, p1, 16.2, 18.6, 0.16, "solid", "#5d5a55");
        // the canopy over the shopfronts, 2.4 m deep.
        const [nx, nz] = side(a, b, 5.6, 6, 2.4, "solid", brown);
        const lip = (pt, y, o) => [pt[0] + nx * o, y, pt[1] + nz * o];
        quad(sheet("solid", brown), lip(a, 6, 0), lip(b, 6, 0), lip(b, 6, 2.4), lip(a, 6, 2.4), [0, 1, 0]);
        quad(sheet("solid", brown), lip(a, 5.6, 0), lip(b, 5.6, 0), lip(b, 5.6, 2.4), lip(a, 5.6, 2.4), [0, -1, 0]);
      }
    }
  }
  // the roof, open over the atrium for its skylight.
  const hole = [
    [r.a0, r.b0],
    [r.a1, r.b0],
    [r.a1, r.b1],
    [r.a0, r.b1],
  ].map(([a, b]) => frame.world(a, b));
  const top = outline.concat(hole);
  for (const [a, b, d] of T.ShapeUtils.triangulateShape(
    outline.map(([x, z]) => new T.Vector2(x, z)),
    [hole.map(([x, z]) => new T.Vector2(x, z))],
  )) {
    const P = (i) => [top[i][0], podium + 0.6, top[i][1]];
    tri(sheet("solid", roof), P(a), P(b), P(d), [0, 1, 0]);
  }
  // the forecourt, a step up from the pavement.
  kit.add("solid", mesh(prism(site.plaza, 0, 0.16)), tone.paving);

  // the rest is drawn in the plan frame: local x is a, local z is +-b, so that
  // the frame keeps its handedness.
  const s = Math.sign(A[0] * B[1] - A[1] * B[0]) || 1;
  kit.frame = new T.Matrix4()
    .makeBasis(new T.Vector3(A[0], 0, A[1]), new T.Vector3(0, 1, 0), new T.Vector3(s * B[0], 0, s * B[1]))
    .setPosition(origin[0], 0, origin[1]);
  const L = (a, y, b) => at(a, y, s * b);
  const slab = (colour, a0, a1, b0, b1, y, h, bucket = "solid") =>
    kit.box(colour, Math.abs(a1 - a0), h, Math.abs(b1 - b0), L((a0 + a1) / 2, y, (b0 + b1) / 2), bucket);

  // the door portal and its piers.
  const doorB = Math.max(front(c.a0), front(c.a1));
  for (const a of [c.a0, c.a1]) slab(brown, a - 0.5, a + 0.5, front(a) - 1.2, front(a) + 0.6, 0, 6.6);
  slab(brown, c.a0 - 0.5, c.a1 + 0.5, doorB - 1.2, doorB + 0.6, 6, 1.2);

  // the corridor: floor, ceiling and lit shop windows down both sides.
  slab(tone.marble, c.a0, c.a1, c.b0, doorB + 0.4, 0, 0.16);
  slab(cream, c.a0, c.a1, c.b0, doorB - 0.6, 6, 0.4);
  for (const a of [c.a0, c.a1]) {
    slab(cream, a - 0.15, a + 0.15, c.b0, front(a), 0, 6);
    const inward = a === c.a0 ? 1 : -1;
    for (let b = c.b0 + 0.6; b + 2 < front(a) - 0.4; b += 3.4) slab(shop, a + inward * 0.2 - 0.03, a + inward * 0.2 + 0.03, b, b + 2.8, 0.5, 3.4, "glow");
  }

  // the atrium: floor, walls with a shopfront on every level, galleries and
  // glass balustrades, a pair of escalators and a fountain under a skylight.
  slab(tone.marble, r.a0, r.a1, r.b0, r.b1, 0, 0.16);
  const walls = [
    [r.a0, r.a1, r.b0, r.b0],
    [r.a1, r.a1, r.b0, r.b1],
    [r.a0, r.a0, r.b0, r.b1],
    [r.a0, c.a0, r.b1, r.b1],
    [c.a1, r.a1, r.b1, r.b1],
  ];
  for (const [a0, a1, b0, b1] of walls) slab(cream, a0 - 0.15, a1 + 0.15, b0 - 0.15, b1 + 0.15, 0, podium);
  slab(cream, c.a0, c.a1, r.b1 - 0.15, r.b1 + 0.15, 6, podium - 6);
  const centre = [(r.a0 + r.a1) / 2, (r.b0 + r.b1) / 2];
  const deep = 3;
  for (const [i, y] of [0, ...levels].entries()) {
    // shop windows, set 0.2 m off each wall, in 5 m bays.
    for (const [a0, a1, b0, b1] of walls) {
      const along = a0 === a1 ? [b0, b1] : [a0, a1];
      for (let u = along[0] + 0.5; u + 1.5 < along[1]; u += 5) {
        const v = Math.min(u + 4.2, along[1] - 0.4);
        if (a0 === a1) {
          const a = a0 + (a0 < centre[0] ? 0.2 : -0.2);
          slab(shop, a - 0.03, a + 0.03, u, v, y + 0.5, 3.2, "glow");
        } else {
          const b = b0 + (b0 < centre[1] ? 0.2 : -0.2);
          slab(shop, u, v, b - 0.03, b + 0.03, y + 0.5, 3.2, "glow");
        }
      }
    }
    if (!i) continue;
    // a gallery ring 3 m deep and its glass rail.
    slab(cream, r.a0, r.a1, r.b0, r.b0 + deep, y - 0.4, 0.4);
    slab(cream, r.a0, r.a1, r.b1 - deep, r.b1, y - 0.4, 0.4);
    slab(cream, r.a0, r.a0 + deep, r.b0 + deep, r.b1 - deep, y - 0.4, 0.4);
    slab(cream, r.a1 - deep, r.a1, r.b0 + deep, r.b1 - deep, y - 0.4, 0.4);
    slab(tone.glass, r.a0 + deep, r.a1 - deep, r.b0 + deep - 0.03, r.b0 + deep + 0.03, y, 1.1, "glass");
    slab(tone.glass, r.a0 + deep, r.a1 - deep, r.b1 - deep - 0.03, r.b1 - deep + 0.03, y, 1.1, "glass");
    for (const a of [r.a0 + deep, r.a1 - deep]) slab(tone.glass, a - 0.03, a + 0.03, r.b0 + deep, r.b1 - deep, y, 1.1, "glass");
  }
  // a pair of escalators climbs to the first gallery beside the back wall.
  const run = 10.4,
    pitch = Math.atan2(levels[0], run),
    length = Math.hypot(levels[0], run);
  for (const b of [r.b0 + deep + 0.9, r.b0 + deep + 2.3]) {
    const m = L(r.a0 + deep + 1 + run / 2, levels[0] / 2 - 0.5, b);
    kit.box("#b9bec2", length, 0.9, 1.1, nest(m, at(0, 0, 0, 0, 0, pitch)));
    kit.box(tone.glass, length, 1, 0.05, nest(m, at(0, 0.9, 0.5, 0, 0, pitch)), "glass");
  }
  kit.cylinder(tone.marble, fountain.r, 0.6, 24, L(fountain.a, 0, fountain.b));
  kit.cylinder(tone.water, fountain.r - 0.3, 0.05, 24, L(fountain.a, 0.6, fountain.b), { bucket: "water" });
  kit.cylinder(tone.lamp, 0.25, 2.4, 10, L(fountain.a, 0.6, fountain.b), { bucket: "glow", top: 0.05 });
  // the skylight: a glazed pyramid with steel hips.
  const apex = [centre[0], podium + 5.5, s * centre[1]];
  const rim = [
    [r.a0, r.b0],
    [r.a1, r.b0],
    [r.a1, r.b1],
    [r.a0, r.b1],
  ].map(([a, b]) => [a, podium + 0.6, s * b]);
  const glazing = [];
  for (let i = 0; i < 4; i++) {
    const p = rim[i],
      q = rim[(i + 1) % 4];
    const out = [(p[0] + q[0]) / 2 - apex[0], 0.6, (p[2] + q[2]) / 2 - apex[2]];
    tri(glazing, p, q, apex, out);
    tri(glazing, p, apex, q, out.map((v) => -v));
    kit.strut(tone.steel, p, apex, 0.25);
  }
  kit.add("glass", mesh(glazing), tone.glass);

  // the towers: glazing behind brown piers and cream floor bands.
  for (const [a0, a1, b0, b1, height, kind] of mall.towers) {
    const w = a1 - a0,
      d = b1 - b0,
      am = (a0 + a1) / 2,
      bm = (b0 + b1) / 2;
    const rise = height - 3 - podium;
    kit.box(kind === "glass" ? tone.mirror : "#3c4a52", w, rise, d, L(am, podium, bm), "glass");
    for (let y = podium + 3.6; y < height - 3; y += 3.6) kit.box(cream, w + 0.4, kind === "glass" ? 0.6 : 1.1, d + 0.4, L(am, y, bm));
    const step = kind === "glass" ? 3.75 : 2.5;
    for (let a = a0; a <= a1 + 0.01; a += w / Math.round(w / step))
      for (const b of [b0, b1]) kit.box(brown, 0.8, rise, 0.5, L(a, podium, b));
    for (let b = b0 + d / Math.round(d / step); b < b1 - 0.01; b += d / Math.round(d / step))
      for (const a of [a0, a1]) kit.box(brown, 0.5, rise, 0.8, L(a, podium, b));
    kit.box(cream, w + 0.6, 3, d + 0.6, L(am, height - 3, bm));
    kit.box(roof, w * 0.5, 2.5, d * 0.45, L(am, height, bm - d * 0.15));
    if (kind === "glass") {
      // the rooftop sign frame faces the avenue, left blank.
      const [y0, y1] = [height, height + 6.5];
      const ends = [a0 + 4, a1 - 4].map((a) => [a, s * (b1 - 1.5)]);
      for (const [a, b] of ends) kit.strut(tone.steel, [a, y0, b], [a, y1, b], 0.3);
      for (const y of [y0 + 0.5, y1, (y0 + y1) / 2]) kit.strut(tone.steel, [ends[0][0], y, ends[0][1]], [ends[1][0], y, ends[1][1]], 0.25);
      kit.box(tone.lamp, a1 - a0 - 8, 0.2, 0.3, L(am, y1 - 0.4, b1 - 1.5), "glow");
    }
  }

  // lamps on the forecourt.
  for (const a of [c.a0 - 9, c.a1 + 9]) {
    const b = front(a) + mall.plazaDepth - 2;
    kit.strut(tone.steel, [a, 0.16, s * b], [a, 6.5, s * b], 0.18);
    kit.box(tone.lamp, 0.6, 0.3, 0.6, L(a, 6.4, b), "glow");
  }
  for (const { bucket, colour, out } of sheets.values()) {
    kit.world();
    kit.add(bucket, mesh(out), colour);
  }
}

// ------------------------------------------------------------ hatirjheel bridges

// a polyline with extra points so no piece is longer than step metres.
function densify(line, step) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1],
      [bx, bz] = line[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

// the lake's crossings: white fascias and rails along the mapped deck, lamp
// posts, a leaning parabolic arch over the long road spans, and humped decks
// for the footbridges and the raised road decks. other road decks stay at grade.
function bridge(kit, site) {
  kit.world();
  const half = site.width / 2;
  const foot = site.kind === "foot";
  // a humped deck is drawn in pieces of about 4 m, so a bridge mapped as one
  // straight segment still rises over the water instead of lying at grade.
  const line = foot || RAISED_ROADS[site.id] ? densify(site.line, 4) : site.line;
  const length = site.length;
  let run = 0;
  const hump = (d) => deckRise(site, d);
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i],
      [bx, bz] = line[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.05) continue;
    const nx = -(bz - az) / l,
      nz = (bx - ax) / l;
    const ya = hump(run),
      yb = hump(run + l);
    const raised = !foot && RAISED_ROADS[site.id];
    if (foot || raised) {
      const deck = [];
      const p = (x, y, z) => [x, y, z];
      const corners = [
        p(ax + nx * half, ya, az + nz * half),
        p(bx + nx * half, yb, bz + nz * half),
        p(bx - nx * half, yb, bz - nz * half),
        p(ax - nx * half, ya, az - nz * half),
      ];
      if (raised) {
        const road = [];
        quad(road, ...corners, [0, 1, 0]);
        kit.add("solid", mesh(road), tone.asphalt);
      } else quad(deck, ...corners, [0, 1, 0]);
      const under = corners.map(([x, y, z]) => [x, y - (raised ? 0.9 : 0.5), z]);
      quad(deck, ...under, [0, -1, 0]);
      for (const side of [1, -1]) {
        const k = side > 0 ? [0, 1] : [3, 2];
        quad(deck, corners[k[0]], corners[k[1]], under[k[1]], under[k[0]], [side * nx, 0, side * nz]);
      }
      kit.add("solid", mesh(deck), tone.white);
    }
    for (const side of [1, -1]) {
      const ox = side * nx * (half + 0.3),
        oz = side * nz * (half + 0.3);
      const a = [ax + ox, ya, az + oz],
        b = [bx + ox, yb, bz + oz];
      if (!foot) {
        const fascia = [];
        const lo = raised ? -0.9 : -0.7,
          hi = 0.4;
        quad(fascia, [a[0], ya + lo, a[2]], [b[0], yb + lo, b[2]], [b[0], yb + hi, b[2]], [a[0], ya + hi, a[2]], [side * nx, 0, side * nz]);
        quad(fascia, [a[0], ya + hi, a[2]], [b[0], yb + hi, b[2]], [b[0] - nx * side * 0.5, yb + hi, b[2] - nz * side * 0.5], [a[0] - nx * side * 0.5, ya + hi, a[2] - nz * side * 0.5], [0, 1, 0]);
        kit.add("solid", mesh(fascia), tone.white);
      }
      kit.strut(tone.steel, [a[0], a[1] + 1.05, a[2]], [b[0], b[1] + 1.05, b[2]], 0.1);
      kit.strut(tone.steel, [a[0], a[1] + 0.5, a[2]], [b[0], b[1] + 0.5, b[2]], 0.06);
      for (let d = (3 - (run % 3)) % 3; d < l; d += 3) {
        const f = d / l;
        const y = ya + (yb - ya) * f;
        kit.strut(tone.steel, [a[0] + (b[0] - a[0]) * f, y, a[2] + (b[2] - a[2]) * f], [a[0] + (b[0] - a[0]) * f, y + 1.05, a[2] + (b[2] - a[2]) * f], 0.07);
      }
      // lamp posts on alternating sides every 28 m.
      for (let d = (28 - (run % 28)) % 28; d < l; d += 28) {
        if ((Math.floor((run + d) / 28) % 2 === 0) !== side > 0) continue;
        const f = d / l;
        const x = a[0] + (b[0] - a[0]) * f + side * nx * 0.4,
          z = a[2] + (b[2] - a[2]) * f + side * nz * 0.4,
          y = ya + (yb - ya) * f;
        const pole = foot ? 3.6 : 8.5;
        kit.strut(tone.steel, [x, y, z], [x, y + pole, z], 0.16);
        kit.strut(tone.steel, [x, y + pole, z], [x - side * nx * 1.6, y + pole + 0.3, z - side * nz * 1.6], 0.1);
        kit.box(tone.lamp, 0.7, 0.18, 0.4, at(x - side * nx * 1.6, y + pole, z - side * nz * 1.6), "glow");
      }
    }
    run += l;
  }
  if (foot || !site.arches) return;

  // leaning parabolic arches over the middle of the span, hung from the rails:
  // one from the upstream rail across the deck, or a pair leaning together.
  const points = [];
  let walked = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const l = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
    points.push([walked, line[i], line[i + 1], l]);
    walked += l;
  }
  const sample = (d) => {
    for (const [start, a, b, l] of points)
      if (d <= start + l || start + l >= walked - 1e-6) {
        const f = Math.max(0, Math.min(1, (d - start) / (l || 1)));
        return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, nx: -(b[1] - a[1]) / (l || 1), nz: (b[0] - a[0]) / (l || 1) };
      }
  };
  const span = Math.min(length * 0.72, 140);
  const start = (length - span) / 2;
  const rise = Math.min(22, span * 0.24);
  const steps = 18;
  const sides = site.arches === 2 ? [1, -1] : [1];
  for (const side of sides) {
    // the crown's offset from the centreline: over it for one arch, a few
    // metres apart for a pair. the lean stays outside the lanes until high up.
    const crown = sides.length === 2 ? 2.2 : 0;
    const offset = (y) => {
      const k = (y / (rise + 0.4)) ** 2;
      return (half + 1.2) * (1 - k) + crown * k;
    };
    const curve = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const p = sample(start + span * f);
      const y = 4 * rise * f * (1 - f) + 0.4;
      const lean = side * offset(y);
      curve.push([p.x + p.nx * lean, y, p.z + p.nz * lean, p]);
    }
    for (let i = 0; i < steps; i++) kit.strut(tone.white, curve[i], curve[i + 1], sides.length === 2 ? 0.9 : 1.1);
    for (let i = 2; i < steps - 1; i += 2) {
      const [x, y, z, p] = curve[i];
      for (const rail of sides.length === 2 ? [side] : [1, -1])
        kit.strut(tone.steel, [x, y, z], [p.x + rail * p.nx * (half + 0.3), 1.1, p.z + rail * p.nz * (half + 0.3)], 0.06);
    }
    // a pair is tied across the top by three struts.
    if (side === -1)
      for (const i of [6, 9, 12]) {
        const p = sample(start + (span * i) / steps);
        const y = 4 * rise * (i / steps) * (1 - i / steps) + 0.4;
        const o = offset(y);
        kit.strut(tone.white, [p.x + p.nx * o, y, p.z + p.nz * o], [p.x - p.nx * o, y, p.z - p.nz * o], 0.5);
      }
  }
}

// ------------------------------------------------------------------ install

// the parliament is the city's icon. its draws are separate from the other
// landmarks so they can see through more of the haze, and so a scaled copy can
// stand in on the skyline beyond the street camera's far plane.
export const ICON = "parliament";
// the icon's fog uses this share of the true distance: a 4.4 km view from
// gulshan 1 keeps about a third of its contrast in the street haze.
export const HAZE = 0.22;

export function buildLandmarks() {
  const kit = new Kit();
  const icon = new Kit();
  const skyline = new Kit();
  for (const site of sites) {
    if (site.id === ICON) {
      parliament(icon, site);
      parliament(skyline, site, { skyline: true });
    } else if (site.id === "shaheed-minar") minar(kit, site);
    else if (site.id === "bashundhara-city") bashundhara(kit, site);
    else if (site.id === "police-plaza") policePlaza(kit, site);
    else if (site.group === "Hatirjheel bridges") bridge(kit, site);
    else if (site.module) MODULES[site.module].build(kit, site, helpers);
  }
  return { ...kit.buckets, icon: icon.buckets, skyline: { solid: skyline.buckets.solid, glow: skyline.buckets.glow } };
}

// replace three's fog with one measured from depth * HAZE, or from a fixed
// distance for the skyline copy, whose geometry sits closer than it appears.
function hazy(material, distance) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.iconDepth = distance;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <fog_pars_fragment>", "#include <fog_pars_fragment>\nuniform float iconDepth;")
      .replace(
        "#include <fog_fragment>",
        `#ifdef USE_FOG
          float iconFog = iconDepth > 0.0 ? iconDepth : vFogDepth * ${HAZE.toFixed(3)};
          #ifdef FOG_EXP2
            float fogFactor = 1.0 - exp(-fogDensity * fogDensity * iconFog * iconFog);
          #else
            float fogFactor = smoothstep(fogNear, fogFar, iconFog);
          #endif
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "dhaka-icon-" + (distance.value < 0 ? "near" : "far");
  return material;
}

function palette() {
  return {
    solid: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, flatShading: true }),
    glass: new T.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0.55,
      emissive: new T.Color("#ffcf8a"),
      emissiveIntensity: 0,
    }),
    water: new T.MeshStandardMaterial({
      color: "#2f6170",
      roughness: 0.08,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    glow: new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

function draws(buckets, materials, prefix, group, meshes) {
  for (const [name, parts] of Object.entries(buckets)) {
    if (!parts.length || !materials[name]) continue;
    const geometry = T.mergeGeometries(parts);
    for (const part of parts) part.dispose();
    geometry.computeBoundingSphere();
    const object = new T.Mesh(geometry, materials[name]);
    object.name = prefix + name;
    object.castShadow = name === "solid" || name === "glass";
    object.receiveShadow = name !== "glow" && name !== "led";
    object.matrixAutoUpdate = false;
    group.add(object);
    meshes.push(object);
  }
}

// where the skyline copy stands for a camera at a point: the icon scaled about
// the camera so it covers the same pixels, but inside the far plane. returns
// null when the real model is already within reach.
export function skylinePose(site, eye, far) {
  const dx = site.x - eye.x,
    dy = site.height * 0.5 - eye.y,
    dz = site.z - eye.z;
  const d = Math.hypot(dx, dy, dz);
  if (d + site.radius < far * 0.97) return null;
  const reach = (far * 0.9) / (1 + site.radius / d);
  return { scale: reach / d, distance: d };
}

// facadeMaterial(kind), when given (location.js passes deck/facades.js's), dresses the
// models' glass and dk_office walls in the facade kit's windows, glass and night lights.
export function addLandmarks(scene, { facadeMaterial } = {}) {
  const { icon, skyline, ...buckets } = buildLandmarks();
  const materials = palette();
  if (facadeMaterial) {
    materials.glass = facadeMaterial(FACADES.glass.kind);
    materials.dk_office = facadeMaterial(FACADES.dk_office.kind);
    materials.led = facadeMaterial(LED_SCREENS.kind);
    // the adverts in their own colours: the box colours are only the fallback's.
    materials.led.vertexColors = false;
  } else {
    materials.dk_office = materials.solid;
    for (const part of buckets.led ?? []) part.deleteAttribute("uv");
    buckets.glow.push(...(buckets.led ?? []));
    delete buckets.led;
  }
  const near = { value: -1 },
    far = { value: 0 };
  const iconMaterials = palette();
  for (const m of Object.values(iconMaterials)) hazy(m, near);
  const skylineMaterials = { solid: hazy(palette().solid, far), glow: hazy(palette().glow, far) };
  const group = new T.Group();
  group.name = "dhaka-landmarks";
  const meshes = [];
  draws(buckets, materials, "dhaka-landmarks-", group, meshes);
  draws(icon, iconMaterials, "dhaka-icon-", group, meshes);
  const site = sites.find((s) => s.id === ICON);
  const stand = new T.Group();
  stand.name = "dhaka-icon-skyline";
  stand.matrixAutoUpdate = false;
  const copies = [];
  draws(skyline, skylineMaterials, "dhaka-icon-skyline-", stand, copies);
  const pivot = new T.Matrix4();
  const scaling = new T.Matrix4();
  const eye = new T.Vector3();
  for (const copy of copies) {
    copy.castShadow = copy.receiveShadow = false;
    copy.frustumCulled = false;
    copy.matrixWorldAutoUpdate = false;
    // place the copy each frame from the camera that is about to draw it.
    copy.onBeforeRender = (renderer, _scene, camera) => {
      eye.setFromMatrixPosition(camera.matrixWorld);
      const pose = skylinePose(site, eye, camera.far);
      if (!pose) {
        copy.matrixWorld.makeScale(0, 0, 0);
        return;
      }
      far.value = pose.distance * HAZE;
      copy.material.uniformsNeedUpdate = true;
      // translate(eye) * scale(s) * translate(-eye): the same rays, closer.
      pivot.makeTranslation(eye.x, eye.y, eye.z);
      scaling.makeScale(pose.scale, pose.scale, pose.scale);
      copy.matrixWorld.copy(pivot).multiply(scaling).multiply(pivot.makeTranslation(-eye.x, -eye.y, -eye.z));
    };
  }
  group.add(stand);
  group.matrixAutoUpdate = false;
  scene.add(group);
  const all = [materials, iconMaterials, skylineMaterials];
  return {
    group,
    sites,
    icon: site,
    // lights: 0 by day to 1 at night, as sunlight(hour).lights.
    update(lights = 0) {
      for (const set of all) {
        if (set.glass) set.glass.emissiveIntensity = 0.55 * lights;
        set.glow.color.setScalar(0.3 + 0.7 * lights);
      }
    },
    dispose() {
      scene.remove(group);
      for (const object of [...meshes, ...copies]) object.geometry.dispose();
      for (const set of all) for (const material of Object.values(set)) material.dispose();
    },
  };
}
