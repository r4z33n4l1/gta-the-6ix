// decode the png screenshots playwright writes and measure whether a region
// holds a rendered scene. no image dependency: 8-bit, non-interlaced png only.
import { inflateSync } from "node:zlib";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

export function decodePng(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  SIGNATURE.forEach((b, i) => {
    if (data[i] !== b) throw Error("not a png");
  });
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 8,
    width,
    height,
    depth,
    type,
    interlace;
  const chunks = [];
  while (offset < data.length) {
    const length = view.getUint32(offset);
    const name = String.fromCharCode(...data.subarray(offset + 4, offset + 8));
    const body = data.subarray(offset + 8, offset + 8 + length);
    if (name === "IHDR") {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      [depth, type, , , interlace] = body.subarray(8, 13);
    } else if (name === "IDAT") chunks.push(body);
    else if (name === "IEND") break;
    offset += 12 + length;
  }
  const channels = CHANNELS[type];
  if (depth !== 8 || !channels || interlace !== 0)
    throw Error(`unsupported png: depth ${depth}, colour type ${type}, interlace ${interlace}`);
  const packed = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((at, c) => (packed.set(c, at), at + c.length), 0);
  const raw = inflateSync(packed);
  const stride = width * channels;
  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = previous[i];
      const c = i >= channels ? previous[i - channels] : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw Error("bad png filter " + filter);
      row[i] = (line[i] + predictor) & 255;
    }
    for (let x = 0; x < width; x++) {
      const from = x * channels,
        to = (y * width + x) * 4;
      if (channels >= 3) pixels.set(row.subarray(from, from + 3), to);
      else pixels[to] = pixels[to + 1] = pixels[to + 2] = row[from];
      pixels[to + 3] = channels === 4 ? row[from + 3] : channels === 2 ? row[from + 1] : 255;
    }
    previous = row;
  }
  return { width, height, pixels };
}

// statistics for a rectangle of the image, in image pixels.
export function measure(image, { x = 0, y = 0, width = image.width, height = image.height } = {}) {
  x = Math.max(0, Math.floor(x));
  y = Math.max(0, Math.floor(y));
  width = Math.min(image.width - x, Math.floor(width));
  height = Math.min(image.height - y, Math.floor(height));
  if (width <= 0 || height <= 0) throw Error("empty region");
  const buckets = new Map();
  let sum = 0,
    squares = 0,
    edges = 0;
  for (let row = y; row < y + height; row++) {
    for (let col = x; col < x + width; col++) {
      const i = (row * image.width + col) * 4;
      const [r, g, b] = image.pixels.subarray(i, i + 3);
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += luma;
      squares += luma * luma;
      // 4-bit buckets ignore jpeg-like noise and dithering.
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      buckets.set(key, (buckets.get(key) || 0) + 1);
      if (col + 1 < x + width) {
        const j = i + 4;
        if (Math.abs(r - image.pixels[j]) + Math.abs(g - image.pixels[j + 1]) + Math.abs(b - image.pixels[j + 2]) > 24)
          edges++;
      }
    }
  }
  const count = width * height;
  const mean = sum / count;
  const dominant = Math.max(...buckets.values()) / count;
  return {
    region: { x, y, width, height },
    mean: +mean.toFixed(2),
    deviation: +Math.sqrt(Math.max(0, squares / count - mean * mean)).toFixed(2),
    colours: buckets.size,
    dominant: +dominant.toFixed(4),
    edges: +(edges / count).toFixed(4),
  };
}

// a rendered street scene has many colours, contrast and edges. a blank,
// cleared or single-colour canvas fails every one of these.
export const BLANK_LIMITS = { colours: 24, deviation: 6, dominant: 0.9, edges: 0.004, mean: [4, 251] };
export function blankReasons(stats, limits = BLANK_LIMITS) {
  const reasons = [];
  if (stats.colours < limits.colours) reasons.push(`only ${stats.colours} colours`);
  if (stats.deviation < limits.deviation) reasons.push(`luma deviation ${stats.deviation}`);
  if (stats.dominant > limits.dominant) reasons.push(`one colour covers ${Math.round(stats.dominant * 100)}%`);
  if (stats.edges < limits.edges) reasons.push(`edge density ${stats.edges}`);
  if (stats.mean < limits.mean[0] || stats.mean > limits.mean[1]) reasons.push(`mean luma ${stats.mean}`);
  return reasons;
}

// the share of sampled pixels that changed between two equal-size images.
export function difference(a, b, region) {
  const { x, y, width, height } = measure(a, region).region;
  let changed = 0,
    total = 0;
  for (let row = y; row < y + height; row += 2) {
    for (let col = x; col < x + width; col += 2) {
      const i = (row * a.width + col) * 4;
      const delta =
        Math.abs(a.pixels[i] - b.pixels[i]) +
        Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) +
        Math.abs(a.pixels[i + 2] - b.pixels[i + 2]);
      if (delta > 30) changed++;
      total++;
    }
  }
  return +(changed / total).toFixed(4);
}
