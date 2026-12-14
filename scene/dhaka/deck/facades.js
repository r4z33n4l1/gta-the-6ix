// the dhaka facade kit, deck half. scene/dhaka/facades.py bakes every building
// in the district with a typology material, a vertex colour
// for its paint or glass tint and texture coordinates that put one window bay
// and one storey on one cell of that material's canvas. this module draws those
// canvases (no photo pixels: every texture is drawn here from parameters) and,
// from deck/facades.json, adds the depth a wall texture cannot: balconies with
// their slabs, parapets and grills, floor slab edges, sunshades, ac units,
// shop canopies, curtain-wall fins, stair huts and the water tanks on dhaka's
// roofs, and mosque domes and minarets. details are instanced per 400 m tile
// and only drawn near the camera, a handful of draw calls at a time.
//
// signBands() gives the signage pass the ground floor fascia bands, per
// building and face, in world metres (x south, z west).
import * as T from "./three.js";
import { canvasMap, randomStream } from "./surfaces.js";
import { mobile } from "./mobile.js";

export const TYPES = [
  "glass-office-tower",
  "residential-balcony",
  "commercial-podium",
  "villa-compound",
  "mall-plaza",
  "mosque",
  "tinshed-kiosk",
];
// bays and storeys in one repeat of each canvas: the same grid as facades.py.
export const GRID = {
  dk_resi: [4, 4],
  dk_punch: [4, 4],
  dk_podium: [4, 2],
  dk_ribbon: [4, 2],
  dk_curtain: [6, 4],
  dk_mosque: [3, 1],
  dk_tin: [4, 1],
  dk_shop: [8, 1],
  dk_pilotis: [6, 1],
  dk_plain: [1, 1],
  dk_office: [4, 4],
  dk_led: [4, 2],
  dk_clad: [4, 4],
  dk_screen: [4, 4],
  dk_wall: [4, 1],
  dk_gate: [2, 1],
};
export const MATERIALS = Object.keys(GRID);
// the hero streets' footpath finish, drawn in world-aligned tiles (facades.py GROUND).
export const GROUND = ["dk_paver_grey", "dk_paver_red", "dk_tactile", "dk_drain", "dk_kerb"];
// pixels per bay and storey.
const CELL = {
  dk_resi: [128, 128],
  dk_punch: [128, 128],
  dk_podium: [128, 128],
  dk_ribbon: [128, 128],
  dk_curtain: [64, 160],
  dk_mosque: [128, 192],
  dk_tin: [96, 128],
  dk_shop: [192, 224],
  dk_pilotis: [192, 192],
  dk_plain: [256, 256],
  dk_office: [96, 128],
  dk_led: [256, 128],
  dk_clad: [128, 128],
  dk_screen: [96, 96],
  dk_wall: [192, 192],
  dk_gate: [256, 192],
};
// what each column of the residential canvas holds; the 3d details follow it.
export const RESI_COLUMNS = ["window", "balcony", "window", "jali"];
export const FLAGS = { balcony: 1, grill: 2, glazed: 4, tank: 8, hut: 16, shops: 32, setback: 64 };
// the special facades (facades.py SPECIAL_WORDS and inferred_special).
export const SPECIAL = { led: 1, fins: 2, bronze: 4, clad: 8, frame: 16, canopy: 32, screen: 64 };
const [GLASS, RESIDENTIAL, PODIUM, VILLA, MALL, MOSQUE, TIN] = TYPES.map((_, i) => i);

const TILE = 400;
// how brightly the lit windows and shops glow at full night.
const NIGHT = 1.0;
// milliseconds of detail building per idle slice.
const SLICE = 4;
// details fade into the haze well before this; past it a tile is not drawn.
const NEAR = mobile ? 180 : 240;
// metres from a led site within which its screens animate.
const LED_REACH = mobile ? 450 : 700;
// a built tile this far past its drawing reach gives its instances back; coming
// near again rebuilds it, the same as before (details are seeded by building id).
const KEEP = 300;
// beyond this a whole tile (its nearest building some 250 m off) draws its roof
// domes and tanks with fewer facets.
const COARSE = 250 + TILE * 0.71;

// ------------------------------------------------------------------ canvases

const SIGN = ["#c8102e", "#1d4f9c", "#1f7a3a", "#d9a400", "#1c1c1c", "#d4552a", "#0f7a7a", "#7a1f2a"];
// fascia boards before the signage pass letters them: mostly pale or dark, some in a colour.
const FASCIA = ["#f2efe8", "#ebe5d6", "#1e1e1e", "#d9d6cf", "#f4f2ee", ...SIGN];

function shade(ctx, x, y, w, h, top, bottom) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

// render wall that the vertex colour tints: near white with grime and rain streaks.
function stucco(ctx, w, h, random, streaks = 4) {
  ctx.fillStyle = "#f7f5f1";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 160; i++) {
    ctx.fillStyle = random() < 0.5 ? "#00000008" : "#ffffff0c";
    ctx.fillRect(random() * w, random() * h, 2 + random() * 5, 1 + random() * 3);
  }
  for (let i = 0; i < streaks; i++) {
    const x = random() * w;
    shade(ctx, x, h * random() * 0.4, 2 + random() * 5, h * (0.3 + random() * 0.6), "#5a504018", "#5a504000");
  }
}

function glass(ctx, x, y, w, h, random, tone = 0) {
  const grey = random() * 18 + tone;
  shade(ctx, x, y, w, h, `rgb(${40 + grey} ${54 + grey} ${64 + grey})`, `rgb(${70 + grey} ${88 + grey} ${98 + grey})`);
  if (random() < 0.35) {
    // a curtain drawn part way.
    ctx.fillStyle = ["#d8cfc0d0", "#b9a58ac0", "#e9e4d8d0", "#8e6f5ac0"][Math.floor(random() * 4)];
    ctx.fillRect(x, y, w * (0.3 + random() * 0.6), h);
  }
}

