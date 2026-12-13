# Mounting Dhaka online play in the site Worker

Multiplayer ships as an update to the solo `*.workers.dev` Worker in `scene/dhaka/site/`. This folder holds the server half. It contains guest passes, the relay Durable Objects and their tests. The game half is in `scene/dhaka/deck/` (`dhaka-online.js`, `dhaka-online.css`, `dhaka-guest.js`, `dhaka-names.js`). The game stays solo and offline until a player presses **Play online**. A Worker without the steps below answers `503` or `404`. The game then shows "Online play isn't available" and keeps playing solo.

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

`isOnlinePath` matches `/api/guest` and `/drive` only. `handleOnline` sets its own `Cache-Control: private, no-store` headers. It refuses plain `http:` except on localhost.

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
bun test --timeout 60000 scene/dhaka/online/   # unit tests + two-guest relay via `wrangler dev --local`
DHAKA_ONLINE_RELAY=0 bun test scene/dhaka/online/   # skip the wrangler test
```

After deploying, check the endpoints:

```sh
curl -si https://<worker>.workers.dev/api/guest                     # 401 {"error":"none"}
curl -si -X POST https://<worker>.workers.dev/api/guest \
  -H 'Origin: https://<worker>.workers.dev' -H 'Content-Type: application/json' \
  -d '{"name":"Gulshan Ghost"}'                                       # 200 + Set-Cookie __Host-dhaka-guest
```

Then open `/play/` in two browsers, press **Play online** in each and drive within about 240 m of each other near Gulshan 1.

## Safety bounds (unchanged from upstream unless noted)

| Bound | Value |
|---|---|
| Socket hosts | 16, chosen by the first hex digit of the guest id |
| Seats per host | 56. A full host refuses new seats with 503. A second tab replaces the first. |
| Districts | 1,100 m cells over the Gulshan/Banani core, 3,000 m over the regional atlas (Dhaka-specific) |
| Visibility | Enter within 240 m, leave beyond 270 m. Nearest 31 (desktop) or 12 (mobile). The closest 8 get every frame. |
| Messages | 768 bytes each. A burst of 24, then 20/s. Over budget closes the socket with 1008. |
| Joins | 10 per guest per minute in the host. `GUEST_JOINS` adds 20/min at the edge. |
| Passes | `GUEST_ISSUES` allows 6 new passes/min per connection address, which goes to Cloudflare's counter and is never stored. `GUEST_RENAMES` allows 10/min per guest. |
| Hidden | Paused, in transit, flying or replaying. The client sends `away`, and the relay withdraws the position. |
| Idle | 25 s without a message ends the seat. Sockets renew every 9–10 minutes. |
| Poses | Must lie inside the regional atlas. Only `sedan` and `trail` with a garage paint are accepted. Other fields are dropped. |

The relay trusts client motion. Do not use it for ranked results.
