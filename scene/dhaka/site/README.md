# GTA: The Dhaka public site

A public, static deploy of the Dhaka edition on a free `*.workers.dev` address. Anyone with the link can play. There is no sign-in, account, database, multiplayer, analytics or Worker logging.

This folder is separate from [`hosting/`](../../../hosting/README.md), which is the Toronto Worker with sign-in, D1 and rooms. Nothing here changes its config, routes or bindings. The only shared code is the byte-range media handler (`hosting/media.js`) and the chunker (`hosting/pack-media.mjs`).

| Path | Served from |
| --- | --- |
| `/` | the hosted landing page: [`../landing/index.html`](../landing/index.html) with its `hosted:` regions replaced by [`landing.mjs`](landing.mjs) (Play button, trailer, controls and credits) |
| `/play/` | the Dhaka web build's `index.html`. Its `<base href="/">` loads the engine and `deck/` from the site root, the same layout upstream uses |
| `/deck/landing/` | the same hosted landing page. The in-game pause menu links here, and Play returns to `/play/` |
| `/media/trailer.mp4`, `/media/hero-loop.mp4`, `/media/poster.jpg` | the trailer from [`trailer.mjs`](trailer.mjs) |

## Files

| File | Purpose |
| --- | --- |
| `wrangler.jsonc` | Worker `gta-the-dhaka`. `workers_dev: true`, no routes, observability off. Static assets from `.build/assets`; only the trailer under `/media/*` and online play (`/api/*`, `/drive`) run the Worker. Each Worker request counts against the free plan's 100,000 a day; static assets don't. Online play binds two memory-only relay Durable Objects and three edge rate limits (see `../online/INTEGRATION.md`) |
| `worker.js`, `serve.js` | Serves the chunked trailer from `.build/media.json` with Range support (Safari needs it for video), rate-limited per address. All other requests go to the static assets |
| `stage.mjs` | Assembles `.build/assets`, audits it, chunks large media and prints the inventory |
| `landing.mjs` | Builds the hosted landing page from the local one |
| `preview.mjs` | Loopback preview of the staged site that runs `serve.js` on the staged files |
| `trailer.mjs` | Records and cuts the trailer, hero loop and poster |
| `site.test.mjs` | `bun test scene/dhaka/site` |

## Limits and chunking

Cloudflare static assets allow 25 MiB per file and 20,000 files per version on the free plan. The build's [compress step](../compress.mjs) Draco-encodes the generated district model `deck/bremner.glb` to about 15 MB. Every game file is therefore a plain static asset, served without a Worker request. The stage splits only the trailer videos, into 4 MB parts under `/_parts/`, so that range requests behave the same everywhere; the Worker joins them again. The audit refuses any other file over 25 MiB, such as an uncompressed district model, and the stage stops if a chunked file is not routed to the Worker by `run_worker_first`.

The game sets no COOP or COEP headers and uses no `SharedArrayBuffer`, the same as upstream's `/play/`. Cloudflare serves `.wasm` as `application/wasm` and revalidates assets by ETag. `_headers` adds `nosniff`, `no-referrer` and `X-Frame-Options: DENY` on the landing page.

## Audit

Before chunking, the stage checks the directory it will upload and stops on any problem:

- `auditDhaka` on `deck/`: no Toronto radio or ambience, only CC0 cars and Poly Haven textures, the OFL Bangla fonts, the generated district and imagery, and no "6ix" branding in code, styles or text.
- Across the site: no branded file names, no media outside `deck/` and `media/` (only the three trailer files there), and the app id must be `com.exact.dhaka-drive`.
- Hosted pages: no loopback addresses, a Play link to `/play/`, the OpenStreetMap credit, the unofficial notice, no scripts and no cross-origin `src`, `poster` or CSS `url()`.
- Network: every `http(s)://` host in shipped code must be on the reviewed list in `stage.mjs`. The game fetches only `api.open-meteo.com`, and only if a player turns on live weather. It is off by default. The other hosts are credit links and XML namespaces. Licence `.txt` files are exempt.

## Build, stage, preview

From the repository root. Building the game needs the Exact checkout and a lot of free disk space.

```sh
./play-city dhaka --build-only                 # writes target/cache/build/dhaka-drive/target/web-dist
bun scene/dhaka/site/stage.mjs --no-trailer    # stage without media to record the trailer
bun scene/dhaka/site/preview.mjs               # http://127.0.0.1:8817/ and /play/
```

To stage a build from another checkout, add `--game <web-dist>` or set `DHAKA_WEB_DIST`.

`wrangler dev` (run from this folder) also works for a short look. With wrangler 4.37, its local runtime leaked tens of thousands of loopback sockets within minutes while streaming the chunked model, which starved other servers on the machine. Use `preview.mjs` for anything longer.

## Trailer