const GRILLS = [
  // vertical bars
  (ctx, x, y, w, h) => {
    for (let i = x + 4; i < x + w; i += 7) ctx.fillRect(i, y, 1.6, h);
    ctx.fillRect(x, y + h * 0.5, w, 1.6);
  },
  // square lattice
  (ctx, x, y, w, h) => {
    for (let i = x + 6; i < x + w; i += 10) ctx.fillRect(i, y, 1.4, h);
    for (let j = y + 6; j < y + h; j += 10) ctx.fillRect(x, j, w, 1.4);
  },
  // diamonds
  (ctx, x, y, w, h) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.lineWidth = 1.4;
    for (let i = -h; i < w + h; i += 11) {
      ctx.beginPath();
      ctx.moveTo(x + i, y);
      ctx.lineTo(x + i + h, y + h);
      ctx.moveTo(x + i + h, y);
      ctx.lineTo(x + i, y + h);
      ctx.stroke();
    }
    ctx.restore();
  },
  // bars with a scrolled band, the common dhaka window grill
  (ctx, x, y, w, h) => {
    for (let i = x + 5; i < x + w; i += 9) ctx.fillRect(i, y, 1.4, h);
    ctx.lineWidth = 1.3;
    for (let i = x + 9; i < x + w - 4; i += 18) {
      ctx.beginPath();
      ctx.arc(i, y + h * 0.3, 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(i, y + h * 0.7, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
];

function grill(ctx, x, y, w, h, row, colour = "#262626") {
  ctx.fillStyle = ctx.strokeStyle = colour;
  GRILLS[row % GRILLS.length](ctx, x, y, w, h);
  ctx.fillRect(x, y, w, 2);
  ctx.fillRect(x, y + h - 2, w, 2);
}

// paint a canvas cell by cell (row 0 is the bottom storey) and a matching lit
// canvas: the windows warm or cool at night, about a third of them on.
function atlas(name, cell, seed) {
  const [bays, rows] = GRID[name];
  const [cw, ch] = CELL[name];
  const k = mobile ? 0.5 : 1;
  const random = randomStream(seed);
  const lights = [];
  const map = canvasMap(Math.round(bays * cw * k), Math.round(rows * ch * k), (ctx) => {
    ctx.scale(k, k);
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < bays; col++) {
        const ox = col * cw,
          oy = (rows - 1 - row) * ch;
        ctx.save();
        ctx.translate(ox, oy);
        cell(ctx, {
          col,
          row,
          w: cw,
          h: ch,
          random,
          light: (x, y, w, h, chance = 0.34) => lights.push([ox + x, oy + y, w, h, chance]),
        });
        ctx.restore();
      }
  });
  const lit = canvasMap(Math.round(bays * cw * k), Math.round(rows * ch * k), (ctx) => {
    ctx.scale(k, k);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, bays * cw, rows * ch);
    const pick = randomStream(seed + 99);
    for (const [x, y, w, h, chance] of lights) {
      if (pick() > chance) continue;
      ctx.fillStyle = ["#ffd9a0", "#ffe7c2", "#e9f1ff", "#ffcf87"][Math.floor(pick() * 4)];
      ctx.fillRect(x, y, w, h);
    }
  });
  return { map, lit };
}

const painters = {
  // 6-14 storey apartments: grilled windows, balcony recesses, a breeze-block stair column.
  dk_resi: ({ col, row, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 2);
    const type = RESI_COLUMNS[col];
    if (type === "window") {
      const [x, y, ww, wh] = [22, 30, 84, 70];
      ctx.fillStyle = "#e9e6df";
      ctx.fillRect(x - 4, y - 4, ww + 8, wh + 8);
      shade(ctx, x - 10, y - 12, ww + 20, 9, "#00000000", "#0000002a");
      glass(ctx, x, y, ww, wh, random);
      ctx.fillStyle = "#e9e6df";
      ctx.fillRect(x + ww / 2 - 1.5, y, 3, wh);
      light(x, y, ww, wh);
      grill(ctx, x, y, ww, wh, row);
    } else if (type === "balcony") {
      shade(ctx, 8, 12, w - 16, h - 14, "#5d5850", "#77716a");
      ctx.fillStyle = "#00000030";
      ctx.fillRect(8, 12, w - 16, 10);
      // a door and a window to the flat, now and then washing on a line or a pot plant.
      glass(ctx, 22, 28, 34, 72, random, 10);
      light(22, 28, 34, 72, 0.4);
      ctx.fillStyle = "#8a7560";
      ctx.fillRect(68, 30, 38, 70);
      const washing = Math.floor(random() * 3);
      for (let i = 0; i < washing; i++) {
        ctx.fillStyle = ["#9a5a52", "#5a7392", "#c9b98a", "#e8e5dc", "#6f8a6a", "#8a6a82"][Math.floor(random() * 6)];
        ctx.fillRect(18 + random() * (w - 46), 36, 8 + random() * 8, 14 + random() * 12);
      }
      if (random() < 0.5) {
        ctx.fillStyle = "#4d7a45";
        ctx.beginPath();
        ctx.arc(28 + random() * 70, 84, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      // the parapet the 3d balcony puts in front, for the far view.
      ctx.fillStyle = "#f2f0ea";
      ctx.fillRect(4, 88, w - 8, 40);
      ctx.fillStyle = "#00000014";
      ctx.fillRect(4, 88, w - 8, 3);
    } else {
      // jali: the stair tower's breeze blocks.
      ctx.fillStyle = "#efebe3";
      ctx.fillRect(34, 8, 60, h - 10);
      for (let y = 14; y < h - 8; y += 10)
        for (let x = 38; x < 90; x += 10) {
          ctx.fillStyle = "#8a8378";
          ctx.fillRect(x, y, 5, 5);
        }
    }
    ctx.fillStyle = "#d9d6cf";
    ctx.fillRect(0, h - 9, w, 9);
    ctx.fillStyle = "#0000001c";
    ctx.fillRect(0, h - 9, w, 2);
  },
  // villas and older commercial floors: punched windows with sunshades and grills.
  dk_punch: ({ col, row, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 3);
    const narrow = col === 2;
    const ww = narrow ? 40 : 70,
      x = (w - ww) / 2,
      y = 34,
      wh = 62;
    shade(ctx, x - 8, y - 14, ww + 16, 12, "#0000000a", "#00000035");
    ctx.fillStyle = "#e4e0d6";
    ctx.fillRect(x - 8, y - 6, ww + 16, 5);
    glass(ctx, x, y, ww, wh, random);
    light(x, y, ww, wh, 0.3);
    ctx.fillStyle = "#f0ede6";
    ctx.fillRect(x + ww / 2 - 1.5, y, 3, wh);
    grill(ctx, x, y, ww, wh, row + col, row % 2 ? "#2d4a3a" : "#262626");
    ctx.fillStyle = "#dcd8cf";
    ctx.fillRect(x - 3, y + wh, ww + 6, 5);
  },
  // shop podium floors: sign boards over some bays, glazed shop windows or punched windows on the rest.
  dk_podium: ({ col, row, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 1);
    glass(ctx, 6, 70, w - 12, 50, random, 24);
    light(6, 70, w - 12, 50, 0.6);
    ctx.fillStyle = "#e6e2da";
    ctx.fillRect(6, 66, w - 12, 5);
    if (random() < 0.62) {
      const pale = random() < 0.55;
      const board = pale ? ["#f4f2ec", "#ece6d6", "#f1efe9"][Math.floor(random() * 3)] : SIGN[Math.floor(random() * SIGN.length)];
      const ink = pale ? SIGN[Math.floor(random() * 4)] : "#f6f4ee";
      const top = 10 + random() * 6;
      const width = w * (0.7 + random() * 0.3);
      const x = (w - width) / 2;
      ctx.fillStyle = "#00000022";
      ctx.fillRect(x + 2, top + 3, width, 46);
      ctx.fillStyle = board;
      ctx.fillRect(x, top, width, 46);
      ctx.fillStyle = ink;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(x + 8, top + 10, width * (0.45 + random() * 0.4), 11);
      ctx.fillRect(x + 8, top + 27, width * (0.3 + random() * 0.4), 7);
      ctx.globalAlpha = 1;
      light(x, top, width, 46, 0.55);
    } else {
      glass(ctx, 26, 18, 76, 40, random);
      light(26, 18, 76, 40, 0.35);
    }
  },
  // spandrel bands between continuous glazing.
  dk_ribbon: ({ col, row, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 1);
    glass(ctx, 0, 54, w, 64, random, row * 14);
    light(0, 54, w, 64, 0.4);
    ctx.fillStyle = "#cfd4d6";
    for (const x of [0, w / 2]) ctx.fillRect(x, 54, 3, 64);
    ctx.fillStyle = "#00000022";
    ctx.fillRect(0, 54, w, 3);
  },
  // curtain wall: light glass the vertex colour tints, mullions and slab spandrels.
  dk_curtain: ({ col, row, w, h, random, light }, ctx) => {
    const tone = 190 + random() * 45;
    shade(ctx, 0, 0, w, h, `rgb(${tone + 25} ${tone + 35} ${tone + 45})`, `rgb(${tone - 20} ${tone - 8} ${tone})`);
    if (random() < 0.25) {
      ctx.fillStyle = "#ffffff30";
      ctx.fillRect(0, 0, w, h * random());
    }
    light(3, 22, w - 6, h - 26, 0.3);
    ctx.fillStyle = "#a9b2b7";
    ctx.fillRect(0, 0, w, 20);
    ctx.fillStyle = "#c9d0d4";
    ctx.fillRect(0, 0, 3, h);
    ctx.fillRect(0, 18, w, 3);
    ctx.fillRect(0, h * 0.58, w, 2);
  },
  // mosque: tall pointed arches.
  dk_mosque: ({ col, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 2);
    const x = 30,
      ww = w - 60,
      top = 46,
      bottom = h - 26;
    ctx.fillStyle = "#e3decf";
    ctx.beginPath();
    ctx.moveTo(x - 8, bottom + 6);
    ctx.lineTo(x - 8, top + 10);
    ctx.quadraticCurveTo(x - 8, top - 22, x + ww / 2, top - 34);
    ctx.quadraticCurveTo(x + ww + 8, top - 22, x + ww + 8, top + 10);
    ctx.lineTo(x + ww + 8, bottom + 6);
    ctx.fill();
    ctx.fillStyle = "#24453a";
    ctx.beginPath();
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, top + 10);
    ctx.quadraticCurveTo(x, top - 14, x + ww / 2, top - 24);
    ctx.quadraticCurveTo(x + ww, top - 14, x + ww, top + 10);
    ctx.lineTo(x + ww, bottom);
    ctx.fill();
    grill(ctx, x + 4, top, ww - 8, bottom - top, 2, "#c9b56a");
    light(x, top, ww, bottom - top, 0.8);
    ctx.fillStyle = "#2e7d4f";
    ctx.fillRect(0, 6, w, 8);
  },
  // corrugated sheet: ridges, lapped joints and rust.
  dk_tin: ({ w, h, random }, ctx) => {
    for (let x = 0; x < w; x += 8) {
      shade(ctx, x, 0, 4, h, "#e9e9e6", "#d0d0cc");
      shade(ctx, x + 4, 0, 4, h, "#9c9c98", "#8a8a86");
    }
    ctx.fillStyle = "#00000030";
    ctx.fillRect(0, h * 0.48, w, 3);
    for (let i = 0; i < 6; i++) {
      shade(ctx, random() * w, h * random() * 0.5, 4 + random() * 10, h * 0.5, "#8a4a2050", "#8a4a2000");
    }
  },
  // ground floor shops: a fascia band (the signage pass's boards go here), shutters or lit glass.
  dk_shop: ({ col, w, h, random, light }, ctx) => {
    ctx.fillStyle = "#eeebe5";
    ctx.fillRect(0, 0, w, h);
    const band = FASCIA[Math.floor(random() * FASCIA.length)];
    ctx.fillStyle = band;
    ctx.fillRect(4, 10, w - 8, 52);
    if (random() < 0.5) {
      ctx.fillStyle = SIGN[Math.floor(random() * SIGN.length)];
      ctx.fillRect(4, 54, w - 8, 6);
    }
    ctx.fillStyle = "#00000030";
    ctx.fillRect(4, 60, w - 8, 3);
    light(4, 10, w - 8, 52, 0.7);
    const open = random() < 0.62;
    const y = 72;
    if (open) {
      // a lit shop seen through its glass: a showroom, sparse shelves or a dim counter shop.
      const style = random();
      if (style < 0.35) {
        shade(ctx, 10, y, w - 20, h - y, "#f4f1ea", "#cfc8bb");
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = ["#2b2b2b", "#c84a3a", "#e8e0c8", "#4a6f9a", "#8a6a4a"][Math.floor(random() * 5)];
          const bw = 18 + random() * 22;
          ctx.fillRect(16 + i * ((w - 40) / 3) + random() * 8, h - 40 - random() * 40, bw, 30 + random() * 30);
        }
      } else if (style < 0.75) {
        shade(ctx, 10, y, w - 20, h - y, "#d9cdb2", "#9c8a6c");
        for (let s = 0; s < 2; s++) {
          const shelf = y + 40 + s * 46;
          ctx.fillStyle = "#6a5a46";
          ctx.fillRect(14, shelf + 18, w - 28, 3);
          for (let x = 18; x < w - 26; x += 10 + random() * 16) {
            ctx.fillStyle = ["#b8574a", "#e8e0c8", "#5a7a9a", "#c9a45a", "#7a8f6a", "#f4f2ec"][Math.floor(random() * 6)];
            ctx.fillRect(x, shelf + 18 - (6 + random() * 10), 5 + random() * 6, 6 + random() * 10);
          }
        }
      } else {
        shade(ctx, 10, y, w - 20, h - y, "#7a6a55", "#3e352b");
        ctx.fillStyle = "#fff1c8";
        ctx.fillRect(w / 2 - 20, y + 8, 40, 4);
      }
      ctx.fillStyle = "#5a4a3a";
      ctx.fillRect(10, h - 30, w - 20, 30);
      const sheen = ctx.createLinearGradient(10, y, w, h);
      sheen.addColorStop(0, "#ffffff40");
      sheen.addColorStop(0.4, "#ffffff00");
      sheen.addColorStop(0.7, "#ffffff22");
      ctx.fillStyle = sheen;
      ctx.fillRect(10, y, w - 20, h - y);
      light(10, y, w - 20, h - y, 0.95);
    } else {
      const paint = ["#b9bdbf", "#a7b1b6", "#9aa89c", "#c4c7c8", "#8fa2b4"][Math.floor(random() * 5)];
      ctx.fillStyle = paint;
      ctx.fillRect(10, y, w - 20, h - y);
      for (let j = y; j < h; j += 5) {
        ctx.fillStyle = "#00000020";
        ctx.fillRect(10, j, w - 20, 1.5);
        ctx.fillStyle = "#ffffff18";
        ctx.fillRect(10, j + 2, w - 20, 1);
      }
      ctx.fillStyle = "#3a3a3a";
      ctx.fillRect(w / 2 - 6, h - 12, 12, 6);
    }
    ctx.fillStyle = "#e2ded6";
    ctx.fillRect(0, 0, 10, h);
    ctx.fillRect(w - 10, 0, 10, h);
  },
  // apartment ground floor: columns over the car park, a boundary wall and a steel gate.
  dk_pilotis: ({ col, w, h, random, light }, ctx) => {
    shade(ctx, 0, 0, w, h, "#4f4a43", "#6d675e");
    ctx.fillStyle = "#fff3c4";
    ctx.fillRect(w / 2 - 6, 18, 12, 4);
    light(w / 2 - 14, 14, 28, 12, 0.9);
    ctx.fillStyle = ["#7c8186", "#a33", "#e8e8e4", "#2b3a55"][Math.floor(random() * 4)];
    ctx.fillRect(40, h - 70, w - 80, 34);
    ctx.fillStyle = "#f3f1ec";
    ctx.fillRect(0, 0, 18, h);
    ctx.fillRect(w - 18, 0, 18, h);
    ctx.fillRect(0, 0, w, 12);
    if (col % 3 === 1) {
      ctx.fillStyle = ["#1f3a2c", "#2b2b2b", "#3a2a1f"][col % 2];
      ctx.fillRect(18, 70, w - 36, h - 70);
      grill(ctx, 22, 74, w - 44, 50, 0, "#0f1f16");
      for (let x = 22; x < w - 22; x += 12) {
        ctx.fillStyle = "#28473a";
        ctx.fillRect(x, 130, 8, h - 136);
      }
    } else {
      ctx.fillStyle = "#f3f1ec";
      ctx.fillRect(0, h - 64, w, 64);
      grill(ctx, 0, h - 100, w, 36, 0, "#222");
      ctx.fillStyle = "#00000018";
      ctx.fillRect(0, h - 64, w, 4);
    }
  },
  // offices and hotels: regular punched glazing, no grills, a slim spandrel.
  dk_office: ({ col, row, w, h, random, light }, ctx) => {
    stucco(ctx, w, h, random, 1);
    const x = 12,
      ww = w - 24,
      y = 24,
      wh = h - 44;
    ctx.fillStyle = "#d8d6d0";
    ctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);
    glass(ctx, x, y, ww, wh, random, 18);
    const sky = ctx.createLinearGradient(x, y, x + ww, y + wh);
    sky.addColorStop(0, "#ffffff30");
    sky.addColorStop(0.5, "#ffffff00");
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, ww, wh);
    light(x, y, ww, wh, 0.4);
    ctx.fillStyle = "#cfd3d4";
    ctx.fillRect(x + ww / 2 - 1, y, 2, wh);
    ctx.fillRect(x, y + wh * 0.3, ww, 2);
  },
  dk_plain: ({ w, h, random }, ctx) => {
    stucco(ctx, w, h, random, 6);
    ctx.fillStyle = "#e7e3da";
    ctx.fillRect(0, 0, w, 12);
  },
  // the led podiums' static face, only seen if the screens never draw (ledScreens below).
  dk_led: ({ w, h }, ctx) => {
    ctx.fillStyle = "#15171b";
    ctx.fillRect(0, 0, w, h);
  },
  // metal cladding: large panels the vertex colour paints, open joints and a faint sheen.
  dk_clad: ({ col, row, w, h, random, light }, ctx) => {
    shade(ctx, 0, 0, w, h, "#f4f4f2", "#d9dadb");
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, "#ffffff28");
    sheen.addColorStop(0.5, "#ffffff00");
    sheen.addColorStop(1, "#00000014");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#00000055";
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, 0, 2, h);
    ctx.fillRect(0, h * 0.5, w, 1.5);
    if ((col + row) % 3 === 1) {
      // a slot window between the panels.
      glass(ctx, 10, h * 0.22, w - 20, h * 0.16, random, -10);
      light(10, h * 0.22, w - 20, h * 0.16, 0.3);
    }
  },
  // a perforated screen: holes that grow and shrink across the panel, as on the
  // bronze screens over gulshan 2's newer glass towers. the vertex colour is the metal.
  dk_screen: ({ col, row, w, h, random }, ctx) => {
    shade(ctx, 0, 0, w, h, "#f2ede4", "#d6cfc2");
    ctx.fillStyle = "#1d1a16";
    for (let y = 4; y < h; y += 8)
      for (let x = 4 + ((y / 8) % 2) * 4; x < w; x += 8) {
        const wave = Math.sin((col * w + x) / 70 + (row * h + y) / 45) * 0.5 + 0.5;
        const r = 0.6 + wave * 2.6;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    ctx.fillStyle = "#00000040";
    ctx.fillRect(0, 0, w, 1.5);
    ctx.fillRect(0, 0, 1.5, h);
  },
  // compound walls (one ~2.8 m panel per cell): render the vertex colour paints, a
  // darker plinth and a coping; plain, a pilaster, a railing on top, or a creeper.
  dk_wall: ({ col, w, h, random }, ctx) => {
    stucco(ctx, w, h, random, 5);
    ctx.fillStyle = "#00000026";
    ctx.fillRect(0, h - 20, w, 20);
    ctx.fillStyle = "#0000001a";
    ctx.fillRect(0, h - 21, w, 2);
    ctx.fillStyle = "#fbfaf7";
    ctx.fillRect(0, 0, w, 10);
    ctx.fillStyle = "#00000024";
    ctx.fillRect(0, 10, w, 3);
    for (let i = 0; i < 4; i++) {
      // damp rising from the footpath.
      shade(ctx, random() * w, h - 50, 18 + random() * 30, 32, "#4a504000", "#4a50403a");
    }
    if (col === 1) {
      ctx.fillStyle = "#ffffff70";
      ctx.fillRect(0, 0, 16, h);
      ctx.fillStyle = "#00000020";
      ctx.fillRect(16, 0, 3, h);
    } else if (col === 2) {
      // an iron railing over the lower wall, the house's garden behind it.
      shade(ctx, 0, 16, w, h * 0.34, "#5c6b4e", "#3e4a36");
      grill(ctx, 0, 16, w, h * 0.34, 0, "#1d1d1d");
      ctx.fillStyle = "#fbfaf7";
      ctx.fillRect(0, h * 0.34 + 14, w, 6);
    } else if (col === 3) {
      // bougainvillea spilling over the coping.
      for (let i = 0; i < 70; i++) {
        const x = random() * w,
          y = random() * h * 0.42 * random();
        ctx.fillStyle = random() < 0.55 ? ["#2f5e2a", "#3f7334", "#4b8a3c"][Math.floor(random() * 3)] : ["#c2186b", "#d63384", "#e05a9c"][Math.floor(random() * 3)];
        ctx.beginPath();
        ctx.arc(x, y, 3 + random() * 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  },
  // steel gates: a sliding gate of vertical slats with a wicket door, or sheet panels
  // with a grill top. the vertex colour is the paint.
  dk_gate: ({ col, w, h, random }, ctx) => {
    ctx.fillStyle = "#e9e9e7";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#00000038";
    if (col === 0) {
      for (let x = 3; x < w; x += 9) ctx.fillRect(x, 14, 3, h - 18);
      for (const y of [12, h * 0.5, h - 8]) ctx.fillRect(0, y, w, 4);
      ctx.fillStyle = "#00000050";
      ctx.strokeStyle = "#00000060";
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.68, 30, w * 0.24, h - 40);
      ctx.fillRect(w * 0.7, h * 0.56, 6, 4);
      for (let x = 4; x < w; x += 9) {
        ctx.beginPath();
        ctx.moveTo(x - 3, 12);
        ctx.lineTo(x + 1.5, 0);
        ctx.lineTo(x + 6, 12);
        ctx.fill();
      }
    } else {
      grill(ctx, 0, 0, w, h * 0.22, 1, "#00000060");
      for (const x of [0, w / 2]) {
        ctx.strokeStyle = "#00000055";
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 6, h * 0.24, w / 2 - 12, h * 0.72);
        ctx.strokeRect(x + 16, h * 0.3, w / 2 - 32, h * 0.26);
        ctx.strokeRect(x + 16, h * 0.62, w / 2 - 32, h * 0.26);
      }
    }
    ctx.fillStyle = "#00000030";
    ctx.fillRect(0, h - 5, w, 5);
  },
};

// ------------------------------------------------------------------ led screens

// the corner screens and led podiums at gulshan 2: original bilingual adverts and
// colour loops on one canvas of eight screens, redrawn a few times a second while
// the camera is near them. text only, no brands, logos or photographs.
export const LED = { cols: 4, rows: 2, cell: [256, 128], fps: 5 };
const ADVERTS = [
  { bn: "মেগা সেল", en: "UP TO 50% OFF", from: "#e0115f", to: "#ff6a00" },
  { bn: "ফ্ল্যাট বুকিং চলছে", en: "FLATS NOW BOOKING", from: "#14213d", to: "#e07a3f", skyline: true },
  { bn: "নতুন মডেল", en: "NEW MODEL IN STORE", from: "#0b1a4a", to: "#2e5bff", phone: true },
  { bn: "বিরিয়ানি উৎসব", en: "BIRYANI FESTIVAL", from: "#b33b00", to: "#ffb000", bowl: true },
  { bn: "সঞ্চয় করুন", en: "SAVE MORE TODAY", from: "#04543a", to: "#25b36b", coins: true },
  { bn: "ঈদ কালেকশন", en: "NEW SEASON COLLECTION", from: "#5b0f7a", to: "#e03fb0", face: true },
  { bn: "ঠান্ডা আইসক্রিম", en: "COOL OFF THIS SUMMER", from: "#0f6fa8", to: "#7fd3f0", cone: true },
  { bn: "ছুটিতে উড়ে যান", en: "FLY FOR THE HOLIDAYS", from: "#0b3d6b", to: "#f2a541", plane: true },
  { bn: "ডাবল বার্গার", en: "DOUBLE BURGER DEAL", from: "#5a1208", to: "#d7461d", burger: true },
  { bn: "৪জি ইন্টারনেট প্যাক", en: "MORE DATA, LESS PRICE", from: "#3a0b5e", to: "#c2185b", face: true },
];
const BANGLA = "'Dhaka Bangla', 'Noto Sans Bengali', sans-serif";
const LATIN = "system-ui, 'Helvetica Neue', Arial, sans-serif";

function fit(ctx, text, size, family, width) {
  ctx.font = `700 ${size}px ${family}`;
  const w = ctx.measureText?.(text)?.width ?? 0;
  if (w > width) ctx.font = `700 ${Math.floor((size * width) / w)}px ${family}`;
}

// one screen's frame at time t (seconds); k picks what it plays and when it cuts.
export function drawScreen(ctx, w, h, k, t) {
  const slot = Math.floor(t / 7 + k * 0.37);
  // adverts only, and now and then the welcome ticker: no abstract colour loops.
  const kind = (k * 3 + slot) % (ADVERTS.length + 1);
  const beat = (t * 2 + k) % 1;
  ctx.save();
  if (kind >= ADVERTS.length) {
    shade(ctx, 0, 0, w, h, "#081428", "#0d2b5a");
    const text = "স্বাগতম গুলশান  •  WELCOME TO GULSHAN  •  ";
    ctx.fillStyle = "#ffd21f";
    ctx.font = `700 ${h * 0.34}px ${BANGLA}`;
    const span = ctx.measureText?.(text)?.width || w * 2;
    const x = -((t * 70) % span);
    for (let o = x; o < w; o += span) ctx.fillText?.(text, o, h * 0.62);
  } else {
    const ad = ADVERTS[kind];
    shade(ctx, 0, 0, w, h, ad.from, ad.to);
    // a sweep of light across the screen, as video adverts do between scenes.
    const sweep = ctx.createLinearGradient(beat * w * 2 - w, 0, beat * w * 2, 0);
    sweep.addColorStop(0, "#ffffff00");
    sweep.addColorStop(0.5, "#ffffff30");
    sweep.addColorStop(1, "#ffffff00");
    ctx.fillStyle = sweep;
    ctx.fillRect(0, 0, w, h);
    const art = w * 0.3;
    if (ad.skyline) {
      ctx.fillStyle = "#f6efe3";
      for (let i = 0; i < 5; i++) ctx.fillRect(w - art + i * (art / 5), h * (0.35 + ((i * 37) % 5) * 0.08), art / 6, h);
    } else if (ad.phone) {
      ctx.save();
      ctx.fillStyle = "#e9eef9";
      ctx.translate(w - art / 2, h / 2);
      ctx.rotate(Math.sin(t * 1.5) * 0.15);
      ctx.fillRect(-art * 0.18, -h * 0.38, art * 0.36, h * 0.76);
      ctx.fillStyle = beat < 0.5 ? "#4fc3f7" : "#81d4fa";
      ctx.fillRect(-art * 0.14, -h * 0.32, art * 0.28, h * 0.62);
      ctx.restore();
    } else if (ad.bowl) {
      ctx.fillStyle = "#fff4dc";
      ctx.beginPath();
      ctx.arc(w - art / 2, h * 0.55, art * 0.32, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = "#ffe08a";
      ctx.beginPath();
      ctx.arc(w - art / 2, h * 0.55, art * 0.32, Math.PI, Math.PI * 2);
      ctx.fill();
    } else if (ad.face) {
      // a model's head and shoulders, flat shapes only.
      const cx = w - art / 2;
      ctx.fillStyle = "#2a1a14";
      ctx.beginPath();
      ctx.arc(cx, h * 0.4, art * 0.24, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#c98f6b";
      ctx.beginPath();
      ctx.ellipse?.(cx, h * 0.44, art * 0.17, art * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f4f1ea";
      ctx.beginPath();
      ctx.moveTo(cx - art * 0.42, h);
      ctx.quadraticCurveTo?.(cx, h * 0.6, cx + art * 0.42, h);
      ctx.fill();
    } else if (ad.cone) {
      const cx = w - art / 2;
      ctx.fillStyle = "#d9a35b";
      ctx.beginPath();
      ctx.moveTo(cx - art * 0.16, h * 0.5);
      ctx.lineTo(cx + art * 0.16, h * 0.5);
      ctx.lineTo(cx, h * 0.95);
      ctx.fill();
      for (const [dy, c] of [[0.42, "#f7c6d9"], [0.28, "#fff4dc"]]) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(cx, h * dy, art * 0.17, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ad.plane) {
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.arc(w - art * 0.25, h * 0.3, art * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(w - art * 0.55 + beat * 6, h * 0.6);
      ctx.rotate(-0.25);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-art * 0.3, -h * 0.04, art * 0.6, h * 0.08);
      ctx.fillRect(-art * 0.06, -h * 0.22, art * 0.1, h * 0.44);
      ctx.fillRect(-art * 0.3, -h * 0.12, art * 0.06, h * 0.12);
      ctx.restore();
    } else if (ad.burger) {
      const cx = w - art / 2;
      const layers = [["#e0a040", 0.34, 0.12], ["#3f8f3a", 0.47, 0.05], ["#5a2c14", 0.55, 0.1], ["#ffcc33", 0.65, 0.04], ["#e0a040", 0.72, 0.08]];
      for (const [c, y, d] of layers) {
        ctx.fillStyle = c;
        ctx.fillRect(cx - art * 0.32, h * y, art * 0.64, h * d);
      }
    } else if (ad.coins) {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? "#ffd54a" : "#f2b705";
        ctx.beginPath();
        ctx.arc(w - art / 2, h * (0.78 - i * 0.14 - (i === 3 ? beat * 0.06 : 0)), art * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // a starburst for the sale.
      ctx.fillStyle = beat < 0.5 ? "#ffe600" : "#ffffff";
      ctx.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2 + t;
        const r = i % 2 ? art * 0.2 : art * 0.4;
        ctx.lineTo(w - art / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
      }
      ctx.fill();
    }
    const room = w - art - 16;
    ctx.fillStyle = "#ffffff";
    fit(ctx, ad.bn, h * 0.34, BANGLA, room);
    ctx.fillText?.(ad.bn, 10, h * 0.44);
    ctx.fillStyle = beat < 0.5 || kind ? "#fff6c8" : "#ffffff";
    fit(ctx, ad.en, h * 0.2, LATIN, room);
    ctx.fillText?.(ad.en, 10, h * 0.78);
  }
  ctx.restore();
  // the panel's bezel and its lit pixels' grain.
  ctx.fillStyle = "#0b0c0e";
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h - 4, w, 4);
  ctx.fillRect(0, 0, 4, h);
  ctx.fillRect(w - 4, 0, 4, h);
}

let screens;
// the shared led canvas and its texture; tick(now) redraws it at LED.fps.
export function ledScreens() {
  if (screens) return screens;
  const [cw, ch] = LED.cell;
  const k = mobile ? 0.5 : 1;
  let ctx;
  const map = canvasMap(Math.round(LED.cols * cw * k), Math.round(LED.rows * ch * k), (c) => (ctx = c));
  map.anisotropy = 4;
  if (globalThis.document?.fonts?.load) document.fonts.load(`700 40px ${BANGLA}`).catch(() => {});
  let frame = -1;
  const draw = (t) => {
    for (let row = 0; row < LED.rows; row++)
      for (let col = 0; col < LED.cols; col++) {
        ctx.setTransform?.(k, 0, 0, k, col * cw * k, row * ch * k);
        drawScreen(ctx, cw, ch, row * LED.cols + col, t);
      }
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
  };
  draw(0);
  screens = {
    map,
    frames: 0,
    tick(now) {
      const f = Math.floor((now / 1000) * LED.fps);
      if (f === frame) return false;
      frame = f;
      draw(f / LED.fps);
      map.needsUpdate = true;
      screens.frames++;
      return true;
    },
  };
  return screens;
}

const SURFACE = {
  // glass reads lighter than its tint in daylight: it carries the sky.
  dk_curtain: { color: new T.Color(1.4, 1.4, 1.4), metalness: 0.32, roughness: 0.12, envMapIntensity: 1.5 },
  dk_ribbon: { color: new T.Color(1.08, 1.08, 1.08), metalness: 0.25, roughness: 0.42, envMapIntensity: 0.9 },
  dk_tin: { metalness: 0.45, roughness: 0.5 },
};

// one pair of canvases per material, shared by the district and the landmarks.
const atlases = {};
function atlasOf(name) {
  const i = MATERIALS.indexOf(name);
  if (i < 0) throw Error("Unknown facade material " + name);
  return (atlases[name] ??= atlas(name, (ctx, cell) => painters[name](cell, ctx), 9001 + i * 131));
}

// a facade material's day and night canvases ({ map, lit }), for other layers
// that draw dhaka walls (deck/regional.js composes them into one atlas).
export const facadeAtlas = (name) => atlasOf(name);

// a led face is its screens: lit by day and night alike, barely touched by the sun.
// it never joins the night-light ramp (update below).
const LIT_ALWAYS = new Set(["dk_led", "facade-dk_led"]);

function settingsOf(name) {
  if (name === "dk_led") {
    const { map } = ledScreens();
    return { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.95, color: 0x202020, vertexColors: true, roughness: 0.35, metalness: 0 };
  }
  const { map, lit } = atlasOf(name);
  return {
    map,
    emissiveMap: lit,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    ...SURFACE[name],
  };
}

// the hero footpaths: tiles in metres across one canvas (facades.py surface scale).
const GROUND_PAINT = {
  // grooved grey anti-slip tiles, 30 cm, four by four.
  dk_paver_grey: (ctx, w, h, random) => {
    const n = 4,
      s = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const g = 104 + random() * 18;
        ctx.fillStyle = `rgb(${g} ${g - 2} ${g - 6})`;
        ctx.fillRect(i * s, j * s, s, s);
        ctx.fillStyle = "#00000030";
        const across = (i + j) % 2;
        for (let k = 6; k < s - 4; k += 7) across ? ctx.fillRect(i * s + 3, j * s + k, s - 6, 2) : ctx.fillRect(i * s + k, j * s + 3, 2, s - 6);
      }
    ctx.fillStyle = "#3c3a36";
    for (let i = 0; i <= n; i++) {
      ctx.fillRect(i * s - 1.5, 0, 3, h);
      ctx.fillRect(0, i * s - 1.5, w, 3);
    }
  },
  // red concrete pavers in stretcher bond, 20 by 10 cm.
  dk_paver_red: (ctx, w, h, random) => {
    const cols = 6,
      rows = 12,
      bw = w / cols,
      bh = h / rows;
    ctx.fillStyle = "#5e4a44";
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < rows; r++)
      for (let c = -1; c < cols; c++) {
        const x = c * bw + (r % 2) * (bw / 2);
        const t = random();
        ctx.fillStyle = `rgb(${150 + t * 30} ${68 + t * 18} ${56 + t * 12})`;
        ctx.fillRect(x + 1.5, r * bh + 1.5, bw - 3, bh - 3);
      }
    for (let i = 0; i < 12; i++) shade(ctx, random() * w, random() * h, 20 + random() * 40, 16 + random() * 30, "#00000010", "#00000000");
  },
  // the tactile guide strip: ochre tiles with raised bars.
  dk_tactile: (ctx, w, h) => {
    ctx.fillStyle = "#c9a23a";
    ctx.fillRect(0, 0, w, h);
    for (let y = 10; y < h; y += 26) {
      ctx.fillStyle = "#e0bb4c";
      ctx.fillRect(8, y, w - 16, 9);
      ctx.fillStyle = "#00000030";
      ctx.fillRect(8, y + 9, w - 16, 3);
    }
    ctx.fillStyle = "#5a4a2a";
    ctx.fillRect(0, 0, 3, h);
    ctx.fillRect(0, 0, w, 3);
  },
  // drain covers along the kerb: a concrete slab a metre long with two lifting holes.
  dk_drain: (ctx, w, h, random) => {
    shade(ctx, 0, 0, w, h, "#a9a59c", "#8f8b83");
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = random() < 0.5 ? "#00000012" : "#ffffff10";
      ctx.fillRect(random() * w, random() * h, 4 + random() * 10, 2 + random() * 6);
    }
    ctx.fillStyle = "#2b2a27";
    ctx.fillRect(0, 0, 4, h);
    for (const x of [w * 0.3, w * 0.7]) ctx.fillRect(x - 6, h / 2 - 3, 12, 6);
  },
  // black and yellow painted kerbs, a metre each.
  dk_kerb: (ctx, w, h, random) => {
    ctx.fillStyle = "#1e1e1c";
    ctx.fillRect(0, 0, w / 2, h);
    ctx.fillStyle = "#e0b521";
    ctx.fillRect(w / 2, 0, w / 2, h);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = "#9a978f55";
      ctx.fillRect(random() * w, random() * h, 3 + random() * 8, 2 + random() * 5);
    }
  },
};

function groundSettings(name) {
  const random = randomStream(7001 + GROUND.indexOf(name) * 17);
  const size = mobile ? 128 : 256;
  const map = canvasMap(size, size, (ctx, w, h) => {
    ctx.scale(size / 256, size / 256);
    GROUND_PAINT[name](ctx, 256, 256, random);
  });
  // a few millimetres over the plain footpath: the depth test must favour them.
  return { map, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
}

// the material settings deck/surfaces.js turns into the model's materials.
export function facadeMaterials(settings) {
  for (const name of MATERIALS) settings[name] = settingsOf(name);
  for (const name of GROUND) settings[name] = groundSettings(name);
  return settings;
}

// materials outside the district model that light up with it at night.
const lit = new Set();

// a facade-kit material for another model's walls: its geometry needs uv (one
// bay across, one storey up per canvas cell, see GRID) and a vertex colour, the
// paint or glass tint. landmarks.js uses it for its towers' glass and offices.
export function facadeMaterial(name) {
  const material = new T.MeshStandardMaterial({ name: "facade-" + name, ...settingsOf(name) });
  if (!LIT_ALWAYS.has(material.name)) lit.add(material);
  return material;
}

// ------------------------------------------------------------------ details

const unpack = (row) => ({
  id: row[0],
  type: row[1],
  floors: row[2],
  storey: row[3],
  ground: row[4],
  height: row[5],
  bay: row[6],
  phase: row[7],
  row: row[8],
  wall: row[9],
  accent: row[10],
  flags: row[11],
  roof: [row[12], row[13]],
  area: row[14],
  faces: row[15].map(([ax, az, bx, bz, y0, y1, bays, street, material]) => ({
    a: [ax, az],
    b: [bx, bz],
    y0,
    y1,
    bays,
    street: !!street,
    material: MATERIALS[material],
  })),
  special: row[16] ?? 0,
  tint: row[17] ?? row[10],
  stripe: row[18] ?? row[17] ?? row[10],
});

// a seeded draw for each building, so details never shuffle between visits.
const seeded = (id) => randomStream((Math.abs(id) % 2147483647) * 7 + 11);

function lighter(hex, amount) {
  const c = new T.Color(hex);
  return c.lerp(new T.Color(0xffffff), amount);
}

// every detail is a unit shape scaled along the face (x), up (y) and outwards (z).
export function details(building, put) {
  const b = Array.isArray(building) ? unpack(building) : building;
  const random = seeded(b.id);
  const wall = new T.Color(b.wall);
  const trim = lighter(b.wall, 0.35);
  const grilled = b.flags & FLAGS.grill;
  const tanks = [0x1c1c1c, 0x1c1c1c, 0x2f5fa0, 0xe8e8e4, 0x1c1c1c][Math.floor(random() * 5)];
  for (const face of b.faces) {
    const [ax, az] = face.a,
      [bx, bz] = face.b;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 2 || !face.street) continue;
    const dx = (bx - ax) / length,
      dz = (bz - az) / length;
    const at = (along, out, y, sx, sy, sz, kind, colour, lift = 0) =>
      put(kind, ax + dx * along - dz * out, y + lift, az + dz * along + dx * out, dx, dz, sx, sy, sz, colour);
    const width = length / face.bays;
    const m = face.material;
    // storeys on this face, counted from its foot: the ground floor's top, a podium's
    // roof, or the street for a house drawn in one piece.
    const storeys = Math.max(0, Math.round((face.y1 - face.y0) / b.storey));
    if (face.y0 < 0.01 && m !== "dk_punch") {
      // ground floor: shop canopies and kiosk awnings over the pavement; a deep
      // cantilevered entrance canopy on the special facades that carry one.
      if (m === "dk_shop" && length > 3) {
        const big = b.special & SPECIAL.canopy;
        const deep = big ? 3.4 : b.type === TIN ? 1.6 : 1.25;
        const colour = big ? new T.Color(b.tint) : b.type === TIN ? new T.Color(b.accent) : trim;
        at(length / 2, deep / 2, face.y1 - (big ? 0.5 : 1.28), length - 0.3, big ? 0.35 : 0.12, deep, "slab", colour);
      }
      continue;
    }
    if (b.special & (SPECIAL.fins | SPECIAL.frame)) special(b, face, length, at);
    if (m === "dk_resi" || m === "dk_punch" || m === "dk_podium" || m === "dk_ribbon") {
      for (let k = face.y0 < 0.01 ? 1 : 0; k < storeys; k++) {
        // the edge of each floor slab.
        at(length / 2, 0.13, face.y0 + k * b.storey - 0.08, length + 0.2, 0.17, 0.26, "slab", trim);
      }
    }
    if (m === "dk_resi") {
      for (let i = 0; i < face.bays; i++) {
        const column = RESI_COLUMNS[(b.phase + i) % RESI_COLUMNS.length];
        const mid = (i + 0.5) * width;
        for (let k = 0; k < storeys; k++) {
          const y = face.y0 + k * b.storey;
          if (column === "balcony") {
            at(mid, 0.55, y + 0.07, width * 0.94, 0.14, 1.1, "slab", trim);
            at(mid, 1.07, y + 0.37, width * 0.94, 0.46, 0.08, "slab", wall);
            for (const side of [-1, 1]) at(mid + side * width * 0.46, 0.56, y + 0.37, 0.08, 0.46, 1.04, "slab", wall);
            if (grilled) at(mid, 1.08, y + 0.6 + (b.storey - 0.78) / 2, width * 0.94, b.storey - 0.78, 0.02, "grill", null);
          } else if (column === "window") {
            at(mid, 0.25, y + b.storey * 0.83, width * 0.78, 0.06, 0.5, "slab", trim);
            if (grilled) at(mid, 0.1, y + b.storey * 0.5, width * 0.66, b.storey * 0.55, 0.02, "grill", null);
            if (random() < 0.45) at(mid + width * 0.18, 0.2, y + 0.42, 0.8, 0.52, 0.3, "ac", null);
          }
        }
      }
    } else if (m === "dk_punch") {
      for (let i = 0; i < face.bays; i++) {
        const mid = (i + 0.5) * width;
        const narrow = (b.phase + i) % 4 === 2;
        for (let k = 0; k < storeys; k++) {
          const y = face.y0 + k * b.storey;
          at(mid, 0.24, y + b.storey * 0.79, width * (narrow ? 0.44 : 0.68), 0.06, 0.48, "slab", trim);
          if (grilled) at(mid, 0.08, y + b.storey * 0.47, width * (narrow ? 0.31 : 0.55), b.storey * 0.48, 0.02, "grill", null);
          if (random() < 0.3) at(mid - width * 0.2, 0.2, y + 0.35, 0.8, 0.52, 0.3, "ac", null);
        }
      }
    } else if (m === "dk_curtain" && b.id % 3 === 0 && !(b.special & SPECIAL.fins)) {
      // vertical fins on a third of the towers.
      for (let i = 0; i <= face.bays; i += 2)
        at(i * width, 0.2, (face.y0 + face.y1) / 2, 0.08, face.y1 - face.y0, 0.4, "slab", trim);
    }
  }
  const [rx, rz] = b.roof;
  if (b.type === MOSQUE) {
    const radius = Math.min(7, Math.max(2.2, Math.sqrt(b.area) * 0.26));
    put("dome", rx, b.height, rz, 1, 0, radius, radius * 1.15, radius, new T.Color(b.id % 2 ? 0xf2f0e8 : 0x5fa37a));
    const [mx, mz] = b.faces[0]?.a ?? [rx, rz];
    const inward = Math.hypot(rx - mx, rz - mz) || 1;
    const px = mx + ((rx - mx) / inward) * 1.6,
      pz = mz + ((rz - mz) / inward) * 1.6;
    put("tank", px, (b.height + 12) / 2, pz, 1, 0, 1.0, b.height + 12, 1.0, new T.Color(0xf2f0e8));
    put("dome", px, b.height + 12, pz, 1, 0, 1.2, 2.2, 1.2, new T.Color(0x5fa37a));
    return;
  }
  // the stair hut over the lift and stairs, with the water tanks on top of it.
  const along = b.faces[0] ? [b.faces[0].b[0] - b.faces[0].a[0], b.faces[0].b[1] - b.faces[0].a[1]] : [1, 0];
  const n = Math.hypot(...along) || 1;
  const [dx, dz] = [along[0] / n, along[1] / n];
  let top = b.height;
  if (b.flags & FLAGS.hut) {
    put("slab", rx, b.height + 1.35, rz, dx, dz, 3.0, 2.7, 3.4, wall);
    put("slab", rx, b.height + 2.75, rz, dx, dz, 3.4, 0.12, 3.8, trim);
    top += 2.8;
  }
  if (b.flags & FLAGS.tank) {
    const count = b.height > 18 && random() < 0.6 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * 1.7;
      put("tank", rx + dx * offset, top + 0.75, rz + dz * offset, 1, 0, 0.75, 1.5, 0.75, new T.Color(tanks));
    }
  }
  roof(b, put, roofRandom(b.id), dx, dz);
}

