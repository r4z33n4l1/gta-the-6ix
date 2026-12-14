# Mounting Dhaka online play in the site Worker

Multiplayer ships as an update to the solo `*.workers.dev` Worker in `scene/dhaka/site/`. This folder holds the server half. It contains guest passes, the relay Durable Objects and their tests. The game half is in `scene/dhaka/deck/` (`dhaka-online.js`, `dhaka-online-rate.js`, `dhaka-online-motion.js`, `dhaka-online.css`, `dhaka-guest.js`, `dhaka-names.js`), with two small hooks: `deck/city.js` passes the ride and the map markers, and `deck/navigation.js` draws the markers. The game stays solo and offline until a player presses **Play online**. A Worker without the steps below answers `503` or `404`. The game then shows "Online play isn't available" and keeps playing solo.

## 1. `wrangler.jsonc` additions

Merge these keys into the site Worker's config. Keep its existing `name`, `main`, `assets` and `compatibility_date`. The relay uses `getByName` and RPC on Durable Object stubs. The tests run with `compatibility_date` `2026-06-01`, the same as upstream, so use that date or a later one.

```jsonc
{
  "durable_objects": {
    "bindings": [
      { "name": "DHAKA_DRIVES", "class_name": "DhakaDriveRooms" },
      { "name": "DHAKA_DISTRICTS", "class_name": "DhakaDriveDistrict" }
    ]
  },
  // SQLite-backed classes are available on the Workers Free plan. Append this
  // entry after any migrations the site already has. Never edit a deployed tag.
  "migrations": [
    { "tag": "dhaka-online-v1", "new_sqlite_classes": ["DhakaDriveRooms", "DhakaDriveDistrict"] }
  ],
  // Optional. Without them the relay still applies its own in-memory limits.
  // namespace_id is any account-unique integer string.
  "ratelimits": [
    { "name": "GUEST_ISSUES",  "namespace_id": "71001", "simple": { "limit": 6,  "period": 60 } },
    { "name": "GUEST_RENAMES", "namespace_id": "71002", "simple": { "limit": 10, "period": 60 } },
    { "name": "GUEST_JOINS",   "namespace_id": "71003", "simple": { "limit": 20, "period": 60 } }
  ],
  "assets": {
    // ...existing keys...
    // The Worker must see these requests even with SPA or 404 asset handling.
    "run_worker_first": ["/api/*", "/drive"]
  }
}
```

If `assets.run_worker_first` is already `true`, leave it as it is. Step 2 then routes the paths.

## 2. `scene/dhaka/site/worker.js` routing lines

```js
import { handleOnline, isOnlinePath } from "../online/worker.js";
// Durable Object classes must be exported from the Worker's main module.
export { DhakaDriveRooms, DhakaDriveDistrict } from "../online/worker.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // before any static asset or redirect handling:
    if (isOnlinePath(url.pathname)) return handleOnline(request, env, ctx);
    // ...existing site routing (/, /play/, trailer)...
  },
};
```

`isOnlinePath` matches `/api/guest`, `/api/room`, `/api/online` and `/drive` only. All of them sit under the site's existing `run_worker_first` paths. `handleOnline` sets its own `Cache-Control: private, no-store` headers. It refuses plain `http:` except on localhost.

If the site sends a Content-Security-Policy for `/play/`, its `connect-src` must include `'self'`. CSP Level 3 `'self'` covers same-origin `wss:`. Add `wss://<host>` explicitly only for very old browsers.

## 3. Secret

The Worker signs guest passes with HMAC-SHA-256. Set one random secret of at least 32 characters, and keep it out of git:

```sh
openssl rand -base64 48 | wrangler secret put GUEST_TOKEN_KEY    # from scene/dhaka/site/
```

To rotate it, move the old value to `GUEST_TOKEN_KEY_PREVIOUS` and put a new `GUEST_TOKEN_KEY`. Passes signed with either key verify until they expire after 30 days. Delete the previous key after that. For `wrangler dev`, put `GUEST_TOKEN_KEY=...` in an ignored `scene/dhaka/site/.dev.vars`.