With the preview running:

```sh
bun scene/dhaka/site/trailer.mjs http://127.0.0.1:8817/play/ --label "gta-the-dhaka.<subdomain>.workers.dev"
```

This writes `trailer.mp4` (about 55–60 s, 1080p H.264, 30 fps, with a silent AAC track), `hero-loop.mp4` (8 s, 720p, no audio or captions), `poster.jpg` and `report.json` to `target/dhaka-trailer/`, which git ignores. Each take loads the game in headless Chromium and captures it with the DevTools screencast (JPEG quality 90). Unlike Playwright's `recordVideo`, this is not capped at 1 Mbit/s.

While a take is captured, the page clock (`performance.now` and requestAnimationFrame timestamps) runs four times slower. The frames are then timed back to game time. On a busy Mac the screencast delivers about 5 frames per second of wall time while driving, so without the slowdown the video stutters. Change the factor with `--slow <k>`. Captions and fades are page overlays burned in during capture, and the title cards are rendered from HTML. ffmpeg then only needs the concat demuxer, `scale`, `libx264` and `aac`, so a minimal build works. Set `FFMPEG` if the one on `PATH` is broken. In December 2026 Homebrew's ffmpeg 7.1.1 on this Mac failed to load `libx265.215.dylib` after an x265 upgrade, and the dry run used Remotion's bundled ffmpeg instead. Playwright comes from the Exact checkout (`EXACT` or `.exact/checkout`).

The script plays these takes in order:

1. Spawn at Gulshan 1 Circle with the Bangla and English signs, the HUD and the bilingual route bar.
2. Gulshan Avenue northbound in traffic at golden hour, from the chase camera.
3. Monsoon switched on from the weather panel, then a drive in the rain.
4. The atlas with Jatiya Sangsad Bhaban (the National Parliament House) selected, then its **Fly over** action. The jet cruises at 1,400 m, where the building is too small to pick out, so the caption reads "Dhaka from the air". A framed landmark shot needs a scripted camera, which the game does not have yet.
5. **Drive here** to the Hatirjheel Gulshan link bridge at dusk, falling back to the Hatirjheel pin.

The script also records a sixth take for the landing hero loop: a clean chase-camera drive up Gulshan Avenue with no captions or fades.

The opening card reads "GTA: The Dhaka", "ঢাকা", "an unofficial fan edition" and "Map data © OpenStreetMap contributors". The end card repeats the OpenStreetMap and MIT credits with the not-affiliated line, plus `--label` (the site address) if given. Captions are bilingual and use the bundled OFL Bangla font. The trailer has no music. External requests are blocked during recording and listed in `report.json`, along with page errors and the frame rate of each take. To inspect the raw frames and concat lists, add `--keep-frames`.

A run takes about 8 minutes with the default `--slow 4`. While it runs, the JPEG frames take about 2.2 GB under the output folder. They are deleted at the end unless you pass `--keep-frames`. Each take gets a fresh page and up to three tries, because a heavily loaded Mac once stalled the renderer for two minutes in the middle of a take. The December 2026 dry run produced a 57.5 s trailer (50.7 MB, about 7 Mbit/s), a 3.0 MB hero loop and a 0.5 MB poster, with no blocked requests or page errors.

## Deploy

Stage with the trailer, check the result, then deploy. Run these from the repository root in the account wrangler is logged in to.

```sh
bun test scene/dhaka/site scene/dhaka/landing
bun scene/dhaka/site/stage.mjs                 # needs target/dhaka-trailer/{trailer.mp4,hero-loop.mp4,poster.jpg}
cd scene/dhaka/site
wrangler whoami
WRANGLER_SEND_METRICS=false wrangler deploy --dry-run
WRANGLER_SEND_METRICS=false wrangler deploy
```

New static assets can take a minute or two to reach every Cloudflare location. In that window a mixed old/new page can fail to load: on 2026-12-14 the HDR sky failed with "bad initial token". Before running `bun scene/dhaka/check.mjs <url>/play/` against the live site, run `bun scene/dhaka/site/settled.mjs`: it waits until every staged script, stylesheet and JSON file is served byte-for-byte as staged. Waiting on a single changed file is not enough. On 2026-12-14 an older `landmarks.js` was still served next to a newer `traffic.js` after `expressway.bin` had already updated. If the check fails, roll back first (`wrangler rollback <previous version id>`) and then investigate.

The first deploy creates the Worker `gta-the-dhaka` at `https://gta-the-dhaka.<account-subdomain>.workers.dev/`. It needs no D1, KV or R2. Online play needs one secret, set once from this folder and never committed: `openssl rand -base64 48 | wrangler secret put GUEST_TOKEN_KEY`. Without it the game stays solo and says online play isn't available. To take it down, run `wrangler delete --name gta-the-dhaka`.
