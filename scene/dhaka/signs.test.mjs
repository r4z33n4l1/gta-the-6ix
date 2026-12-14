import { afterAll, expect, test } from "bun:test";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// signs.js runs flat in deck/ beside surfaces.js and shopfronts.js. stage it with
// recording canvases so the test sees every glyph and font it would draw.
const here = import.meta.dir;
const stage = await mkdtemp(join(tmpdir(), "dhaka-signs-"));
afterAll(() => rm(stage, { recursive: true, force: true }));
await copyFile(join(here, "signs.js"), join(stage, "signs.js"));
const recorder = `
export const drawn = [];
function context(canvas) {
  const state = { font: "", fillStyle: "" };
  return new Proxy(state, {
    get(target, key) {
      if (key === "canvas") return canvas;
      if (key === "fillText") return (text, x, y, width) => drawn.push({ text, font: target.font, fill: target.fillStyle, x, y, width });
      if (key in target) return target[key];
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
}
export function canvasMap(width, height, draw) {
  const image = { width, height };
  const ctx = context(image);
  image.getContext = () => ctx;
  draw(ctx, width, height);
  return { image, needsUpdate: false };
}
export function shopfronts(make) { return make(3072, 1280, () => {}); }
`;
await writeFile(join(stage, "surfaces.js"), recorder);
await writeFile(join(stage, "shopfronts.js"), `export { shopfronts } from "./surfaces.js";`);
const signs = await import(join(stage, "signs.js"));
const { drawn } = await import(join(stage, "surfaces.js"));

const bengali = /^[ঀ-৿।॥‌‍ ]+$/;
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("every shop pairs bangla with latin and reads at AA contrast", () => {
  expect(signs.shops.length).toBeGreaterThanOrEqual(8);
  for (const [bn, en, trade, fascia, ink] of signs.shops) {
    expect(bn).toMatch(bengali);
    expect(en).toMatch(/^[A-Z +]+$/);
    expect(trade).toMatch(/^[A-Z +]+$/);
    expect(contrast(fascia, ink)).toBeGreaterThanOrEqual(4.5);
  }
  expect(new Set(signs.shops.map((s) => s[1])).size).toBe(signs.shops.length);
});

test("destination boards and the palette clear AAA contrast", () => {
  const { field, rule, arrow } = signs.roadBoard;
  expect(contrast(field, rule)).toBeGreaterThanOrEqual(7);
  expect(contrast(arrow, signs.palette.petrolDeep)).toBeGreaterThanOrEqual(7);
  expect(contrast(signs.palette.cream, signs.palette.petrolDeep)).toBeGreaterThanOrEqual(7);
});

test("place names are bangla and fold english spellings", () => {
  for (const bn of Object.values(signs.placeNames)) expect(bn).toMatch(bengali);
  expect(signs.banglaPlace("Gulshan 1 Circle")).toBe("গুলশান ১ গোলচত্বর");
  expect(signs.banglaPlace("  banani   road 11 ")).toBe("বনানী রোড ১১");
  expect(signs.banglaPlace("Somewhere Else")).toBe("ঢাকা");
  expect(signs.roadStores).toHaveLength(4);
  for (const label of signs.roadStores) expect(label).toMatch(/^[A-Z ]+ {3}• {3}[ঀ-৿ ]+$/);
});

test("citySigns fills the model's sign slots with bundled bangla type", async () => {
  drawn.length = 0;
  const material = { concrete: { color: 1 }, lake: { color: 2 } };
  signs.citySigns(material);
  for (let i = 0; i < 8; i++) expect(material["shop" + i].map.image.width).toBe(768);
  expect(material.shopfront.map.image.width).toBe(3072);
  const bangla = drawn.filter((d) => /[ঀ-৿]/.test(d.text));
  expect(bangla.length).toBeGreaterThanOrEqual(signs.shops.length + 8);
  for (const d of bangla) expect(d.font).toContain('"Dhaka Bangla"');
  // headless bun has no FontFace: signs draw once and never wait.
  expect(await signs.fontReady).toBe(false);
});

test("place boards draw bangla over english", () => {
  drawn.length = 0;
  const ctx = new Proxy(
    { font: "" },
    {
      get: (t, k) =>
        k === "fillText" ? (text, x, y) => drawn.push({ text, y, font: t.font }) : k in t ? t[k] : () => {},
      set: (t, k, v) => ((t[k] = v), true),
    },
  );
  signs.drawPlaceBoard(ctx, "Motijheel");
  expect(drawn.map((d) => d.text)).toEqual(["মতিঝিল", "MOTIJHEEL"]);
  expect(drawn[0].y).toBeLessThan(drawn[1].y);
});

