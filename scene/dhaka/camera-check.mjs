// the chase camera keeps its distance behind the car: at the default spawn and
// several ?start= points, at rest and along a short drive, the camera's level
// distance to the player car stays in its normal range instead of pulling in on
// street furniture (poles, trees, rails, median spines).
//
//   bun scene/dhaka/camera-check.mjs <url> [--out dir] [--min 4]
//
// one browser, one context per start, closed at the end. needs .exact/checkout.
import { chromium } from "../../.exact/checkout/node_modules/playwright-core/index.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const out = resolve(flag("--out", "artifacts/dhaka/camera"));
// the chase arm is about 6-7 m on a car; a pull-in onto the roof is under 2 m.
const MIN = Number(flag("--min", "4"));
const url = args[0] || "http://127.0.0.1:8815/";
const STARTS = [null, "gulshan-2-circle", "banani-11", "gulshan-avenue", "kemal-ataturk", "kawran-bazar"];
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ["--use-angle=metal"], timeout: 120000 });
const report = { url, min: MIN, starts: {}, failures: [] };
try {
  for (const start of STARTS) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.addInitScript(() => localStorage.setItem("dhaka-drive/v1/clock", JSON.stringify({ mode: "fixed", hour: 16.5 })));
    const page = await context.newPage();
    page.setDefaultTimeout(180000);
    const query = ["debug", start && "start=" + start].filter(Boolean).join("&");
    await page.goto(url + (url.includes("?") ? "&" : "?") + query);
    await page.locator(".road-view .loading").waitFor({ state: "detached" });
    await page.getByTestId("world").focus();
    await page.waitForTimeout(5000);
    const distance = () =>
      page.evaluate(() => {
        const { scene, camera, T } = globalThis.cityDebug;
        const car = scene.getObjectByName("player-car");
        if (!car) return null;
        const p = new T.Vector3();
        car.getWorldPosition(p);
        return Math.hypot(camera.position.x - p.x, camera.position.z - p.z);
      });
    const rest = await distance();
    const drive = [];
    await page.keyboard.down("w");
    for (let i = 0; i < 16; i++) {
      await page.waitForTimeout(250);
      drive.push(await distance());
    }
    await page.keyboard.up("w");
    const name = start ?? "spawn";
    await page.screenshot({ path: join(out, `camera-${name}.png`) });
    // the default spawn opens on the intro view, the camera at the car, until it moves:
    // measure it from a second into the drive. a ?start= point opens in the chase view.
    const all = (start ? [rest, ...drive] : drive.slice(4)).filter((d) => d != null);
    const low = Math.min(...all);
    report.starts[name] = { rest: +rest?.toFixed(2), min: +low.toFixed(2), max: +Math.max(...all).toFixed(2) };
    console.log(name, JSON.stringify(report.starts[name]));
    if (!all.length || low < MIN) report.failures.push(`${name}: the camera came within ${low.toFixed(2)} m of the car`);
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(join(out, "camera.json"), JSON.stringify(report, null, 1));
if (report.failures.length) {
  console.error(report.failures.join("\n"));
  process.exit(1);
}
console.log("Dhaka chase camera kept its distance at every start and along each drive.");
