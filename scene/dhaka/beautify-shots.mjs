// the same six views of dhaka in one browser run, for before and after sheets:
// gulshan 2 circle, banani road 11, gulshan avenue, hatirjheel at golden hour,
// kawran bazar (outside the old detailed core) and a night street.
//
//   bun scene/dhaka/beautify-shots.mjs <url> --out <dir> [--label before]
//
// each view is a ?start= link from location.js with the clock fixed
// (dhaka-drive/v1/clock), the same camera and a fixed wait. one browser, one
// context per view, closed at the end. needs .exact/checkout.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const out = resolve(flag("--out", "artifacts/dhaka/beautify"));
const label = flag("--label", "shot");
const url = args[0] || "http://127.0.0.1:8818/";
export const VIEWS = [
  ["gulshan-2", "gulshan-2-circle", 16.5],
  ["banani-11", "banani-11", 16.5],
  ["gulshan-avenue", "gulshan-avenue", 16.5],
  ["hatirjheel-golden", "gulshan-link-bridge", 18.1],
  ["kawran-bazar", "kawran-bazar", 16.5],
  ["night-street", "kemal-ataturk", 20.5],
];
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  args: ["--use-angle=metal", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  timeout: 120000,
});
const report = { url, label, views: {} };
try {
  for (const [name, start, hour] of VIEWS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript((h) => {
      localStorage.setItem("dhaka-drive/v1/clock", JSON.stringify({ mode: "fixed", hour: h }));
    }, hour);
    const page = await context.newPage();
    page.setDefaultTimeout(180000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e.message || e)));
    const t0 = Date.now();
    await page.goto(url + (url.includes("?") ? "&" : "?") + "start=" + start);
    await page.locator(".road-view .loading").waitFor({ state: "detached" });
    const ready = Date.now() - t0;
    // detail tiles build in idle slices: give them time, then hold the frame.
    await page.waitForTimeout(9000);
    const path = join(out, `${label}-${name}.png`);
    await page.screenshot({ path });
    report.views[name] = { start, hour, ready, errors };
    console.log(name, start, hour, "ready", ready, "ms", errors.length ? errors : "");
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(join(out, `${label}.json`), JSON.stringify(report, null, 1));