// fins and exposed frames over a face's upper storeys, in the building's accent colours:
// fins every other bay, alternating tint and stripe (red-and-white striped fins);
// a frame of columns and storey beams on a podium, an outline on a tower face.
function special(b, face, length, at) {
  const tint = new T.Color(b.tint),
    stripe = new T.Color(b.stripe);
  const h = face.y1 - face.y0,
    mid = (face.y0 + face.y1) / 2;
  if (b.special & SPECIAL.fins) {
    const step = Math.max(1.4, (length / face.bays) * 2);
    let i = 0;
    for (let s = step / 2; s < length; s += step, i++) at(s, 0.3, mid, 0.14, h, 0.6, "slab", i % 2 ? stripe : tint);
  }
  if (b.special & SPECIAL.frame) {
    const grid = b.type !== GLASS;
    const step = grid ? Math.max(2.4, length / Math.max(1, Math.round(length / 3.2))) : length;
    for (let s = 0; s <= length + 0.01; s += step) at(s, 0.2, mid, 0.4, h, 0.4, "slab", tint);
    const storeys = grid ? Math.max(1, Math.round(h / b.storey)) : 1;
    for (let k = 0; k <= storeys; k++) at(length / 2, 0.2, face.y0 + (k * h) / storeys, length + 0.4, 0.4, 0.4, "slab", tint);
  }
}

