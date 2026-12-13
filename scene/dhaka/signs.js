// dhaka signage: shop fascias, destination boards and the bundled bangla face.
// everything is drawn on canvases from local data. the font ships beside this
// file in deck/ so headless and mobile hosts shape bangla identically.
import { canvasMap } from "./surfaces.js";
import { shopfronts } from "./shopfronts.js";

export const palette = {
  petrol: "#0d3d44",
  petrolDeep: "#072a30",
  cream: "#f7eed8",
  marigold: "#f4a923",
  clay: "#7a3326",
  ink: "#10181a",
};

// "Dhaka Bangla" is a local alias for Noto Sans Bengali (OFL, dhaka-bangla-OFL.txt).
export const banglaFamily = "Dhaka Bangla";
export const banglaRange = "U+0951-0952, U+0964-0965, U+0980-09FE, U+200C-200D, U+25CC";
export const banglaStack = `"${banglaFamily}", "Noto Sans Bengali", "Kohinoor Bangla", "Bangla Sangam MN", sans-serif`;
const latinSerif = `Georgia, "Times New Roman", serif`;
const latinSans = `"Helvetica Neue", Arial, sans-serif`;

// resolves true once the bundled weights are registered, false where fonts are
// unavailable (tests, very old browsers). never rejects and never waits long.
export const fontReady = loadBangla();

async function loadBangla() {
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return false;
  try {
    const faces = [600, 700].map(
      (weight) =>
        new FontFace(banglaFamily, `url("${new URL(`dhaka-bangla-${weight}.woff2`, import.meta.url).href}") format("woff2")`, {
          weight: String(weight),
          unicodeRange: banglaRange,
          display: "swap",
        }),
    );
    const loaded = Promise.all(faces.map((face) => face.load())).then((list) => {
      list.forEach((face) => document.fonts.add(face));
      return true;
    });
    const late = new Promise((done) => setTimeout(() => done(false), 6000));
    return await Promise.race([loaded, late]);
  } catch {
    return false;
  }
}

// draw now with whatever face exists, then once more when the bangla face lands,
// so a slow disk never leaves tofu boxes on a sign.
export function signMap(width, height, draw, make = canvasMap) {
  const map = make(width, height, draw);
  fontReady.then((fresh) => {
    const canvas = map.image;
    if (!fresh || !canvas?.getContext) return;
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    draw(ctx, canvas.width, canvas.height);
    map.needsUpdate = true;
  });
  return map;
}

// original businesses: generic bangla trade names, no real brands.
// [bangla, latin, trade, fascia, lettering]
export const shops = [
  ["চা ঘর", "CHA GHOR", "TEA HOUSE", "#0d3d44", "#f7eed8"],
  ["মিষ্টিমুখ", "MISHTIMUKH", "SWEETS", "#6e2a24", "#fbe7c2"],
  ["বইঘর", "BOIGHOR", "BOOKS", "#1f3456", "#f7eed8"],
  ["নকশি তাঁত", "NOKSHI TANT", "HANDLOOM", "#3b4a2b", "#f6e3b4"],
  ["ভাতের হোটেল", "BHATER HOTEL", "RICE + CURRY", "#7a3326", "#fff1d6"],
  ["ফুচকা কর্নার", "FUCHKA CORNER", "STREET FOOD", "#f4a923", "#1c1a14"],
  ["ভোরের রুটি", "BHORER RUTI", "BAKERY", "#e9dcc0", "#3a2418"],
  ["মৌসুমি ফল", "MOUSUMI FOL", "FRUIT", "#24563b", "#fdf1cf"],
  ["ঔষধালয়", "OUSHODHALOY", "PHARMACY", "#f2f0e8", "#0f4a4a"],
  ["ছাপাখানা", "CHHAPAKHANA", "PRINT + PRESS", "#2b2b2e", "#f4a923"],
  ["জুতাবাড়ি", "JUTABARI", "SHOES", "#4b2e3f", "#f6e7d0"],
  ["রেডিও মেরামত", "RADIO MERAMOT", "REPAIRS", "#163a3f", "#f2c15a"],
];