There is no D1, KV, R2 or email binding. Nothing is persisted. Names, seats and positions live in Durable Object memory only while someone is connected. The DO SQLite storage is used only for hibernation alarms.

## 4. Game build

There is no flag to set. `scene/editions/game.mjs` already copies every `scene/dhaka/deck/*.js|css` into the staged deck. It also copies `scene/dhaka/location.js`, which now has `place.online`. `deck/city.js` calls `place.online(...)` only when an edition defines it. Toronto does not, so Toronto is unchanged. Rebuild the Dhaka web build as usual, for example `./play-city dhaka --rebuild --build-only`. Then publish the site.

The toggle appears only on `http(s)` pages, so native Exact hosts never show it. Served from `127.0.0.1:8815` without the Worker, the picker reports that online play isn't available, and the game stays solo.

## 5. Checks

```sh
bun test --timeout 60000 scene/dhaka/online/        # unit tests + the relay end to end via `wrangler dev --local`
DHAKA_ONLINE_RELAY=0 bun test scene/dhaka/online/   # skip the wrangler tests
bun scene/dhaka/online/loadtest.mjs                 # 50-200 bots against a local relay, ~8 min
bun scene/dhaka/online/check-online.mjs --dist <web-dist>   # two browsers + a phone, screenshots
bun scene/dhaka/online/check-rides.mjs --dist <web-dist>    # A rides the water taxi, then a hired CNG on ×4; B must keep seeing A, zero relay rejections
```

The wrangler tests, the load test and the browser check start the online Worker alone under `wrangler dev --local` (`local-relay.mjs`). The site's large assets never go through wrangler, which leaks loopback sockets with them. Each run writes a random `GUEST_TOKEN_KEY` to a `.dev.vars` in a temporary folder, never in the repo. Wrangler 4 needs Node 22.19 or later on `PATH`. `check-online.mjs` serves a CI-built `web-dist` (`gh run download`) through `serve-online.mjs`, a same-origin loopback stand-in for the site: Exact's static server plus the relay for `/api/*` and `/drive`. The bots (`bots.mjs`) refuse any host but `127.0.0.1` or `localhost`. Never point load at the public site: it spends the free quota real players need.

After deploying, check the endpoints:

```sh
curl -si https://<worker>.workers.dev/api/guest                     # 401 {"error":"none"}
curl -si -X POST https://<worker>.workers.dev/api/guest \
  -H 'Origin: https://<worker>.workers.dev' -H 'Content-Type: application/json' \
  -d '{"name":"Gulshan Ghost"}'                                       # 200 + Set-Cookie __Host-dhaka-guest
curl -si 'https://<worker>.workers.dev/api/room?code=AAAA-AAAA-AAAA' # 404 {"error":"room"}
```

Then open `/play/` in two browsers, press **Play online** in each and drive within about 240 m of each other near Gulshan 1. For a room, open **Drive with friends** in one browser, press **Start a room**, and open the copied link in the other.

## 6. The free plan: what a player costs

The Workers Free plan gives Durable Objects 100,000 requests and 13,000 GB-s of duration a day, reset at 00:00 UTC ([pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)). Opening a WebSocket is one request. Incoming WebSocket messages bill at 20 to a request; outgoing messages are free. **Every Durable Object RPC call is a full request.** Duration bills 128 MB per object for as long as it is awake and cannot hibernate.

Upstream shards guests over 16 socket hosts and exchanges poses with district objects over RPC. Measured locally, 100 bots in that layout make **1,135 RPC/s**, about 98 million requests a day. The free plan is spent in under two minutes. So by default the relay now runs **one socket host** that keeps its districts, rooms and population count in its own memory (`District` in `rooms.js`). It makes no billed RPC at all, and only one object is ever awake, so duration is at most 24 h × 0.128 GB = 11,059 GB-s a day, under the 13,000 allowance. On the paid plan, `DHAKA_SHARDS=16` restores upstream's sharding with district objects. The `DhakaDriveDistrict` class and the migration stay as they are.

