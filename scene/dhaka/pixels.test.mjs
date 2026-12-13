import { expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { blankReasons, decodePng, difference, measure } from "./pixels.mjs";

// a minimal encoder so the decoder sees every row filter. crc is not checked.
function encode(width, height, paint, filters = [0, 1, 2, 3, 4]) {
  const rows = [];
  let previous = new Uint8Array(width * 3);
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(width * 3);
    for (let x = 0; x < width; x++) row.set(paint(x, y), x * 3);
    const filter = filters[y % filters.length];
    const out = new Uint8Array(row.length + 1);
    out[0] = filter;
    for (let i = 0; i < row.length; i++) {
      const a = i >= 3 ? row[i - 3] : 0,
        b = previous[i],
        c = i >= 3 ? previous[i - 3] : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter];
      out[i + 1] = (row[i] - predictor) & 255;
    }
    rows.push(out);
    previous = row;
  }
  const chunk = (name, body) => {
    const head = new Uint8Array(8 + body.length + 4);
    new DataView(head.buffer).setUint32(0, body.length);
    head.set([...name].map((c) => c.charCodeAt(0)), 4);
    head.set(body, 8);
    return head;
  };
  const header = new Uint8Array(13);
  new DataView(header.buffer).setUint32(0, width);
  new DataView(header.buffer).setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(rows.reduce((n, r) => n + r.length, 0));
  rows.reduce((at, r) => (raw.set(r, at), at + r.length), 0);
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (png.set(p, at), at + p.length), 0);
  return png;
}

const street = (x, y) => [
  (x * 37 + y * 11) % 256,
  (x * 5 + ((y * y) >> 3)) % 256,
  ((x ^ y) * 13) % 256,
];

test("decodes every row filter back to the painted pixels", () => {
  const image = decodePng(encode(23, 17, street));
  expect([image.width, image.height]).toEqual([23, 17]);
  for (const [x, y] of [
    [0, 0],
    [22, 16],
    [7, 5],
    [12, 9],
  ])
    expect([...image.pixels.subarray((y * 23 + x) * 4, (y * 23 + x) * 4 + 4)]).toEqual([...street(x, y), 255]);
});

test("a single colour, black or white region is blank", () => {
  for (const colour of [
    [0, 0, 0],
    [255, 255, 255],
    [91, 140, 201],
  ]) {
    const stats = measure(decodePng(encode(64, 48, () => colour)));
    expect(blankReasons(stats).length).toBeGreaterThan(0);
  }
});

test("a sky gradient alone is still blank", () => {
  const stats = measure(decodePng(encode(64, 48, (_, y) => [120 + (y >> 3), 170 + (y >> 3), 230])));
  expect(blankReasons(stats).length).toBeGreaterThan(0);
});

test("a detailed scene passes, including its centre", () => {
  const image = decodePng(encode(96, 64, street));
  expect(blankReasons(measure(image))).toEqual([]);
  expect(blankReasons(measure(image, { x: 32, y: 21, width: 32, height: 22 }))).toEqual([]);
});

test("a blank centre fails even when the edges are detailed", () => {
  const image = decodePng(
    encode(96, 64, (x, y) => (x > 28 && x < 68 && y > 18 && y < 46 ? [0, 0, 0] : street(x, y))),
  );
  expect(blankReasons(measure(image))).toEqual([]);
  expect(blankReasons(measure(image, { x: 32, y: 21, width: 32, height: 22 })).length).toBeGreaterThan(0);
});

test("difference counts changed pixels", () => {
  const a = decodePng(encode(40, 40, street));
  const b = decodePng(encode(40, 40, (x, y) => (x < 20 ? street(x, y) : [0, 0, 0])));
  expect(difference(a, a)).toBe(0);
  expect(difference(a, b)).toBeGreaterThan(0.3);
});
