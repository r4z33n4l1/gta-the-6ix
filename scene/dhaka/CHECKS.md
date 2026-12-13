# Dhaka checks

The pull request checks in [`.github/workflows/dhaka.yml`](../../.github/workflows/dhaka.yml) only run [`ci.mjs`](ci.mjs). Run the same sequence locally from the repository root. It needs Exact at `e1d19108811792027266e7184f8c1d5321cf5aea` with [web setup and the game crate cache](../../docs/PIPELINE.md) ready, rustup, uv and `bun install --cwd scene --frozen-lockfile`.

```sh
EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs               # full sequence
EXACT=/path/to/expo-exact bun scene/dhaka/ci.mjs --skip-build  # reuse the last build
```

The runner stops at the first failing step:

1. `detector`: `check.mjs --self-test` renders blank, black, drawn and hollow-centre canvases in headless Chromium and confirms the blank-pixel detector classifies them.
2. `build`: `./play-city dhaka --rebuild --build-only`, into `target/cache/build/dhaka-drive`.
3. `unit`: `bun test scene/dhaka/` plus the shared edition tests, with `DHAKA_OUTPUT` set to the build.
4. `rust`, `contract`, `contract-web`: `bun exact.mjs test-rust`, `contract build app.contract --json` (must print `[]`) and `test web` in the staged build.
5. `arrivals`: `scene/editions/pins.mjs` against the packaged deck.
6. `browser`: serves `target/web-dist` on 127.0.0.1:8815 and runs `check.mjs`.

The browser check pins the clock to 15:00 and clear weather, then takes fixed-camera screenshots of the 3D canvas with the HUD hidden. It fails if the whole canvas or its centre third looks blank (few colours, flat luminance, one dominant colour, no edges). It drives with real keys to 20 km/h, steers, brakes to a stop and requires at least 15 m of travel, a heading change and a changed view, then restarts and checks the spawn again. Any request outside the local server, page error, console error or HTTP error fails the run.

Artifacts stay after every run: `target/ci/dhaka/summary.json`, `logs/` for each step, `detector/` and `browser/` screenshots with `report.json`, and the build in `target/cache/build/dhaka-drive/target/web-dist`. On GitHub they are uploaded as the `dhaka-<pr>-<attempt>` artifact.

While `./play-city dhaka` is serving, run only the browser check with `bun scene/dhaka/check.mjs` (add a URL or `--out <dir>` as needed).