// a second draw per building for its roof, so the roof never shifts the walls' draws.
export const roofRandom = (id) => randomStream((Math.abs(id) % 2147483647) * 13 + 5);

// what dhaka keeps on its roofs besides tanks and stair huts: dish antennas, a
// telecom mast on the taller blocks, potted roof gardens, a pergola, solar panels, a
// steel railing over the parapet and, on commercial roofs, a billboard frame.
export function roof(b, put, random, dx, dz) {
  if (b.type === MOSQUE || b.type === TIN || b.area < 60) return;
  const [rx, rz] = b.roof;
  const y = b.height;
  const reach = Math.min(9, Math.sqrt(b.area) * 0.28);
  const spot = () => [(random() * 2 - 1) * reach, (random() * 2 - 1) * reach];
  const place = ([u, v]) => [rx + dx * u - dz * v, rz + dz * u + dx * v];
  const steel = new T.Color(0x6b7075);
  const roll = random();
  if (random() < 0.4) {
    // a dish or two on short posts.
    for (let i = random() < 0.4 ? 2 : 1; i > 0; i--) {
      const [x, z] = place(spot());
      put("tank", x, y + 0.5, z, 1, 0, 0.04, 1, 0.04, steel);
      put("dome", x, y + 0.95, z, dx, dz, 0.45, 0.22, 0.45, new T.Color(0xe8e8e4));
    }
  }
  if ((b.type === GLASS || b.type === PODIUM || b.type === RESIDENTIAL) && b.height > 24 && roll < 0.18) {
    // a telecom mast with three panel antennas.
    const [x, z] = place(spot());
    put("tank", x, y + 4.5, z, 1, 0, 0.14, 9, 0.14, steel);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      put("slab", x + Math.cos(a) * 0.35, y + 7.6, z + Math.sin(a) * 0.35, Math.cos(a + 1.57), Math.sin(a + 1.57), 0.3, 1.4, 0.12, new T.Color(0xdedede));
    }
  } else if ((b.type === RESIDENTIAL || b.type === VILLA) && roll < 0.42) {
    // a roof garden: planters along one side, shrubs and a small tree in pots.
    const green = [0x3f7334, 0x2f5e2a, 0x4b8a3c];
    const pots = 3 + Math.floor(random() * 4);
    const [u, v] = spot();
    for (let i = 0; i < pots; i++) {
      const [x, z] = place([u + (i - pots / 2) * 1.1, v]);
      put("slab", x, y + 0.3, z, dx, dz, 0.9, 0.6, 0.7, new T.Color(0x9a5a3c));
      put("dome", x, y + 0.6, z, 1, 0, 0.5, 0.6 + random() * 0.4, 0.5, new T.Color(green[i % 3]));
    }
    if (random() < 0.5) {
      const [x, z] = place([u, v + 1.6]);
      put("tank", x, y + 1, z, 1, 0, 0.08, 2, 0.08, new T.Color(0x5a4030));
      put("dome", x, y + 1.6, z, 1, 0, 1.1, 1.3, 1.1, new T.Color(green[1]));
    }
  } else if ((b.type === RESIDENTIAL || b.type === VILLA) && roll < 0.55) {
    // a pergola over a sitting area: four posts and slats.
    const [u, v] = spot();
    const wood = new T.Color(0x6a4a32);
    for (const [a, c] of [[-1.4, -1.1], [1.4, -1.1], [-1.4, 1.1], [1.4, 1.1]]) {
      const [x, z] = place([u + a, v + c]);
      put("slab", x, y + 1.2, z, dx, dz, 0.12, 2.4, 0.12, wood);
    }
    for (let k = -1.2; k <= 1.21; k += 0.4) {
      const [x, z] = place([u + k, v]);
      put("slab", x, y + 2.45, z, dx, dz, 0.08, 0.08, 2.6, wood);
    }
  } else if (roll < 0.66 && b.area > 200) {
    // solar panels on low frames.
    const [u, v] = spot();
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        const [x, z] = place([u + (i - 1) * 1.15, v + (j - 0.5) * 1.8]);
        put("slab", x, y + 0.55, z, dx, dz, 1.05, 0.06, 1.7, new T.Color(0x1d2a44));
      }
  } else if ((b.type === PODIUM || b.type === MALL) && b.height < 40 && roll < 0.8 && b.faces.length) {
    // a billboard frame facing the street, its vinyl in a flat colour.
    const face = b.faces[Math.floor(random() * b.faces.length)];
    const [ax, az] = face.a,
      [bx, bz] = face.b;
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const fx = (bx - ax) / l,
      fz = (bz - az) / l;
    const w = Math.min(10, l * 0.7);
    const cx = (ax + bx) / 2 + fz * 1.2,
      cz = (az + bz) / 2 - fx * 1.2;
    for (const s of [-0.4, 0.4]) put("slab", cx + fx * w * s, y + 2, cz + fz * w * s, fx, fz, 0.15, 4, 0.15, steel);
    put("slab", cx, y + 4.6, cz, fx, fz, w, 3.2, 0.12, new T.Color(SIGN[Math.floor(random() * SIGN.length)]));
  }
  if ((b.type === RESIDENTIAL || b.type === PODIUM) && random() < 0.3) {
    // a steel railing over the parapet of the street faces.
    for (const face of b.faces) {
      if (face.y1 < y - 0.5) continue;
      const [ax, az] = face.a,
        [bx, bz] = face.b;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 3) continue;
      put("grill", (ax + bx) / 2, y + 1.4, (az + bz) / 2, (bx - ax) / l, (bz - az) / l, l, 0.9, 0.02, null);
    }
  }
}