// four short storefront strips for road-life's roadside atlas ("LATIN • বাংলা").
export const roadStores = shops.slice(0, 4).map(([bn, en]) => `${en}   •   ${bn}`);
export const roadStoreColors = shops.slice(0, 4).map(([, , , fascia]) => fascia);

// bangla for regional destinations. keys are the english names the atlas uses.
export const placeNames = {
  Dhaka: "ঢাকা",
  Gulshan: "গুলশান",
  "Gulshan 1": "গুলশান ১",
  "Gulshan 2": "গুলশান ২",
  "Gulshan 1 Circle": "গুলশান ১ গোলচত্বর",
  "Gulshan Lake": "গুলশান লেক",
  Banani: "বনানী",
  "Banani Road 11": "বনানী রোড ১১",
  Baridhara: "বারিধারা",
  Niketan: "নিকেতন",
  Mohakhali: "মহাখালী",
  Tejgaon: "তেজগাঁও",
  Farmgate: "ফার্মগেট",
  "Karwan Bazar": "কারওয়ান বাজার",
  "Kawran Bazar": "কারওয়ান বাজার",
  Shahbag: "শাহবাগ",
  Ramna: "রমনা",
  Motijheel: "মতিঝিল",
  Dhanmondi: "ধানমন্ডি",
  Mohammadpur: "মোহাম্মদপুর",
  Mirpur: "মিরপুর",
  Uttara: "উত্তরা",
  Kuril: "কুড়িল",
  Cantonment: "ক্যান্টনমেন্ট",
  Badda: "বাড্ডা",
  Rampura: "রামপুরা",
  Khilgaon: "খিলগাঁও",
  Bashundhara: "বসুন্ধরা",
  Hatirjheel: "হাতিরঝিল",
  Kamalapur: "কমলাপুর",
  "Old Dhaka": "পুরান ঢাকা",
  Lalbagh: "লালবাগ",
  Sadarghat: "সদরঘাট",
  Buriganga: "বুড়িগঙ্গা",
  Jatrabari: "যাত্রাবাড়ী",
  Keraniganj: "কেরানীগঞ্জ",
  Narayanganj: "নারায়ণগঞ্জ",
  Purbachal: "পূর্বাচল",
  Tongi: "টঙ্গী",
  Gazipur: "গাজীপুর",
  Savar: "সাভার",
  Ashulia: "আশুলিয়া",
  Mawa: "মাওয়া",
  "Padma Bridge": "পদ্মা সেতু",
  "Dhaka University": "ঢাকা বিশ্ববিদ্যালয়",
  "Hazrat Shahjalal International": "শাহজালাল আন্তর্জাতিক বিমানবন্দর",
  "Shahjalal International": "শাহজালাল আন্তর্জাতিক বিমানবন্দর",
  "Dhaka Airport": "ঢাকা বিমানবন্দর",
  Bangladesh: "বাংলাদেশ",
};
const folded = new Map(Object.entries(placeNames).map(([en, bn]) => [fold(en), bn]));
function fold(name) {
  return String(name)
    .toLowerCase()
    .replace(/[’'`.,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// the bangla line for a destination board. unknown places fall back to the city.
export function banglaPlace(name) {
  return folded.get(fold(name)) ?? "ঢাকা";
}

// regional destination boards: petrol field, cream lettering, marigold arrow.
export const roadBoard = { field: palette.petrol, rule: palette.cream, arrow: palette.marigold };

// draw one 384×128 destination board cell at the current origin.
export function drawPlaceBoard(c, name) {
  c.save();
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.fillStyle = roadBoard.field;
  c.fillRect(0, 0, 384, 128);
  c.strokeStyle = roadBoard.rule;
  c.lineWidth = 4;
  c.strokeRect(6, 6, 372, 116);
  c.fillStyle = roadBoard.arrow;
  c.fillRect(10, 10, 74, 108);
  c.strokeStyle = palette.petrolDeep;
  c.lineWidth = 9;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(47, 96);
  c.lineTo(47, 34);
  c.moveTo(26, 55);
  c.lineTo(47, 34);
  c.lineTo(68, 55);
  c.stroke();
  c.fillStyle = roadBoard.rule;
  fitText(c, banglaPlace(name), 232, 44, 268, 36, 20, `700 {}px ${banglaStack}`);
  c.fillRect(110, 72, 244, 2);
  fitText(c, String(name).toUpperCase(), 232, 98, 268, 25, 14, `600 {}px ${latinSans}`);
  c.restore();
}

// step the size down until the words fit, rather than squeezing the letterforms.
function fitText(c, text, x, y, width, size, least, face) {
  let px = size;
  c.font = face.replace("{}", px);
  const wide = () => (c.measureText?.(text)?.width ?? 0) > width;
  while (px > least && wide()) c.font = face.replace("{}", --px);
  c.fillText(text, x, y, width);
}

// draw one road-life storefront strip label (384 wide, 40 tall at y=3).
export function drawStoreStrip(c, index) {
  const [bn, en, , fascia, ink] = shops[index % 4];
  c.save();
  c.fillStyle = fascia;
  c.fillRect(3, 3, 378, 40);
  c.fillStyle = palette.marigold;
  c.fillRect(3, 41, 378, 2);
  c.fillStyle = ink;
  c.textBaseline = "middle";
  c.textAlign = "center";
  c.font = `700 22px ${banglaStack}`;
  c.fillText(bn, 268, 24, 210);
  c.font = `600 15px ${latinSans}`;
  setSpacing(c, "2px");
  c.fillText(en, 96, 24, 170);
  setSpacing(c, "0px");
  c.restore();
}

function setSpacing(c, amount) {
  if ("letterSpacing" in c) c.letterSpacing = amount;
}

// bilingual fascia: latin wordmark left, a hairline, bangla right. 768×108.
function drawFascia(c, w, h, [bn, en, trade, fascia, ink]) {
  c.fillStyle = fascia;
  c.fillRect(0, 0, w, h);
  const sheen = c.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, "#ffffff14");
  sheen.addColorStop(0.55, "#ffffff00");
  sheen.addColorStop(1, "#0000002a");
  c.fillStyle = sheen;
  c.fillRect(0, 0, w, h);
  c.fillStyle = palette.marigold;
  c.fillRect(0, h - 6, w, 3);
  c.fillStyle = ink;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `600 40px ${latinSerif}`;
  setSpacing(c, "3px");
  c.fillText(en, 192, h * 0.42, 330);
  c.font = `600 15px ${latinSans}`;
  setSpacing(c, "5px");
  c.fillText(trade, 192, h * 0.78, 300);
  setSpacing(c, "0px");
  c.fillRect(383, 22, 2, h - 44);
  c.font = `700 52px ${banglaStack}`;
  c.fillText(bn, 576, h * 0.52, 330);
}

// the atlas fascia is only 60 px tall: bangla leads, latin and trade sit right.
function drawShallowFascia(c, w, h, [bn, en, trade, fascia, ink]) {
  c.fillStyle = fascia;
  c.fillRect(0, 0, w, h);
  const sheen = c.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, "#ffffff14");
  sheen.addColorStop(1, "#00000026");
  c.fillStyle = sheen;
  c.fillRect(0, 0, w, h);
  c.fillStyle = palette.marigold;
  c.fillRect(0, h - 4, w, 2);
  c.fillStyle = ink;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `700 36px ${banglaStack}`;
  c.fillText(bn, w * 0.3, h * 0.5, w * 0.52);
  c.fillRect(w * 0.6, 12, 2, h - 24);
  c.font = `600 22px ${latinSerif}`;
  setSpacing(c, "2px");
  c.fillText(en, w * 0.8, h * 0.4, w * 0.36);
  c.font = `600 10px ${latinSans}`;
  setSpacing(c, "4px");
  c.fillText(trade, w * 0.8, h * 0.76, w * 0.36);
  setSpacing(c, "0px");
}

// repaint the 68 px fascias of the shared 4×4 shopfront atlas with dhaka shops.
function dhakaFronts(base) {
  const canvas = base.image;
  const c = canvas.getContext("2d");
  for (let i = 0; i < 16; i++) {
    c.save();
    c.translate((i % 4) * 768, Math.floor(i / 4) * 320);
    c.fillStyle = "#090e12";
    c.fillRect(0, 0, 768, 68);
    if (i < shops.length) {
      c.translate(4, 4);
      c.beginPath();
      c.rect(0, 0, 760, 60);
      c.clip();
      drawShallowFascia(c, 760, 60, shops[i]);
    } else {
      c.fillStyle = [palette.petrol, "#5b4636", "#2e3436", palette.clay][i % 4];
      c.fillRect(4, 4, 760, 60);
      c.fillStyle = palette.marigold;
      c.fillRect(4, 58, 760, 3);
    }
    c.restore();
  }
  base.needsUpdate = true;
  return base;
}

export function shopfrontAtlas(make = canvasMap) {
  const base = dhakaFronts(shopfronts(make));
  fontReady.then((fresh) => fresh && dhakaFronts(base));
  return base;
}

// These blades are mounted on traffic lights in the detailed district.
// Keep unknown OSM names whole rather than guessing their translation.
const avenues = {
  "gulshan avenue": "গুলশান এভিনিউ",
  "gulshan north avenue": "গুলশান উত্তর এভিনিউ",
  "gulshan south avenue": "গুলশান দক্ষিণ এভিনিউ",
  "gulshan link road": "গুলশান লিংক রোড",
  "gulshan-badda link road": "গুলশান-বাড্ডা লিংক রোড",
  "bir uttam ak khandakar road": "বীর উত্তম এ কে খন্দকার সড়ক",
  "kamal ataturk avenue": "কামাল আতাতুর্ক এভিনিউ",
  "kemal ataturk avenue": "কামাল আতাতুর্ক এভিনিউ",
  "banani lake road": "বনানী লেক রোড",
  "airport road": "বিমানবন্দর সড়ক",
  "madani avenue": "মাদানী এভিনিউ",
  "pragati sarani": "প্রগতি সরণি",
  "progati sarani": "প্রগতি সরণি",
};
export function streetName(name) {
  const number = fold(name).match(/^(?:(gulshan|banani) )?road(?: no)?[ -]*(\d+)$/);
  if (!number) return avenues[fold(name)] ?? folded.get(fold(name));
  const area = number[1] ? folded.get(number[1]) + " " : "";
  return area + "রোড " + number[2].replace(/\d/g, d => "০১২৩৪৫৬৭৮৯"[d]);
}

function streetSign(name) {
  return signMap(552, 120, (c, w, h) => {
    const bn = streetName(name);
    c.fillStyle = palette.petrol;
    c.fillRect(0, 0, w, h);
    c.fillStyle = palette.marigold;
    c.fillRect(0, 0, 12, h);
    c.fillStyle = palette.cream;
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (bn) fitText(c, bn, 282, 37, 506, 47, 23, `700 {}px ${banglaStack}`);
    fitText(c, name, 282, bn ? 91 : 60, 510, bn ? 37 : 50, 18, `600 {}px ${banglaStack}`);
  });
}

export function citySigns(material) {
  material.plaster = { ...material.concrete, color: 0xe6d6b8, roughness: 0.9 };
  material.terracotta = { ...material.concrete, color: 0xb0603f, roughness: 0.86 };
  material.lakewater = { ...material.lake, color: 0x2f6a63 };
  material.frond = { color: 0x3f6a33, roughness: 0.76 };
  material.awning = { color: 0x0d5a5c, roughness: 0.7 };
  material.grille = { color: 0x2a3235, metalness: 0.5, roughness: 0.42 };
  shops.slice(0, 8).forEach((shop, i) => {
    const map = signMap(768, 108, (ctx, w, h) => drawFascia(ctx, w, h, shop));
    material["shop" + i] = { map, emissive: 0x5c4a33, emissiveIntensity: 0.9, emissiveMap: map };
  });
  // the shared shopfront atlas keeps its goods and glazing; every fascia becomes a dhaka shop.
  const fronts = shopfrontAtlas();
  material.shopfront = {
    map: fronts,
    emissiveMap: fronts,
    emissive: 0xfff1dc,
    emissiveIntensity: 0.5,
    metalness: 0.14,
    roughness: 0.29,
  };
  return streetSign;
}