What the relay still pays for:

| Cost | Billed requests |
|---|---|
| A connection, and each socket renewal (every 8.5–9.5 min) | 1 each, about 6.5 a player-hour |
| Incoming messages (poses, `view`, `away`, `travel`) | 1 per 20 |
| Keepalive `ping` | Answered by the runtime's auto-response (`setWebSocketAutoResponse`) without waking the host. It is sent only on a socket quiet for 10 s. Counted below as if billed, to be safe. |
| The backstop alarm | At most one a minute, and only while seats exist. Each is also a written row. |

### Load test (local workerd, Apple silicon, 45 s per scenario)

`bun scene/dhaka/online/loadtest.mjs` drives 50–200 bots with the real protocol and the game's own send policy (`deck/dhaka-online-rate.js`). Half the bots are packed within about 80 m of Gulshan 1, unless the scenario says otherwise. The rest loop around nine other districts from Uttara to Motijheel. A fifth of the bots are parked. Vehicles mix sedans, Highlands, CNGs and rickshaws. A third of the bots use the phone's view cap of 12. "Fan-out" is the time from a bot sending a pose to another bot receiving it. "CPU" is the workerd process, which in single-host mode is the socket host. Raw numbers are in `artifacts/dhaka/online/loadtest.json`.

| Scenario | Bots alive | Up msg/bot/s | Host msg/s | RPC/s | Down msg/bot/s | CPU, % of a core | CPU ms/msg | RSS peak MB | Fan-out p50/p95/p99 ms |
|---|---|---|---|---|---|---|---|---|---|
| 50 adaptive, half packed | 50/50 | 5.51 | 275 | 0 | 8.9 | 2.0 | 0.074 | 69 | 56/116/150 |
| 100 adaptive, half packed | 100/100 | 5.76 | 574 | 0 | 10.6 | 3.3 | 0.058 | 64 | 57/108/151 |
| 200 adaptive, half packed | 200/200 | 6.30 | 1,256 | 0 | 12.3 | 5.7 | 0.046 | 90 | 59/110/162 |
| 100 adaptive, all packed at Gulshan 1 | 100/100 | 7.49 | 747 | 0 | 14.0 | 4.2 | 0.056 | 97 | 57/104/115 |
| 100 adaptive, all spread | 100/100 | 4.76 | 474 | 0 | 9.6 | 3.2 | 0.068 | 72 | 57/139/166 |
| 50, old client (fixed 70 ms) | 50/50 | 12.01 | 601 | 0 | 9.9 | 2.2 | 0.037 | 61 | 46/83/87 |
| 100 adaptive, 16 shards + district DOs | 100/100 | 6.10 | 568 | **1,135** | 8.8 | 2.9 | 0.052 | 74 | 125/433/1,700 |

How to read it:

- **One host is plenty.** 200 players use about 6% of a core and 90 MB. Cloudflare's CPU is slower than this laptop, but even at several times the cost a single host has headroom. The host's seat cap is 160 (`DHAKA_HOST_CAP`, up to 400). Fan-out stays near 57 ms p50 and 160 ms p99, which is the 80 ms relay tick plus the socket hops.
- **Sharding is what costs.** The 16-host layout adds 1,135 RPC/s and, locally, about 10× the tail latency.
- **The bots are a busy-street worst case.** Every bot shares a district with other bots, so almost all of them always have company (96–100% of bots had peers). Real players spend much of their time alone, where the client sends one pose every 1.5 s.

### Send policy (client), after tuning

| Situation | Pose interval |
|---|---|
| Nobody on the roster | 1.5 s |
| Only room friends, beyond 270 m | 1 s |
| Stopped beside someone | 400 ms, and only when something changed |
| Peer within 40 m | 100 ms |
| Within 100 m | 150 ms |
| Within 270 m | 250 ms |
| Parked or unchanged | Nothing. Poses are rounded (cm, mrad, 10 rpm), so a parked car repeats the same bytes and is not resent. |
| Paused, flying, hidden tab | One `away`. After 15 s hidden the socket closes, and it reconnects when the tab returns. |
| Riding a boat, the MRT, a bus or a hired CNG or rickshaw | A coarse position (0.1 m) once a second |

