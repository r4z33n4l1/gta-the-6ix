// screenshots of the real store signs on four shopping streets, against a
// served web build (for example the one `gh run download` fetches from CI):
//
//   EXACT=/path/to/expo-exact bun "$EXACT/host/web/serve.mjs" web-dist --port 8815 --loopback &
//   EXACT=/path/to/expo-exact bun scene/dhaka/stores/shots.mjs [http://127.0.0.1:8815/]
//
// writes artifacts/dhaka/stores/<street>-<hour>.png and prints the frame rate.
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const exact = resolve(process.env.EXACT || join(import.meta.dir, "../../../.exact/checkout"));
const { chromium } = await import(join(exact, "node_modules/playwright-core/index.mjs"));
const url = process.argv[2] || "http://127.0.0.1:8815/";
const out = resolve(import.meta.dir, "../../../artifacts/dhaka/stores");
await mkdir(out, { recursive: true });
const streets = (process.env.STREETS || "gulshan-avenue,banani-11,kemal-ataturk,gulshan-2-circle,kawran-bazar").split(",");
const hours = (process.env.HOURS || "16,19").split(",").map(Number);

const browser = await chromium.launch({ headless: true, args: ["--use-angle=metal"], timeout: 120000 });
try {
  for (const street of streets)
    for (const hour of hours) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      await context.addInitScript((hour) => {
        localStorage.setItem("dhaka-drive/v1/clock", JSON.stringify({ mode: "fixed", hour }));
        localStorage.setItem("dhaka-drive/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
      }, hour);
      await context.route("**/*", (r) => {
        const u = new URL(r.request().url());
        return ["data:", "blob:"].includes(u.protocol) || u.origin === new URL(url).origin ? r.continue() : r.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(url + "?start=" + street);
      await page.locator(".road-view > canvas").first().waitFor();
      await page.locator(".road-view .loading").waitFor({ state: "detached" });
      await page.getByTestId("world").focus();
      await page.waitForTimeout(14000);
      const fps = await page.evaluate(
        () =>
          new Promise((done) => {
            let n = 0;
            const t0 = performance.now();
            const f = () => {
              n++;
              performance.now() - t0 < 3000 ? requestAnimationFrame(f) : done(Math.round(n / 3));
            };
            requestAnimationFrame(f);
          }),
      );
      const nearby = await page.locator(".dhaka-nearby").textContent().catch(() => "");
      await page.screenshot({ path: join(out, `${street}-${hour}.png`) });
      console.log(street, hour, "fps", fps, "|", nearby, errors.length ? "| errors: " + errors.join("; ") : "");
      await context.close();
    }
} finally {
  await browser.close();
}
