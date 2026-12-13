# GTA: The Dhaka landing page

A single self-contained page for the local Dhaka edition. It runs on loopback only, makes no network requests and uses no third-party assets.

```sh
bun scene/dhaka/landing/serve.mjs   # http://127.0.0.1:8816/
```

**Play locally** goes to `/play/`, which redirects to the local Dhaka game at `http://127.0.0.1:8815/`. Start that game with `./play-city dhaka` in another terminal. The page still loads if the game is not running yet.

| Setting | Default | Notes |
| --- | --- | --- |
| `DHAKA_LANDING_PORT` | `8816` | `0` picks a free port. The server always binds `127.0.0.1`. |
| `DHAKA_GAME_URL` | `http://127.0.0.1:8815/` | Must be a loopback `http` or `https` URL. Anything else stops the server. |

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The page. Inline CSS and inline SVG, no scripts, system fonts. |
| `serve.mjs` | Bun server. Serves `/` and redirects `/play/`; every other path is a 404. |
| `landing.test.mjs` | Content, privacy and server checks. Run `bun test scene/dhaka/landing`. |

The server sends a Content-Security-Policy of `default-src 'none'` with inline styles and `data:` images only, and the page carries the same policy in a meta tag, so it stays offline when opened straight from disk.

## Artwork and credits

The sunset skyline, bus, CNG auto-rickshaw, pedal rickshaw, route diagram, district cards and Bangla signs are original hand-coded SVG made for this page. They are not traced from photographs and do not reuse the Toronto edition's artwork, wordmark, fonts, audio or video. The landmarks are generic silhouettes and the route diagram is stylized and not to scale.

The page credits the original open-source game by Rami Maalouf (MIT) and © OpenStreetMap contributors under the Open Database License 1.0, which will cover the Dhaka map data. See [NOTICES.md](../../../NOTICES.md).

Everything on the page beyond the credits describes planned features: the Gulshan 1 Circle to Banani Road 11 drive, the atlas destinations (Hatirjheel, Tejgaon, Dhanmondi, Old Dhaka), monsoon weather, Bangla signs, buses, CNGs and pedal rickshaws. Update the copy as each one ships.

## Hosted version

The `<!-- hosted:status -->`, `hosted:actions`, `hosted:run` and `hosted:credits` comments mark the regions that the public site replaces. That site has a Play link to `/play/`, the trailer, a controls summary and full credits. See [`../site/README.md`](../site/README.md). Keep each marker exactly once when editing this page. `bun test scene/dhaka/site` fails if one goes missing.