The relay was already the right shape on the server side: it ticks every 80 ms and sends the nearest 8 every frame, ranks 8–16 or peers past 85 m every 145 ms, and peers past 165 m every 240 ms. The new rule is that a room friend beyond 270 m gets an update once a second, which is enough for a map marker. Outgoing frames are free, so the tuning targets incoming messages.

### Capacity estimate

Billed requests per player-hour = incoming messages × 3,600 / 20 + 6.5 connections:

| Player state | Incoming msg/s | Requests per player-hour |
|---|---|---|
| Driving alone | 0.67 | 127 |
| Parked or in menus | ≤ 0.1 (keepalive) | ≤ 25 |
| In company, measured average | 5.5–7.5 | 1,000–1,360 |
| In company, old client | 12 | 2,170 |

With about 98,000 requests usable a day (the rest is alarms and slack):

- **Everyone always together** (the busy-street worst case): about **72–98 player-hours a day**. The old client managed about 45.
- **Typical mix**, say 25% of the time near another player, 60% driving alone and 15% parked or in menus: about 380 requests per player-hour, so **about 250 player-hours a day**. That is, for example, 25 players online at once for 10 hours, or 60 at once for a 4-hour evening.
- **Mostly solo driving**: up to about 750 player-hours a day.
- **Concurrency** is limited by the daily budget, not by the host. 160 seats (the default cap) all in company would spend the day's requests in about 30–40 minutes.

When the requests run out, Cloudflare refuses Durable Object calls until 00:00 UTC. The Worker maps that error to `quota` (429 on `/drive`, 503 `{ "error": "quota" }` on `/api/online`). The game then says, in English and Bangla, that online play is full for today, and keeps driving solo. To watch the budget, open the Cloudflare dashboard → Workers & Pages → Durable Objects → Metrics.

## 7. Drive with friends (private rooms)

`POST /api/room` (same origin, needs a guest pass, `GUEST_RENAMES` limits it per guest) returns `{ code: "XXXX-XXXX-XXXX", expires }`. Codes are stateless and signed (`invite.js`). Twelve Crockford base32 characters carry the expiry hour mod 4096, a 24-bit random nonce and a 24-bit HMAC under `GUEST_TOKEN_KEY`. Nothing is stored, a guess succeeds about once in 2^24, and a code expires 24–25 hours after it is made. `GUEST_TOKEN_KEY_PREVIOUS` keeps codes working through a key rotation. `GET /api/room?code=` checks a code without touching the relay. `/drive?room=CODE` seats the guest in the room, `dhaka:room:<code>`, where members see their 11 nearest fellow members at any distance in the city and nobody else. A member who is paused or flying stays on the friends' roster as "away", with no position. The link `…/play/?room=CODE` opens the game with "Join friends" on the dock.

## 8. Anti-abuse without accounts (`plausibility.js`)

