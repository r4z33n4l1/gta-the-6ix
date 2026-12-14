# GTA: The Dhaka public site

A public, static deploy of the Dhaka edition on a free `*.workers.dev` address. Anyone with the link can play. There is no sign-in, account, database or Worker logging. Online play is opt-in (`../online/INTEGRATION.md`). The only analytics is the anonymous session-health beacon described under [Telemetry](#telemetry).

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
| `wrangler.jsonc` | Worker `gta-the-dhaka`. `workers_dev: true`, no routes, observability off. Static assets from `.build/assets`; only the trailer under `/media/*` and online play (`/api/*`, `/drive`) run the Worker. Each Worker request counts against the free plan's 100,000 a day; static assets don't. Online play binds two memory-only relay Durable Objects and three edge rate limits (see `../online/INTEGRATION.md`). Telemetry binds the Analytics Engine dataset `dhaka_telemetry` (`TELEMETRY`) and the `TELEMETRY_EVENTS` rate limit; the dataset is created by the first write |
| `worker.js`, `serve.js` | Serves the chunked trailer from `.build/media.json` with Range support (Safari needs it for video), rate-limited per address, and routes `/api/t` to `telemetry.js` ahead of online play. All other requests go to the static assets |
| `telemetry.js` | `POST /api/t`: validates one beacon event and writes one Analytics Engine data point (see [Telemetry](#telemetry)) |
| `stats.mjs` | Runs the telemetry reports against the Analytics Engine SQL API, locally |
| `stage.mjs` | Assembles `.build/assets`, audits it, chunks large media and prints the inventory |
| `landing.mjs` | Builds the hosted landing page from the local one |
| `preview.mjs` | Loopback preview of the staged site that runs `serve.js` on the staged files |
| `trailer.mjs` | Records and cuts the trailer, hero loop and poster |
| `site.test.mjs`, `telemetry.test.mjs` | `bun test scene/dhaka/site` (the beacon's client tests are `../telemetry.test.mjs`) |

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

## Telemetry

The hosted game sends a small anonymous session-health event so we can see how many people play, how the game runs on phones and desktops, and which errors they hit. The client is [`../deck/telemetry.js`](../deck/telemetry.js), mounted by `city.js` through `place.telemetry` in `../location.js`. The Worker side is [`telemetry.js`](telemetry.js). The disclosure, in English and Bangla, is on the landing page's Privacy card, in the online panel's "What is shared?" note and in `../README-sources.md` (shipped as `deck/map-sources.txt`).

**When.** One event when a session starts (or when a tab opened in the background is first shown), then one a minute while the tab is visible and the game is not paused, and one last event when the page is hidden if that minute had frames or errors. Nothing is sent on loopback hosts, off http(s), with `?telemetry=0`, or when the browser sets Do Not Track or Global Privacy Control. Each request is a same-origin `fetch` with `credentials: "omit"`, so the guest-pass cookie is never attached. The last event uses `keepalive`, the cookie-free equivalent of `navigator.sendBeacon`, which always sends cookies.

**What.** The Worker accepts only `POST` with `Content-Type: application/json`, a body under 2 KB and an `Origin` equal to its own. It whitelists the fields below, refuses an event with an invalid value (400) and drops unknown fields. It writes one data point to the `TELEMETRY` binding (dataset `dhaka_telemetry`) and answers 204:

| Slot | Field | Values |
| --- | --- | --- |
| `index1` | `sid` | 16 random hex digits from `crypto.getRandomValues`, held in the tab's memory only |
| `blob1` | `v` | build version from `app.version.json` (`version+buildNumber`) |
| `blob2` | `dev` | `phone` or `desktop`, from `deck/mobile.js` (the phone layout), not the user agent |
| `blob3` | `mode` | `solo` or `online` |
| `blob4` | `fps` | median frame rate of the minute: `<15`, `15-24`, `25-29`, `30-44`, `45-59`, `60+`, or empty before any frame |
| `blob5`–`blob7` | `err` | up to 3 uncaught errors or unhandled rejections since the last event: message cut to 120 characters, then `(path:line)`. Hosts, query strings, fragments, room-code shapes and IPv4 addresses are removed on both sides. Empty when unused |
| `double1` | `q` | quality-governor step (0–4) |
| `double2` | `players` | online player count, 0 when solo |

Nothing from the request is written: no `CF-Connecting-IP`, header, country, cookie or user agent. The connection address is only the key of the `TELEMETRY_EVENTS` rate limit (4 events per 60 s per address). Analytics Engine keeps data points for three months. Addresses shared by many players (carrier-grade NAT, common on Bangladeshi mobile networks) can hit the limit and undercount; the limit is what bounds one abuser.

### Budget

Everything here stays on the Workers Free plan. Analytics Engine allows 100,000 data points written and 10,000 read queries a day, and Cloudflare does not bill for it today. What happens above those amounts on the free plan is undocumented, so stay well below them.

- A playing session writes about one event a minute: 60 an hour. 100,000 writes a day is about 1,666 session-hours. Aim for at most a quarter of that, about 25,000 events (400 session-hours) a day.
- Each event is also a Worker request, which counts against the same 100,000 Worker requests a day as online play and the trailer. Rejected and sampled-out events count too.
- The `TELEMETRY_SAMPLE` constant in `telemetry.js` (default `1.0`) keeps that share of sessions, chosen by session id so a kept session keeps all of its events. If the `sessions` report shows more than about 25,000 events a day, set it to `0.5` or lower and redeploy. Then divide counts by the sample value. Sampling saves writes, not Worker requests.
- One address can write at most 4 × 1,440 = 5,760 events a day.
- `stats.mjs` (all reports) runs 7 read queries.

### Reading the data

There is no stats page: a page on the public Worker would expose the data. Read it locally with `stats.mjs`, which calls the [Analytics Engine SQL API](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/). wrangler's login has no analytics scope, so the script needs its own API token:

1. In the Cloudflare dashboard, open **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Give it one permission, **Account → Account Analytics → Read**, limited to the account that hosts `gta-the-dhaka`. Set an expiry if you like.
3. Keep the token in your password manager. Never commit it or put it in `wrangler.jsonc`. The account id is in `wrangler whoami`.

```sh
export DHAKA_STATS_TOKEN=…            # Account Analytics: Read only
export CLOUDFLARE_ACCOUNT_ID=…
bun scene/dhaka/site/stats.mjs                    # every report, last 7 days
bun scene/dhaka/site/stats.mjs errors --days 30   # one report
bun scene/dhaka/site/stats.mjs --print            # the SQL only, no token needed
```

The token has its own variable name so that wrangler, which reads `CLOUDFLARE_API_TOKEN`, keeps using its login for deploys. The reports and their SQL (shown for 7 days; `_sample_interval` weights counts in case Analytics Engine samples):

```sql
-- sessions: sessions and events per day
SELECT toStartOfDay(timestamp) AS day, count(DISTINCT index1) AS sessions, sum(_sample_interval) AS events
FROM dhaka_telemetry WHERE timestamp > NOW() - INTERVAL '7' DAY GROUP BY day ORDER BY day;

-- peak: concurrent sessions, approximated as distinct sessions per 5-minute bucket;
-- stats.mjs keeps each hour's busiest bucket
SELECT toStartOfInterval(timestamp, INTERVAL '5' MINUTE) AS bucket, count(DISTINCT index1) AS sessions
FROM dhaka_telemetry WHERE timestamp > NOW() - INTERVAL '7' DAY GROUP BY bucket ORDER BY bucket;

-- fps: events per frame-rate bucket and device; stats.mjs turns them into each device's shares
SELECT blob2 AS dev, blob4 AS fps, sum(_sample_interval) AS events
FROM dhaka_telemetry WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob4 != '' GROUP BY dev, fps ORDER BY dev, fps;

-- online: sessions per mode and the most players seen online at once
SELECT blob3 AS mode, count(DISTINCT index1) AS sessions, sum(_sample_interval) AS events, max(double2) AS peak_players
FROM dhaka_telemetry WHERE timestamp > NOW() - INTERVAL '7' DAY GROUP BY mode ORDER BY mode;

-- errors: run for blob5, blob6 and blob7; stats.mjs merges the three
SELECT blob5 AS error, sum(_sample_interval) AS events
FROM dhaka_telemetry WHERE timestamp > NOW() - INTERVAL '7' DAY AND blob5 != '' GROUP BY error ORDER BY events DESC LIMIT 25;
```

To see the beacon locally, run the preview with `DHAKA_TELEMETRY_LOG=1`. It prints each data point the Worker would write. The game sends nothing on loopback, so open the preview under another host name that resolves to 127.0.0.1, for example Chromium with `--host-resolver-rules="MAP dhaka.test 127.0.0.1"` and `http://dhaka.test:<port>/play/`. Automated checks against the live site should add `?telemetry=0` so they don't count as players.