test("the bangla face ships locally under the OFL", async () => {
  for (const weight of [600, 700]) {
    const bytes = new Uint8Array(await Bun.file(join(here, `deck/dhaka-bangla-${weight}.woff2`)).arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("wOF2");
    expect(bytes.length).toBeLessThan(80_000);
  }
  const license = await readFile(join(here, "deck/dhaka-bangla-OFL.txt"), "utf8");
  expect(license).toContain("SIL Open Font License, Version 1.1");
  expect(license).toContain("Noto Project Authors");
});

test("dhaka.css stays local, themed and accessible", async () => {
  const css = await readFile(join(here, "deck/dhaka.css"), "utf8");
  expect(css).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
  expect(css).not.toMatch(/@import/);
  for (const [, file] of css.matchAll(/url\("([^"]+)"\)/g)) expect(await Bun.file(join(here, "deck", file)).exists()).toBe(true);
  for (const token of ["--dhaka-petrol", "--dhaka-cream", "--dhaka-marigold", "--glass", "--rim"]) expect(css).toContain(token + ":");
  expect(css).toContain("prefers-reduced-motion");
  expect(css).toContain("forced-colors");
  expect(css).toContain(":focus-visible");
  expect(css).toMatch(/\.pause-skyline\s*{\s*display: none;/);
  expect(css).not.toMatch(/6ix|toronto/i);
});

test("road-life defers to the city's own boards when it names places", async () => {
  const source = await readFile(join(here, "../editions/world/road-life.js"), "utf8");
  expect(source).toContain('import * as signage from "./signs.js"');
  expect(source).toContain("local.drawPlaceBoard(c, name)");
  expect(source).toContain("local.drawStoreStrip(c, i)");
});

// a small dom: enough for setupHud to find the credit link and rewrap it.
function element(tag, doc) {
  const node = {
    tagName: tag.toUpperCase(),
    children: [],
    parentNode: null,
    dataset: {},
    attributes: {},
    className: "",
    lang: "",
    ownerDocument: doc,
    _text: "",
    get textContent() {
      return this._text + this.children.map((c) => c.textContent).join("");
    },
    set textContent(value) {
      this._text = value;
      this.children = [];
    },
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
    getAttribute(k) {
      return this.attributes[k];
    },
    append(...nodes) {
      for (const n of nodes) {
        n.parentNode?.children.splice(n.parentNode.children.indexOf(n), 1);
        n.parentNode = this;
        this.children.push(n);
      }
    },
    before(n) {
      const list = this.parentNode.children;
      n.parentNode = this.parentNode;
      list.splice(list.indexOf(this), 0, n);
    },
    replaceWith(n) {
      const list = this.parentNode.children;
      n.parentNode?.children.splice(n.parentNode.children.indexOf(n), 1);
      list.splice(list.indexOf(this), 1, n);
      n.parentNode = this.parentNode;
      this.parentNode = null;
    },
    *walk() {
      for (const c of this.children) {
        yield c;
        yield* c.walk();
      }
    },
    querySelector(selector) {
      const href = selector.match(/href="([^"]+)"/)?.[1];
      const direct = selector.startsWith(".road-view >");
      for (const n of this.walk())
        if (n.tagName === "A" && n.attributes.href === href && (!direct || n.parentNode.className === "road-view")) return n;
      return null;
    },
  };
  return node;
}

test("setupHud names the district and keeps the osm credit whole", async () => {
  const { setupHud, district, credit } = await import(join(here, "deck/hud.js"));
  const doc = { createElement: (tag) => element(tag, doc) };
  const world = element("div", doc);
  const view = element("div", doc);
  view.className = "road-view";
  const link = element("a", doc);
  link.setAttribute("href", "https://www.openstreetmap.org/copyright");
  link.textContent = credit;
  world.append(view);
  view.append(element("canvas", doc), link);
  const undo = setupHud(world);
  expect(world.dataset.edition).toBe("dhaka");
  const line = link.parentNode;
  expect(line.className).toBe("dhaka-credit");
  expect(line.parentNode).toBe(view);
  expect(link.textContent).toBe("© OpenStreetMap contributors");
  const text = line.textContent;
  // the open buildings heights are credited beside the map data.
  expect(text).toContain("Google Open Buildings");
  for (const part of [district.from.en, district.to.en, district.from.bn, district.to.bn]) expect(text).toContain(part);
  expect(district.from.en).toBe("Gulshan 1 Circle");
  expect(district.to.en).toBe("Banani Road 11");
  // shop names from overture maps are credited beside osm, without a second link.
  expect(text).toContain("Places: Overture Maps");
  // the osm link comes first; the only other link is the building-data credit.
  const links = line.children.filter((child) => child.tagName?.toLowerCase() === "a");
  expect(links[0]).toBe(link);
  expect(links.slice(1).map((a) => a.className)).toEqual(["dhaka-heights"]);
  undo();
  expect(link.parentNode).toBe(view);
  expect(world.dataset.edition).toBeUndefined();
});

test("signal blades use the full mapped name and Bengali when known", () => {
  const paint = signs.citySigns({});
  for (const [name, bn] of [["Banani Road 11", "বনানী রোড ১১"], ["Road No. 27", "রোড ২৭"], ["Gulshan Avenue", "গুলশান এভিনিউ"]]) {
    drawn.length = 0;
    paint(name);
    expect(drawn.map(glyph => glyph.text)).toEqual([bn, name]);
  }
  drawn.length = 0;
  paint("Unnamed Lane");
  expect(drawn.map(glyph => glyph.text)).toEqual(["Unnamed Lane"]);
});
