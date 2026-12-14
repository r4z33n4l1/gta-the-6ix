// lettering for dhaka's real shops and buildings. text only: every business,
// chain or not, gets the same plain category styling, never a logo, a house
// colour scheme or a slogan. names come from stores.json (openstreetmap and
// overture maps places); the bangla face is the bundled one from signs.js.
import { banglaStack } from "./signs.js";
const marigold = "#f4a923";

const latin = `"Helvetica Neue", Arial, sans-serif`;
const serif = `Georgia, "Times New Roman", serif`;

// [field, ink, accent, icon]. the order matches STYLES in stores/collect.py.
export const styles = {
  shop: ["#2e3a3f", "#f7eed8", marigold, "bag"],
  food: ["#7a3326", "#fff1d6", marigold, "plate"],
  cafe: ["#4a3326", "#f6e3c4", "#d9a35b", "cup"],
  sweets: ["#f1e3c6", "#5a2a1c", "#b5533a", "cake"],
  pharmacy: ["#f4f3ec", "#0f5a3a", "#14915a", "cross"],
  health: ["#eef3f6", "#163f63", "#2a6fb0", "h"],
  bank: ["#1d2f4a", "#f2ead6", "#c9a44c", "columns"],
  grocery: ["#24563b", "#fdf1cf", marigold, "basket"],
  garment: ["#4b2e3f", "#f6e7d0", "#d7a3b8", "hanger"],
  tech: ["#14262f", "#e6f2f4", "#3fb6c8", "bolt"],
  hotel: ["#3a2f4f", "#f3ead8", "#c9a44c", "bed"],
  school: ["#f3ecd9", "#1f3456", "#a5442f", "book"],
  worship: ["#e9f0e6", "#1f4a36", "#3f7a58", "dome"],
  office: ["#e9e6df", "#22292d", "#6d7b84", "door"],
  civic: ["#0d3d44", "#f7eed8", "#f4a923", "flag"],
  fuel: ["#f2f0e8", "#7a1f1a", "#d9472f", "pump"],
  mall: ["#10181a", "#f7eed8", marigold, "bag"],
  tower: ["#10181a", "#f2efe6", marigold, null],
};
export const styleNames = Object.keys(styles);

function setSpacing(c, amount) {
  if ("letterSpacing" in c) c.letterSpacing = amount;
}

// shrink until it fits, then let fillText squeeze the last few pixels.
function fit(c, text, x, y, width, size, least, face) {
  let px = size;
  c.font = face.replace("{}", px);
  while (px > least && (c.measureText?.(text)?.width ?? 0) > width) c.font = face.replace("{}", --px);
  c.fillText(text, x, y, width);
}

// simple pictograms drawn with paths, sized to a unit square at (x, y, s).
function icon(c, kind, x, y, s, ink, accent) {
  c.save();
  c.translate(x, y);
  c.scale(s / 100, s / 100);
  c.fillStyle = accent;
  c.strokeStyle = accent;
  c.lineWidth = 9;
  c.lineCap = "round";
  c.lineJoin = "round";
  const line = (...points) => {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.stroke();
  };
  switch (kind) {
    case "cross":
      c.fillRect(36, 12, 28, 76);
      c.fillRect(12, 36, 76, 28);
      break;
    case "h":
      c.fillRect(12, 12, 76, 76);
      c.fillStyle = "#ffffff";
      c.fillRect(30, 26, 12, 48);
      c.fillRect(58, 26, 12, 48);
      c.fillRect(30, 44, 40, 12);
      break;
    case "columns":
      c.beginPath();
      c.moveTo(10, 32);
      c.lineTo(50, 10);
      c.lineTo(90, 32);
      c.fill();
      for (const cx of [20, 40, 60, 74]) c.fillRect(cx, 38, 8, 40);
      c.fillRect(10, 80, 80, 9);
      break;
    case "plate":
      c.beginPath();
      c.arc(52, 52, 30, 0, Math.PI * 2);
      c.stroke();
      line(14, 18, 14, 86);
      line(88, 18, 88, 86);
      break;
    case "cup":
      c.fillRect(18, 34, 50, 44);
      c.beginPath();
      c.arc(70, 54, 12, -Math.PI / 2, Math.PI / 2);
      c.stroke();
      line(28, 12, 30, 26);
      line(46, 12, 48, 26);
      break;
    case "cake":
      c.fillRect(16, 48, 68, 36);
      c.fillRect(26, 30, 48, 18);
      line(50, 12, 50, 26);
      break;
    case "basket":
      c.beginPath();
      c.moveTo(10, 40);
      c.lineTo(90, 40);
      c.lineTo(78, 86);
      c.lineTo(22, 86);
      c.fill();
      line(30, 40, 46, 14);
      line(70, 40, 54, 14);
      break;
    case "hanger":
      line(50, 14, 50, 30);
      line(50, 30, 12, 70, 88, 70, 50, 30);
      line(12, 84, 88, 84);
      break;
    case "bolt":
      c.beginPath();
      c.moveTo(58, 8);
      c.lineTo(24, 56);
      c.lineTo(48, 56);
      c.lineTo(40, 92);
      c.lineTo(78, 40);
      c.lineTo(54, 40);
      c.fill();
      break;
    case "bed":
      c.fillRect(10, 52, 80, 18);
      c.fillRect(10, 30, 10, 54);
      c.fillRect(80, 60, 10, 24);
      c.fillRect(24, 38, 22, 14);
      break;
    case "book":
      c.beginPath();
      c.moveTo(50, 26);
      c.lineTo(12, 16);
      c.lineTo(12, 80);
      c.lineTo(50, 90);
      c.lineTo(88, 80);
      c.lineTo(88, 16);
      c.closePath();
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = 4;
      line(50, 28, 50, 88);
      break;
    case "dome":
      c.beginPath();
      c.arc(50, 62, 30, Math.PI, 0);
      c.fill();
      c.fillRect(20, 62, 60, 26);
      line(50, 10, 50, 30);
      break;
    case "door":
      c.fillRect(26, 12, 48, 78);
      c.fillStyle = ink;
      c.fillRect(60, 50, 6, 6);
      break;
    case "flag":
      line(20, 10, 20, 92);
      c.fillRect(24, 14, 58, 36);
      break;
    case "pump":
      c.fillRect(16, 20, 44, 70);
      line(60, 34, 82, 46, 82, 76);
      c.fillStyle = "#ffffff";
      c.fillRect(24, 28, 28, 18);
      break;
    default:
      c.beginPath();
      c.moveTo(18, 36);
      c.lineTo(82, 36);
      c.lineTo(76, 88);
      c.lineTo(24, 88);
      c.fill();
      c.beginPath();
      c.arc(50, 36, 16, Math.PI, 0);
      c.stroke();
  }
  c.restore();
}