function grillMap() {
  return canvasMap(64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = ctx.strokeStyle = "#fff";
    for (let x = 3; x < w; x += 11) ctx.fillRect(x, 0, 1.8, h);
    ctx.fillRect(0, 0, w, 2.5);
    ctx.fillRect(0, h / 2 - 1, w, 2.5);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(w / 2, h / 4, 7, 0, Math.PI * 2);
    ctx.stroke();
  });
}

const SHAPES = {
  slab: () => new T.BoxGeometry(1, 1, 1),
  grill: () => new T.BoxGeometry(1, 1, 1),
  ac: () => new T.BoxGeometry(1, 1, 1),
  tank: () => new T.CylinderGeometry(1, 1, 1, 10, 1),
  dome: () => new T.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2),
};
// the far tiles' tanks and domes: the same unit shapes with fewer facets.
const COARSE_SHAPES = {
  tank: () => new T.CylinderGeometry(1, 1, 1, 6, 1),
  dome: () => new T.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2),
};

function detailMaterials() {
  const plain = new T.MeshStandardMaterial({ name: "dk-detail", color: 0xffffff, roughness: 0.86 });
  const map = grillMap();
  const grill = new T.MeshStandardMaterial({
    name: "dk-grill",
    color: 0x262626,
    map,
    alphaTest: 0.5,
    side: T.DoubleSide,
    metalness: 0.4,
    roughness: 0.5,
  });
  // the grill repeats every 0.6 m whatever the panel's size.
  grill.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
      vMapUv = uv * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz)) / .6;`,
    );
  };
  const ac = new T.MeshStandardMaterial({ name: "dk-ac", color: 0xdcdcd8, roughness: 0.55 });
  return { slab: plain, grill, ac, tank: plain, dome: plain };
}

// what is built now, for tests and the perf check: tiles, draws and instances by kind,
// and how many tiles were freed after the camera left them.
export const facadeStats = { tiles: 0, draws: 0, instances: {}, freed: 0 };

// instance matrices and colours for one kind, written straight into growing typed arrays.
class Batch {
  constructor() {
    this.count = 0;
    this.matrices = new Float32Array(16 * 64);
    this.colours = new Float32Array(3 * 64);
  }
  push(x, y, z, dx, dz, sx, sy, sz, colour) {
    if (this.count * 16 === this.matrices.length) {
      const m = new Float32Array(this.matrices.length * 2);
      m.set(this.matrices);
      this.matrices = m;
      const c = new Float32Array(this.colours.length * 2);
      c.set(this.colours);
      this.colours = c;
    }
    // column major: x along the face, y up, z out of it, then the position.
    const o = this.count * 16;
    const m = this.matrices;
    m[o] = dx * sx;
    m[o + 1] = 0;
    m[o + 2] = dz * sx;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = -dz * sz;
    m[o + 9] = 0;
    m[o + 10] = dx * sz;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const c = this.count * 3;
    this.colours[c] = colour ? colour.r : 1;
    this.colours[c + 1] = colour ? colour.g : 1;
    this.colours[c + 2] = colour ? colour.b : 1;
    this.count++;
  }
}

const KINDS = ["slab", "grill", "ac", "tank", "dome"];
const WHITE = new T.Color(0xffffff);

// build one tile's instanced meshes a few buildings at a time; finish() returns them.
function tileJob(records, shapes, materials) {
  const batches = Object.fromEntries(KINDS.map((kind) => [kind, new Batch()]));
  const put = (kind, ...args) => batches[kind].push(...args);
  let next = 0;
  return {
    // details for buildings until the time budget runs out; true when every record is done.
    step(until) {
      while (next < records.length) {
        details(records[next++], put);
        if ((next & 7) === 0 && performance.now() > until) return false;
      }
      return true;
    },
    finish() {
      const meshes = [];
      for (const kind of KINDS) {
        const { count, matrices, colours } = batches[kind];
        if (!count) continue;
        const mesh = new T.InstancedMesh(shapes[kind], materials[kind], count);
        mesh.name = "dhaka-facade-" + kind;
        mesh.instanceMatrix.array.set(matrices.subarray(0, count * 16));
        mesh.setColorAt(0, WHITE); // makes the colour attribute, then fill it whole.
        mesh.instanceColor.array.set(colours.subarray(0, count * 3));
        mesh.computeBoundingSphere();
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.matrixAutoUpdate = false;
        meshes.push(mesh);
        facadeStats.instances[kind] = (facadeStats.instances[kind] ?? 0) + count;
      }
      facadeStats.tiles++;
      facadeStats.draws += meshes.length;
      return meshes;
    },
  };
}

// the compass direction a world normal (x south, z west) faces, as compass letters.
function compass(nx, nz) {
  if (Math.abs(nx) >= Math.abs(nz)) return nx > 0 ? "S" : "N";
  return nz > 0 ? "W" : "E";
}

// the fascia bands on one building's street faces, where its shop signs go: one over
// the shopfronts and, on a shop podium, one on each of the next two floors. the same
// rule as sign_bands() in facades.py. a and b are the band's ends 6 cm proud of the
// wall, bottom and top its height in metres, normal the way it faces.
export function bandsOf(building) {
  const b = Array.isArray(building) ? unpack(building) : building;
  if (!(b.flags & FLAGS.shops)) return [];
  const bands = [];
  b.faces.forEach((face, index) => {
    if (face.y0 > 0.01 || face.material !== "dk_shop") return;
    const [ax, az] = face.a,
      [bx, bz] = face.b;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 2.4) return;
    const dx = (bx - ax) / length,
      dz = (bz - az) / length;
    const [nx, nz] = [-dz, dx];
    const inset = Math.min(0.3, length * 0.05);
    const round = (v) => Math.round(v * 100) / 100;
    const a = [round(ax + dx * inset + nx * 0.06), round(az + dz * inset + nz * 0.06)];
    const end = [round(bx - dx * inset + nx * 0.06), round(bz - dz * inset + nz * 0.06)];
    const top = face.y1 - 0.18;
    const floors = [[1, top - 0.92, top]];
    if (b.type === PODIUM)
      for (const k of [1, 2])
        if (k <= b.floors) {
          const base = b.ground + (k - 1) * b.storey;
          floors.push([k + 1, base + b.storey * 0.62, base + b.storey * 0.95]);
        }
    for (const [floor, bottom, upper] of floors)
      bands.push({
        id: b.id,
        face: index,
        floor,
        facing: compass(nx, nz),
        a,
        b: end,
        normal: [round(nx * 100) / 100, round(nz * 100) / 100],
        bottom: round(bottom),
        top: round(upper),
        width: round(length - 2 * inset),
      });
  });
  return bands;
}

let ready;
export const facadeData = () => ready ?? Promise.resolve(null);
// the ground floor fascia bands for signage, every building's or one id's:
// [{ id, face, floor, facing, a, b, normal, bottom, top, width }] in world metres.
export const signBands = async (id) => {
  const data = await facadeData();
  const rows = (data?.buildings ?? []).filter((row) => id === undefined || row[0] === id);
  return rows.flatMap(bandsOf);
};

export function addFacades(scene, url = new URL("facades.json", import.meta.url)) {
  const group = new T.Group();
  group.name = "dhaka-facades";
  group.matrixAutoUpdate = false;
  scene.add(group);
  const materials = detailMaterials();
  const shapes = Object.fromEntries(Object.entries(SHAPES).map(([k, f]) => [k, f()]));
  const coarse = Object.fromEntries(Object.entries(COARSE_SHAPES).map(([k, f]) => [k, f()]));
  const tiles = new Map();
  const queue = [];
  let disposed = false;
  const walls = [];
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const name = node.material?.name;
    if (MATERIALS.includes(name) && !LIT_ALWAYS.has(name)) walls.push(node.material);
    // the footpath finish lies flat on the footpath: it has no shadow to cast.
    if (GROUND.includes(name)) node.castShadow = false;
  });
  // where led screens play (the gulshan 2 junction's, and every led facade); they
  // only redraw while the camera is within LED_REACH of one.
  const ledSites = [[-1580, 258]];

  ready = fetch(url)
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null)
    .then((data) => {
      if (!data || disposed) return data;
      for (const row of data.buildings) {
        const key = Math.floor(row[12] / TILE) + "," + Math.floor(row[13] / TILE);
        if (!tiles.has(key))
          tiles.set(key, { records: [], meshes: null, x: (Math.floor(row[12] / TILE) + 0.5) * TILE, z: (Math.floor(row[13] / TILE) + 0.5) * TILE });
        tiles.get(key).records.push(row);
        if ((row[16] ?? 0) & (SPECIAL.led | SPECIAL.screen)) ledSites.push([row[12], row[13]]);
      }
      return data;
    });

  const eye = new T.Vector3();
  let building = false;
  let job = null;
  // nearest tile first, a few milliseconds at a time, so a drive never waits on a long task.
  function pump() {
    if (building || disposed || (!job && !queue.length)) return;
    building = true;
    (globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 0)))(
      () => {
        building = false;
        if (disposed) return;
        if (!job) {
          const tile = queue.shift();
          // a tile the camera left while it waited is not worth building.
          if (!tile || tile.meshes || !tile.near) return pump();
          job = { tile, work: tileJob(tile.records, shapes, materials) };
        }
        if (job.work.step(performance.now() + SLICE)) {
          job.tile.meshes = job.work.finish();
          for (const mesh of job.tile.meshes) group.add(mesh);
          job = null;
        }
        pump();
      },
      { timeout: 100 },
    );
  }
  // a led screen is worth redrawing when it is within reach and not behind the
  // camera: ahead within about 70 degrees either side, or close by.
  const ahead = new T.Vector3();
  const showing = ([x, z]) => {
    const dx = x - eye.x,
      dz = z - eye.z;
    const d = Math.hypot(dx, dz);
    return d < LED_REACH && (d < 60 || dx * ahead.x + dz * ahead.z > 0.34 * d);
  };
  function free(tile) {
    for (const mesh of tile.meshes) {
      group.remove(mesh);
      mesh.dispose();
      const kind = mesh.name.slice("dhaka-facade-".length);
      facadeStats.instances[kind] -= mesh.count;
    }
    facadeStats.tiles--;
    facadeStats.draws -= tile.meshes.length;
    facadeStats.freed++;
    tile.meshes = null;
  }
  const previous = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, s, camera, ...rest) {
    previous?.call(this, renderer, s, camera, ...rest);
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (screens) {
      const m = camera.matrixWorld.elements;
      ahead.set(-m[8], 0, -m[10]);
      const length = Math.hypot(ahead.x, ahead.z) || 1;
      ahead.x /= length;
      ahead.z /= length;
      if (ledSites.some(showing)) screens.tick(performance.now());
    }
    if (!tiles.size) return;
    const reach = TILE * 0.71 + NEAR;
    for (const tile of tiles.values()) {
      const d = Math.hypot(tile.x - eye.x, tile.z - eye.z);
      const near = (tile.near = d < reach && eye.y < 260);
      if (near && !tile.meshes && !queue.includes(tile) && job?.tile !== tile) {
        queue.push(tile);
        queue.sort((p, q) => Math.hypot(p.x - eye.x, p.z - eye.z) - Math.hypot(q.x - eye.x, q.z - eye.z));
      }
      if (!tile.meshes) continue;
      if (d > reach + KEEP || eye.y >= 260 + KEEP) {
        free(tile);
        continue;
      }
      const far = d > COARSE;
      for (const mesh of tile.meshes) {
        mesh.visible = near;
        const kind = mesh.name === "dhaka-facade-dome" ? "dome" : mesh.name === "dhaka-facade-tank" ? "tank" : null;
        if (kind) mesh.geometry = far ? coarse[kind] : shapes[kind];
      }
    }
    pump();
  };

  return {
    group,
    // lights: 0 by day to 1 at night.
    update(lights = 0) {
      for (const material of walls) material.emissiveIntensity = NIGHT * lights;
      for (const material of lit) material.emissiveIntensity = NIGHT * lights;
    },
    dispose() {
      disposed = true;
      scene.onBeforeRender = previous ?? (() => {});
      scene.remove(group);
      for (const tile of tiles.values()) for (const mesh of tile.meshes ?? []) mesh.dispose();
      for (const shape of [...Object.values(shapes), ...Object.values(coarse)]) shape.dispose();
      for (const material of new Set(Object.values(materials))) {
        material.map?.dispose();
        material.dispose();
      }
    },
  };
}
