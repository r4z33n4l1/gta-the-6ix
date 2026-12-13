// Record the GTA: The Dhaka trailer from the game itself and cut it with ffmpeg.
// It drives a fixed script in headless Chromium and captures the page with the
// DevTools screencast, which is sharper than Playwright's 1 Mbit/s recordVideo.
// Captions and fades are page overlays burned in during capture. Title cards are
// rendered from HTML. ffmpeg then only needs the concat demuxer, scale, libx264
// and aac, so a minimal build works. The script writes these files, by default to
// target/dhaka-trailer/ (ignored by git):
//   trailer.mp4     about 55 s, 1920x1080, H.264, 30 fps, silent AAC track
//   hero-loop.mp4   8 s, 1280x720, H.264, no audio, no captions, for the landing hero
//   poster.jpg      1920x1080 frame from the hero take
//   report.json     timings, chosen atlas pins, blocked requests and page errors
//
// Serve a Dhaka build first, either the staged site or the local game:
//   bun scene/dhaka/site/stage.mjs --no-trailer && bun scene/dhaka/site/preview.mjs
//   bun scene/dhaka/site/trailer.mjs http://127.0.0.1:8817/play/
// Options: --out <dir>, --size 1920x1080, --label "<text for the end card>", --keep-frames,
//   --slow <k> (default 4): the game clock runs k times slower while a take is captured, and
//   the frames play back k times faster, so a busy machine still gives smooth video.
// Needs Playwright from the Exact checkout (EXACT or .exact/checkout) and ffmpeg (FFMPEG overrides).
import { copyFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

const here = import.meta.dir;
const REPO = resolve(here, "../../..");
const KEY = "dhaka-drive";
const FPS = 30;
const FADE = 0.4; // seconds, in and out of every take

// The cut, in order. `take` names a recorded take; `card` a rendered still.
export const SHOTS = [
  { card: "title", seconds: 4 },
  { take: "spawn", caption: ["Bangla and English signs", "বাংলা ও ইংরেজি সাইনবোর্ড"] },
  { take: "gulshan", caption: ["Gulshan Avenue", "গুলশান এভিনিউ"] },
  { take: "monsoon", caption: ["Monsoon", "বর্ষা"] },
  { take: "aerial", caption: ["Dhaka from the air", "আকাশ থেকে ঢাকা"] },
  { take: "hatirjheel", caption: ["Hatirjheel at dusk", "সন্ধ্যার হাতিরঝিল"] },
  { card: "end", seconds: 5 },
];

// Each take loads the game fresh with its own clock, then runs `act`. Only the
// part between `start()` and `stop()` is kept. Durations are in game time.
export const TAKES = {
  spawn: { hour: 17.25, act: async (g) => { await g.start(); await g.wait(3000); await g.stop(); } },
  gulshan: {
    hour: 17.25,
    act: async (g) => {
      await g.camera();
      await g.start();
      await g.hold(["w"], 9000);
      await g.stop();
    },
  },
  monsoon: {
    hour: 17.6,
    act: async (g) => {
      await g.camera();
      await g.start();
      await g.page.locator(".daylight").click();
      await g.wait(700);
      await g.page.getByRole("button", { name: "Monsoon", exact: true }).click();
      await g.wait(900);
      await g.page.locator(".daylight").click();
      await g.hold(["w"], 6000);
      g.note.monsoon = await g.page.locator(".road-view").getAttribute("data-monsoon");
      await g.stop();
    },
  },
  // "Fly over" from the atlas pin for the National Parliament House. At cruise height
  // the building itself is not framed, so the caption names the city, not the landmark.
  aerial: {
    hour: 16.75,
    act: async (g) => {
      g.note.pin = await g.pick(/Jatiya Sangsad|Parliament/);
      await g.start();
      await g.wait(2200);
      await g.page.locator('[data-do="cruise"]').click();
      await g.wait(7500);
      await g.stop();
    },
  },
  hatirjheel: {
    hour: 18.4,
    act: async (g) => {
      // the Gulshan link bridge: a straight deck over the lake with the skyline behind.
      g.note.pin = await g.pick(/^Hatirjheel Gulshan link bridge$/, /^Hatirjheel$/);
      await g.page.locator('[data-do="drive"]').click();
      await g.wait(2500);
      await g.camera();
      await g.start();
      await g.hold(["w"], 3500);
      await g.wait(5000);
      await g.stop();
    },
  },
  // the landing hero: a clean drive with no caption or fades, so it loops.
  hero: {
    hour: 17.25,
    plain: true,
    act: async (g) => {
      await g.camera();
      await g.page.getByTestId("world").focus();
      await g.page.keyboard.down("w");
      await g.page.waitForTimeout(2500);
      await g.start();
      await g.wait(8000);
      await g.stop();
      await g.page.keyboard.up("w");
    },
  },
};

// Slow the page's clock: performance.now and rAF timestamps drive both the engine
// tick and the deck's animation. window.__dilate(k) changes the rate without a jump.
function dilation() {
  const realNow = performance.now.bind(performance);
  let rate = 1;
  let baseReal = realNow();
  let baseVirtual = baseReal;
  const virtual = (real) => baseVirtual + (real - baseReal) / rate;
  performance.now = () => virtual(realNow());
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => raf((time) => callback(virtual(time)));
  window.__dilate = (next) => {
    const real = realNow();
    baseVirtual = virtual(real);
    baseReal = real;
    rate = next;
  };
}

const escape = (text) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

// overlay drawn above the game during a take: a black fade and a lower-third caption.
function overlay([en, bn] = []) {
  return `<style>
    #trailer-fade { position: fixed; inset: 0; z-index: 2147483646; background: #000; opacity: 1; pointer-events: none; }
    #trailer-caption { position: fixed; left: 5%; top: 15%; z-index: 2147483647; pointer-events: none; opacity: 0;
      padding: 1.1vw 1.8vw 1vw; border-left: .45vw solid #f2a516; border-radius: .3vw;
      background: rgba(4, 26, 30, .78); color: #f4ead5; }
    #trailer-caption b { display: block; font: 800 3.3vw/1 "Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif;
      text-transform: uppercase; letter-spacing: .02em; }
    #trailer-caption span { display: block; margin-top: .4vw; font: 700 2.1vw/1.4 "Dhaka Bangla", "Kohinoor Bangla", sans-serif; color: #f7c45c; }
  </style><div id="trailer-fade"></div>${en ? `<div id="trailer-caption"><b>${escape(en)}</b><span lang="bn">${escape(bn)}</span></div>` : ""}`;
}

function cardHtml(kind, font, label) {
  const face = font ? `@font-face { font-family: "Dhaka Bangla"; font-weight: 700; src: url(data:font/woff2;base64,${font}) format("woff2"); }` : "";
  const base = `<!doctype html><meta charset="utf-8"><style>${face}
    html, body { margin: 0; width: 1920px; height: 1080px; background: #000; }
    main { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; color: #f4ead5;
      font-family: "Avenir Next", "Segoe UI", system-ui, sans-serif;
      background: radial-gradient(ellipse at 50% 120%, #f2a516 0%, #b8693a 22%, #0b3a40 58%, #041a1e 100%); }
    .gta { font: 800 64px/1 "Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif; letter-spacing: .3em; color: #f2a516; }
    h1 { margin: 18px 0 0; font: 800 200px/.9 "Avenir Next Condensed", "DIN Condensed", "Arial Narrow", sans-serif; text-transform: uppercase; }
    .bn { font: 700 96px/1.4 "Dhaka Bangla", "Kohinoor Bangla", sans-serif; color: #f7c45c; }
    .sub { margin-top: 26px; font-size: 40px; line-height: 1.3; font-weight: 500; letter-spacing: .08em; }
    .fine { position: absolute; left: 0; right: 0; bottom: 56px; font-size: 26px; line-height: 1.5; font-weight: 500; color: rgba(244,234,213,.75); }
    .play { font: 800 92px/1 "Avenir Next Condensed", "Arial Narrow", sans-serif; text-transform: uppercase; }
    .label { margin-top: 24px; font: 600 44px/1 ui-monospace, Menlo, monospace; color: #f2a516; }
  </style>`;
  if (kind === "title") {
    return base + `<main><div><div class="gta">GTA:</div><h1>The Dhaka</h1><div class="bn">ঢাকা</div>
      <div class="sub">an unofficial fan edition</div></div>
      <div class="fine">Map data © OpenStreetMap contributors</div></main>`;
  }
  return base + `<main><div><div class="play">Play free in your browser</div>${label ? `<div class="label">${escape(label)}</div>` : ""}
    <div class="sub">No sign-in · no downloads</div></div>
    <div class="fine">Map data © OpenStreetMap contributors · Built on the open-source game by Rami Maalouf (MIT)<br>
    GTA: The Dhaka is an unofficial fan edition, not affiliated with Rockstar Games or Take-Two Interactive.</div></main>`;
}

// a bundled ffmpeg (Remotion's, for one) may load its libraries relative to its own folder.
const cwdFor = (command) => (isAbsolute(command) ? dirname(command) : undefined);

async function run(command, args) {
  const proc = Bun.spawn([command, ...args], { cwd: cwdFor(command), stdout: "ignore", stderr: "pipe" });
  const err = await new Response(proc.stderr).text();
  if ((await proc.exited) !== 0) throw Error(command + " " + args.join(" ") + "\n" + err.slice(-2000));
}

/** The first ffmpeg that runs and has libx264: FFMPEG, then PATH. */
export async function findFfmpeg(candidates = [process.env.FFMPEG, "ffmpeg"].filter(Boolean)) {
  for (const command of candidates) {
    try {
      const proc = Bun.spawn([command, "-hide_banner", "-encoders"], { cwd: cwdFor(command), stdout: "pipe", stderr: "ignore" });
      const out = await new Response(proc.stdout).text();
      if ((await proc.exited) === 0 && out.includes("libx264")) return command;
    } catch {}
  }
  throw Error("no working ffmpeg with libx264: tried " + candidates.join(", ") + ". Set FFMPEG to one.");
}

async function playwright() {
  for (const root of [process.env.EXACT, join(REPO, ".exact/checkout")].filter(Boolean)) {
    const path = join(root, "node_modules/playwright-core/index.mjs");
    if (await Bun.file(path).exists()) return (await import(path)).chromium;
  }
  throw Error("Playwright not found: run bun exact.mjs --help to create .exact/checkout, or set EXACT");
}

/** An ffconcat list: every frame held until the next, the last for one output frame. */
export function concatList(frames) {
  const lines = ["ffconcat version 1.0"];
  for (const [i, frame] of frames.entries()) {
    const next = frames[i + 1];
    lines.push(`file '${frame.file}'`, `duration ${Math.max(0.001, (next ? next.t : frame.t + 1 / FPS) - frame.t).toFixed(4)}`);
  }
  lines.push(`file '${frames.at(-1).file}'`);
  return lines.join("\n") + "\n";
}

export async function record({ url, out, size = [1920, 1080], label = "", slow = 4, keepFrames = false, log = console.log }) {
  const ffmpeg = await findFfmpeg();
  const chromium = await playwright();
  const [width, height] = size;
  const frames = join(out, "frames");
  await rm(frames, { recursive: true, force: true });
  await mkdir(frames, { recursive: true });
  const origin = new URL(url);
  const report = { url, size, slow, ffmpeg, started: new Date().toISOString(), takes: {}, blocked: [], errors: [] };
  const fontResponse = await fetch(new URL("/deck/dhaka-bangla-700.woff2", origin)).catch(() => null);
  const font = fontResponse?.ok ? Buffer.from(await fontResponse.arrayBuffer()).toString("base64") : "";
  if (!font) report.errors.push("Dhaka Bangla font not served; cards fall back to system Bangla fonts");
  const timeline = {};

  const browser = await chromium.launch({
    headless: true,
    args: [
      process.platform === "darwin" ? "--use-angle=metal" : "--enable-unsafe-swiftshader",
      "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
    ],
  });
  try {
    // one context so the 150 MB of game assets download once for every take.
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    await context.route("**/*", (route) => {
      const target = new URL(route.request().url());
      if (["data:", "blob:"].includes(target.protocol) || target.host === origin.host) return route.continue();
      report.blocked.push(target.href);
      return route.abort();
    });
    const captions = Object.fromEntries(SHOTS.filter((s) => s.take).map((s) => [s.take, s.caption]));

    // a busy machine can stall the renderer for minutes: give each take a fresh page and retry.
    async function attempt(name, take) {
      log("recording", name);
      const page = await context.newPage();
      page.setDefaultTimeout(120000);
      page.on("pageerror", (error) => report.errors.push(name + ": " + error.message));
      await page.addInitScript(dilation);
      await page.addInitScript(([key, hour]) => {
        try {
          localStorage.setItem(key + "/v1/clock", JSON.stringify({ mode: "fixed", hour }));
          localStorage.setItem(key + "/v1/conditions", JSON.stringify({ option: "clear", planes: false }));
        } catch {}
      }, [KEY, take.hour]);
      await page.goto(url);
      await page.locator(".road-view > canvas").first().waitFor();
      const close = page.getByLabel("Hide the Open in native link");
      if (await close.isVisible().catch(() => false)) await close.click();
      await page.locator(".road-view .loading").waitFor({ state: "detached" });
      await page.waitForFunction(() => document.querySelector("[data-testid=city-pose]")?.textContent?.includes(","));
      await page.getByTestId("world").focus();
      await page.waitForTimeout(1500);

      const cdp = await context.newCDPSession(page);
      const shots = [];
      let capturing = false;
      const dir = join(frames, name);
      await mkdir(dir, { recursive: true });
      const writes = [];
      cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
        cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
        if (!capturing) return;
        const file = join(dir, String(shots.length).padStart(5, "0") + ".jpg");
        shots.push({ file, t: metadata.timestamp });
        writes.push(writeFile(file, Buffer.from(data, "base64")));
      });
      // game milliseconds to wall-clock milliseconds while the take is slowed.
      let factor = 1;
      // CSS transitions run on the wall clock, so their durations scale with the slowdown.
      const fade = (selector, opacity, seconds) =>
        page.evaluate(([selector, opacity, ms]) => {
          const el = document.querySelector(selector);
          if (!el) return;
          el.style.transition = `opacity ${ms}ms linear`;
          el.style.opacity = String(opacity);
        }, [selector, opacity, seconds * factor * 1000]);
      const g = {
        page,
        note: {},
        wait: (ms) => page.waitForTimeout(ms * factor),
        start: async () => {
          if (!take.plain) {
            await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), overlay(captions[name]));
          }
          factor = slow;
          await page.evaluate((k) => window.__dilate(k), slow);
          capturing = true;
          await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
          if (take.plain) return;
          await fade("#trailer-fade", 0, FADE);
          await page.waitForTimeout(500 * factor);
          await fade("#trailer-caption", 1, 0.5);
        },
        stop: async () => {
          if (!take.plain) {
            await fade("#trailer-caption", 0, 0.5);
            await page.waitForTimeout(600 * factor);
            await fade("#trailer-fade", 1, FADE);
            await page.waitForTimeout((FADE + 0.1) * 1000 * factor);
          }
          await cdp.send("Page.stopScreencast");
          capturing = false;
          factor = 1;
          await page.evaluate(() => window.__dilate(1));
        },
        hold: async (keys, ms) => {
          await page.getByTestId("world").focus();
          for (const key of keys) await page.keyboard.down(key);
          await page.waitForTimeout(ms * factor);
          for (const key of keys) await page.keyboard.up(key);
        },
        // the chase camera reads better on video than the view from the bonnet. C cycles
        // the cameras, so press it until the camera button reads Chase.
        camera: async () => {
          await page.getByTestId("world").focus();
          for (let i = 0; i < 5 && !/chase/i.test(await page.locator(".camera").textContent()); i++) {
            await page.keyboard.press("c");
            await page.waitForTimeout(400);
          }
          g.note.camera = (await page.locator(".camera").textContent()).trim();
        },
        pick: async (...patterns) => {
          await page.locator(".journey-open").click();
          const select = page.locator(".journey-pick select");
          const options = await select.locator("option").evaluateAll((list) => list.map((o) => ({ value: o.value, label: o.textContent.trim() })));
          const choice = patterns.map((p) => options.find((o) => p.test(o.label))).find(Boolean);
          if (!choice) throw Error("no atlas destination matches " + patterns.join(" or ") + " in " + options.map((o) => o.label).join(", "));
          await select.selectOption(choice.value);
          await page.waitForTimeout(600);
          return choice.label;
        },
      };
      page.setDefaultTimeout(30000);
      try {
        await take.act(g);
      } finally {
        await Promise.all(writes);
        await cdp.detach().catch(() => {});
        await page.close().catch(() => {});
      }
      if (shots.length < 10) throw Error(name + " captured only " + shots.length + " frames");
      // frame times in game seconds: wall-clock seconds divided by the slowdown.
      const t0 = shots[0].t;
      for (const shot of shots) shot.t = (shot.t - t0) / slow;
      const seconds = shots.at(-1).t;
      report.takes[name] = { frames: shots.length, seconds: +seconds.toFixed(2), fps: +(shots.length / seconds).toFixed(1), ...g.note };
      log(" ", name, JSON.stringify(report.takes[name]));
      return shots;
    }
    for (const [name, take] of Object.entries(TAKES)) {
      for (let tries = 1; ; tries++) {
        try {
          timeline[name] = await attempt(name, take);
          if (tries > 1) report.takes[name].tries = tries;
          break;
        } catch (error) {
          report.errors.push(`${name} try ${tries}: ${error.message.split("\n")[0]}`);
          log(" ", name, "failed:", error.message.split("\n")[0]);
          if (tries === 3) throw error;
          await rm(join(frames, name), { recursive: true, force: true });
        }
      }
    }

    // cards fade in from black and out again: a few stills at stepped opacity.
    const stills = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const steps = [0, 0.2, 0.4, 0.6, 0.8, 1];
    for (const kind of ["title", "end"]) {
      await stills.setContent(cardHtml(kind, font, label));
      await stills.evaluate(() => document.fonts.ready);
      const dir = join(frames, kind);
      await mkdir(dir, { recursive: true });
      for (const step of steps) {
        await stills.evaluate((o) => { document.querySelector("main").style.opacity = String(o); }, step);
        await stills.screenshot({ path: join(dir, `${Math.round(step * 10)}.jpg`), type: "jpeg", quality: 92 });
      }
      const seconds = SHOTS.find((s) => s.card === kind).seconds;
      const ramp = steps.map((step, i) => ({ file: join(dir, `${Math.round(step * 10)}.jpg`), t: i * 0.1 }));
      const hold = { file: join(dir, "10.jpg"), t: steps.length * 0.1 };
      const down = [...steps].reverse().slice(1).map((step, i) => ({ file: join(dir, `${Math.round(step * 10)}.jpg`), t: seconds - 0.5 + i * 0.1 }));
      timeline[kind] = [...ramp, hold, ...down];
    }
    await stills.close();
  } finally {
    await browser.close();
  }

  // one timeline of JPEG frames with durations; every piece is 1920x1080.
  const all = [];
  let offset = 0;
  for (const shot of SHOTS) {
    const pieces = timeline[shot.take ?? shot.card];
    const length = shot.card ? shot.seconds : pieces.at(-1).t + 1 / FPS;
    for (const piece of pieces) all.push({ file: piece.file, t: offset + piece.t });
    offset += length;
  }
  await writeFile(join(frames, "trailer.txt"), concatList(all));
  await writeFile(join(frames, "hero.txt"), concatList(timeline.hero));
  // screencast JPEGs are full range: convert to limited-range yuv420p, which every player expects.
  const h264 = ["-c:v", "libx264", "-preset", "slow", "-pix_fmt", "yuv420p", "-color_range", "tv", "-r", String(FPS), "-movflags", "+faststart"];
  const trailer = join(out, "trailer.mp4");
  await run(ffmpeg, ["-y", "-f", "concat", "-safe", "0", "-i", join(frames, "trailer.txt"),
    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-map", "0:v", "-map", "1:a", "-t", offset.toFixed(3),
    "-vf", "scale=1920:1080:flags=lanczos:out_range=tv,format=yuv420p", "-crf", "22", "-maxrate", "10M", "-bufsize", "20M", ...h264, "-c:a", "aac", "-b:a", "64k",
    "-metadata", "title=GTA: The Dhaka (unofficial fan edition)",
    "-metadata", "comment=Map data © OpenStreetMap contributors", trailer]);
  await run(ffmpeg, ["-y", "-f", "concat", "-safe", "0", "-i", join(frames, "hero.txt"), "-an",
    "-vf", "scale=1280:720:flags=lanczos:out_range=tv,format=yuv420p", "-crf", "27", "-maxrate", "3M", "-bufsize", "6M", ...h264, join(out, "hero-loop.mp4")]);
  const poster = timeline.hero[Math.floor(timeline.hero.length / 3)].file;
  if (width === 1920 && height === 1080) await copyFile(poster, join(out, "poster.jpg"));
  else await run(ffmpeg, ["-y", "-i", poster, "-vf", "scale=1920:1080:flags=lanczos", "-q:v", "3", join(out, "poster.jpg")]);

  if (!keepFrames) await rm(frames, { recursive: true, force: true });
  report.finished = new Date().toISOString();
  report.seconds = +offset.toFixed(2);
  report.outputs = {};
  for (const name of ["trailer.mp4", "hero-loop.mp4", "poster.jpg"]) report.outputs[name] = Bun.file(join(out, name)).size;
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  return report;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const out = resolve(flag("--out") ?? join(REPO, "target/dhaka-trailer"));
  const size = (flag("--size") ?? "1920x1080").split("x").map(Number);
  const label = flag("--label") ?? "";
  const slow = Number(flag("--slow") ?? 4);
  const keepFrames = args.includes("--keep-frames");
  const url = args.find((a) => !a.startsWith("--")) ?? "http://127.0.0.1:8817/play/";
  await mkdir(out, { recursive: true });
  const report = await record({ url, out, size, label, slow, keepFrames });
  console.log(`trailer ${report.seconds} s`, JSON.stringify(report.outputs), "in", out);
  if (report.blocked.length) console.log("blocked external requests:", report.blocked.length, report.blocked.slice(0, 5));
  if (report.errors.length) console.log("page errors:", report.errors.slice(0, 5));
  const extra = (await readdir(out)).filter((n) => !["trailer.mp4", "hero-loop.mp4", "poster.jpg", "report.json", "frames"].includes(n));
  if (extra.length) console.log("other files in the output folder:", extra.join(", "));
}
