# Dhaka checks

The pull request checks in [`.github/workflows/dhaka.yml`](../../.github/workflows/dhaka.yml) only run [`ci.mjs`](ci.mjs), split into parallel Linux jobs with `--steps`. Run the same sequence locally from the repository root. It needs Exact at `e1d19108811792027266e7184f8c1d5321cf5aea` with [web setup and the game crate cache](../../docs/PIPELINE.md) ready, rustup, uv and `bun install --cwd scene --frozen-lockfile`.

```sh
EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs               # full sequence
EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs --skip-build  # reuse the last build
EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs --steps stage,rust,contract --reuse-geometry  # one slice
```

`--steps` takes any of `launcher, detector, geometry, build, stage, unit, rust, contract, contract-web, arrivals, browser, transit, bridges, gameplay, noka` and runs them in that order. `geometry` stages the Blender meshes alone, and `stage` stages the game without the wasm build. `--reuse-geometry` keeps meshes already staged in the build folder (`./play-city dhaka --refresh`). `--part <name>` writes `summary-<name>.json` instead of `summary.json`, and the workflow's `artifact` job merges the parts.

The checks run in order and stop on the first failure.

1. `launcher` links the pinned checkout. Then `detector` runs `check.mjs --self-test` renders blank, black, drawn and hollow-centre canvases in headless Chromium and confirms the blank-pixel detector classifies them.
2. `build` runs `./play-city dhaka --rebuild --build-only`, into `target/cache/build/dhaka-drive`.
3. `unit` runs the Dhaka and shared edition suites, including traffic, weather, staged lane arrivals, font licenses and the packaged media inventory. It sets `DHAKA_OUTPUT` to the build.
4. The staged build runs `bun exact.mjs test-rust`, `contract build app.contract --json` (must print `[]`) and `test web` in the staged build.
5. `arrivals` runs `scene/editions/pins.mjs` against the packaged deck.
6. `browser` serves `target/web-dist` on 127.0.0.1:8815 and runs `check.mjs`.

The browser check pins the clock to 15:00 and clear weather, then takes fixed-camera screenshots of the 3D canvas with the HUD hidden. It fails if the whole canvas or its centre third looks blank (few colours, flat luminance, one dominant colour, no edges). It drives with real keys to 20 km/h, steers, brakes to a stop and requires at least 15 m of travel, a heading change and a changed view, then restarts and checks the spawn again. The check switches Monsoon on and off, routes to Dhanmondi and takes a second fixed view there. It also loads the phone assets at 390 × 844 and checks that the OpenStreetMap credit stays visible. An external request, socket, page error, console error or HTTP error fails the run.

Each run saves `target/ci/dhaka/summary.json`, `logs/` for each step, `detector/` and `browser/` screenshots with `report.json`, and the build in `target/cache/build/dhaka-drive/target/web-dist`. On GitHub every job hands its part to the `artifact` job, which uploads one `dhaka-<pr or branch>-<attempt>` artifact with the same layout and a merged `summary.json`.

The `water` step runs [`water-check.mjs`](water-check.mjs). It drives a car into the Gulshan lake, gets out, swims and dives, climbs out at the Gulshan Lake jetty and swims up to a daytime swimmer, with a screenshot of each. See [water-physics.md](water-physics.md).

`noka` runs [noka-check.mjs](noka-check.mjs). It hires a noka with the shallow engine at the Police Plaza ghat and checks the wallet pays the agreed hire. It steers with the keys along the game's own course, under the link road or plaza road deck. Then it dives to the lakebed (the dive's module must load only then), surfaces, comes alongside the ghat and steps ashore. Every step is photographed and must render. `--fps 4` also samples frame rates while rowing and underwater at 4× CPU throttle.

While `./play-city dhaka` is serving, run only the browser check with `bun scene/dhaka/check.mjs` (add a URL or `--out <dir>` as needed).