| Rule | Value |
|---|---|
| Vehicle kinds | `sedan`, `trail`, `cng`, `rickshaw`. Riders are `boat` (the water taxi), `metro`, `bus`, or a passenger in a hired `cng` or `rickshaw`, carrying only a position. Anything else is refused. |
| Top speeds (m/s) | Sedan 95, Highland 90, CNG 32, rickshaw 14, on foot 14, boat 25, metro 45, bus 30. A passenger in a hired CNG 55 and rickshaw 24, which covers the ride's ×4 fast-forward. A higher reported speed is clamped. |
| Movement | Each pose is checked against the last accepted one, using the server's clock. It must lie within the faster kind's top speed × elapsed time × 1.25 + 25 m, for both the body and the car. A walker's parked car may not slide away, however far the walker goes. A pose held up by the network is also measured from the two references before the last, with their own times. Every pose must also fit an anchor 2–4 s old, so the 25 m slack cannot add up across a burst of poses. |
| Rides | Boarding checks only the body: the car stays where it was parked. Getting off finds the car either where it was parked or brought along to the stop (the MRT, bus and water taxi bring it). No notice is needed for either, though the client sends one. |
| Teleports | Refused unless the client first sends `{ type: "travel", reason }`, where reason is one of restart, fly, metro, boat, bus, cng, rickshaw, garage, race or resume. An `away` also counts. Each notice excuses one jump within 20 s, and notices are rationed to 8 a minute. A notice past the ration is ignored, not struck. Only the jump after it is refused. An unknown reason is struck. |
| Client notices | `Publisher` in `deck/dhaka-online-rate.js` sends a notice before the first pose after a welcome, boarding or leaving a ride, an away longer than 15 s (a flight, a long pause), or any frame-to-frame jump (restart, garage, race reset). `journeys.test.mjs` replays every journey (rides, ×4 fast-forward, flights, `?start=` reloads, hidden tabs, renewals, network stalls and latency spikes) against the relay's own `judge`. All of them end connected with zero strikes. |
| Atlas | Every position must lie inside the regional atlas. |
| Violations | The pose is dropped (the car stays where it was) and the seat gets a strike, at most one a second. 8 strikes in a minute close the seat with `4004`, and the game shows "Disconnected for impossible driving". The check's state outlives a reconnect for 2 minutes, so hanging up cannot reset it. |
| Rate limits | Unchanged: 768-byte messages, a burst of 24 then 20/s (1008), 10 joins a minute per guest, `GUEST_ISSUES` per address and `GUEST_RENAMES`/`GUEST_JOINS` per guest. |

Names stay text-only. The filter (`deck/dhaka-names.js`) now covers more English slurs and sexual terms, and more romanised and Bangla-script insults. It folds Bangla spelling variants (nukta, chandrabindu, hasanta, long vowels) and leetspeak. It remains a short list, so a few false positives (any name containing "cunt", for example) are accepted.

## Safety bounds

| Bound | Value |
|---|---|
| Socket hosts | 1 by default (free plan). `DHAKA_SHARDS=16` restores upstream's 16, chosen by the first hex digit of the guest id. |
| Seats per host | 160 single-host (56 sharded); `DHAKA_HOST_CAP` up to 400. A full host refuses new seats with 503, and the client learns why from `/api/online`. A second tab replaces the first. |
| Districts | 1,100 m cells over the Gulshan/Banani core, 3,000 m over the regional atlas. In single-host mode they are kept in the host's memory. |
| Visibility | Enter within 240 m, leave beyond 270 m. Nearest 31 (desktop) or 12 (mobile). The closest 8 get every frame. Room members see each other at any distance. |
| Messages | 768 bytes each. A burst of 24, then 20/s. Over budget closes the socket with 1008. |
| Joins | 10 per guest per minute in the host. `GUEST_JOINS` adds 20/min at the edge. |
| Passes | `GUEST_ISSUES` allows 6 new passes/min per connection address, which goes to Cloudflare's counter and is never stored. `GUEST_RENAMES` allows 10/min per guest, shared with room codes. |
| Hidden | Paused, flying or replaying: the client sends `away` and the relay withdraws the position. A hidden tab sends `away`, then hangs up after 15 s. Riders show on the boat, train or bus. |
| Idle | 25 s without a message or keepalive ends the seat. Sockets renew every 8.5–9.5 minutes without a visible gap: the new socket takes over on its welcome. |
| Reconnect | Jittered backoff of 1, 2, 4, 8, 16, then 30 s. After a first failure, and every third, the client asks `/api/online` and falls back to solo on `quota`, `full`, an expired room, or six failures while unreachable. |
| Poses | See section 8. Unknown fields are dropped. |

The relay checks motion for plausibility, but it cannot prove it. Do not use it for ranked results.