// a shop fascia filling (0, 0, w, h): field, accent rule, pictogram, then the
// english name over the bangla one where both are mapped.
export function drawFascia(c, w, h, en, bn, style) {
  const [field, ink, accent, kind] = styles[style] ?? styles.shop;
  c.save();
  c.fillStyle = field;
  c.fillRect(0, 0, w, h);
  const sheen = c.createLinearGradient(0, 0, 0, h);
  sheen.addColorStop(0, "#ffffff18");
  sheen.addColorStop(0.5, "#ffffff00");
  sheen.addColorStop(1, "#00000030");
  c.fillStyle = sheen;
  c.fillRect(0, 0, w, h);
  c.fillStyle = accent;
  c.fillRect(0, h - Math.max(3, h * 0.07), w, Math.max(2, h * 0.04));
  let left = h * 0.12;
  if (kind) {
    const s = h * 0.7;
    icon(c, kind, left, (h - s) / 2 - h * 0.02, s, ink, accent);
    left += s + h * 0.14;
  }
  const right = w - h * 0.14;
  const width = right - left;
  const x = left + width / 2;
  c.fillStyle = ink;
  c.textAlign = "center";
  c.textBaseline = "middle";
  if (en && bn) {
    setSpacing(c, "1px");
    fit(c, en, x, h * 0.32, width, Math.round(h * 0.4), 8, `700 {}px ${latin}`);
    setSpacing(c, "0px");
    fit(c, bn, x, h * 0.72, width, Math.round(h * 0.34), 8, `700 {}px ${banglaStack}`);
  } else if (bn) {
    fit(c, bn, x, h * 0.52, width, Math.round(h * 0.56), 8, `700 {}px ${banglaStack}`);
  } else {
    setSpacing(c, "1px");
    fit(c, en, x, h * 0.48, width, Math.round(h * 0.52), 8, `700 {}px ${style === "tower" || style === "mall" ? serif : latin}`);
    setSpacing(c, "0px");
  }
  c.restore();
}

// rooftop lettering: free-standing letters on a transparent ground, outlined
// so they read against sky and haze. bangla, where mapped, sits underneath.
export function drawRoof(c, w, h, en, bn) {
  c.save();
  c.clearRect(0, 0, w, h);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.strokeStyle = "#141a1c";
  c.fillStyle = "#f6f1e4";
  const both = en && bn;
  const draw = (text, y, size, face) => {
    let px = size;
    c.font = face.replace("{}", px);
    while (px > 8 && (c.measureText?.(text)?.width ?? 0) > w * 0.96) c.font = face.replace("{}", --px);
    c.lineWidth = Math.max(2, px * 0.14);
    c.strokeText(text, w / 2, y, w * 0.98);
    c.fillText(text, w / 2, y, w * 0.98);
  };
  setSpacing(c, "2px");
  if (en) draw(en.toUpperCase(), both ? h * 0.36 : h * 0.52, Math.round(h * (both ? 0.52 : 0.8)), `700 {}px ${latin}`);
  setSpacing(c, "0px");
  if (bn) draw(bn, both ? h * 0.8 : h * 0.52, Math.round(h * (both ? 0.32 : 0.7)), `700 {}px ${banglaStack}`);
  c.restore();
}
