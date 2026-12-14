# GTA: The Dhaka on a local Mac

The Dhaka pack lives in [scene/dhaka](../scene/dhaka/). It uses the same regional game builder as Beirut and Dubai. The input survey, rendered district, airport, storage namespace and web identity belong to Dhaka. The root game and its baked Toronto mesh stay separate.

## Prepare the web toolchain

Use Bun 1.4.2 or a compatible 1.4 release, Rust through rustup, Git and uv. Run these commands from this repository. The clone is only needed once. If an existing Exact checkout is used for other work, give this pinned copy its own directory.

```sh
export PATH="$HOME/.cargo/bin:$PATH"
export EXACT="$PWD/../expo-exact"
export EXACT_FEEDBACK=0
git clone --filter=blob:none https://github.com/expo/exact.git "$EXACT"
git -C "$EXACT" checkout --detach e1d19108811792027266e7184f8c1d5321cf5aea
(
  cd "$EXACT" || exit 1
  bun scripts/exact.mjs setup --platform web
  bun scripts/exact.mjs setup --check --platform web
  bun -e 'import {sdkFetch} from "./game/app/shells.mjs"; const r=sdkFetch(); if (!r.ok) throw Error(r.message)'
)
bun exact.mjs --help
bun install --cwd scene --frozen-lockfile
```

The web setup avoids the native Hermes download. The extra fetch fills the game SDK's separate Cargo cache before Exact goes offline. If Cargo reports an unknown command beginning with a plus sign, check that the rustup proxy at `$HOME/.cargo/bin/cargo` precedes Homebrew's Cargo. The first build also downloads the Python wheels specified by the geometry scripts. Subsequent local play needs no map service, traffic feed, API key or account.

## Build and drive

```sh
./play-city dhaka --rebuild --build-only
./play-city dhaka --no-open
```

Open [the game](http://127.0.0.1:8815/). To use the separate start page, run `bun scene/dhaka/landing/serve.mjs` in another terminal and visit [the landing page](http://127.0.0.1:8816/). Both servers bind to loopback. Stop each with Control-C. The launcher reuses an existing build by default. After editing the pack, choose the rebuild that covers the change.

| Change | Command |
| --- | --- |
| Survey, district footprints, lake edges, baked shops, geometry code | `./play-city dhaka --rebuild --build-only` |
| Rust gameplay, Contract, route, atlas, JS models, fonts, CSS, signs, packaged landing page | `./play-city dhaka --refresh --build-only` |
| Standalone start page | Restart `bun scene/dhaka/landing/serve.mjs` |

Start at Gulshan 1 Circle. Use **W/S** for throttle and brake, **A/D** to steer, **Space** for the handbrake, **E** to walk or get back in and **C** for the camera. Keep left. **M** opens district routes and events. **O** opens the regional atlas. Select a destination and choose **Drive here**. Click the clock to set the time or toggle **Monsoon**. **N** cycles time presets. Turn on sound for horns, rickshaw bells and rain. **Z** sounds the horn and **Shift+O** opens the local radio.

## From the map to the game

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See the [district source notes](../scene/dhaka/README-sources.md) and [regional source notes](../scene/dhaka/region/README-sources.md) for input versions, filters and regeneration. The derived datasets live in Git. Playing and testing a checkout uses these files directly.

The origin is 23.7806° N, 90.4168° E. Distances are metres. The game uses X south and Z west. The Blender survey uses X south and Y east. Negate the second horizontal coordinate once at the boundary. A vehicle facing heading `h` advances along `(sin(h), -cos(h))` in game coordinates.

1. The district survey records street centre lines, widths, directions, building footprints, parks and water. [stage.mjs](../scene/editions/stage.mjs) copies this survey and the Python builder into an independent directory. [landmarks.py](../scene/dhaka/landmarks.py) adds shopfronts, awnings and rooftop tanks.
2. The Python scripts run under uv with Blender's Python module. The outputs include the street mesh, district graph and footways. The mesh keeps the engine filename `deck/bremner.glb` inside the Dhaka build. The root Toronto file is never used as the Dhaka mesh.
3. [game.mjs](../scene/editions/game.mjs) stages the shared logic, Contract and rendering code. It copies city files into a flat deck so the city modules can import their shared neighbours. [region.mjs](../scene/editions/region.mjs) generates the height grid, airport information and spawn data used by both renderer and simulation. The wider atlas uses simpler buildings and roads than the central survey.
4. [collisions.mjs](../scene/collisions.mjs) turns the baked district into Rust collision geometry. [logic/src/lib.rs](../logic/src/lib.rs) owns simulation state. [app.contract](../app.contract) binds controls and the HUD. The web deck draws the world, extends the menus and feeds input to the game.
5. Exact generates the host workspace under `.shells/` and compiles the staged game to WebAssembly. The local web root is `target/cache/build/dhaka-drive/target/web-dist/` unless `DRIVE_BUILDS` selects a different build directory. Edit the sources in the repository. The next build replaces staged files.
6. [compress.mjs](../scene/dhaka/compress.mjs) shrinks the web root's downloads from about 140 MB to 30 MB. It Draco-encodes the district and car meshes, re-encodes the photographs as quality 90 JPEG and gzips the radiance skies under their own names. The build directory keeps the plain district model that `collisions.mjs` and `airspace.mjs` read. The page decodes Draco in workers with the decoder in `deck/draco/`. It needs the scene dependencies (`bun install --cwd scene`).

## Assets and privacy

[The media allowlist](../scene/editions/dhaka.mjs) admits the CC0 Mint sedan and crossover and selected Poly Haven textures and skies. The audit checks the staged deck for unknown media, recordings and excluded branding. Rickshaws, CNGs, buses and landmarks are drawn procedurally. The radio and street sounds use Web Audio. Traffic levels are authored for gameplay. The Bengali font files ship with their [SIL Open Font License](../scene/dhaka/deck/dhaka-bangla-OFL.txt). Retain the [MIT license](../LICENSE), [notices](../NOTICES.md) and visible OpenStreetMap credit.

Dhaka has a separate app id, `com.exact.dhaka-drive`. It runs without Observe, phone pairing, live positions, live weather or radio streams. The start page makes no third-party requests. Building from a fresh checkout does contact dependency registries.

## Verification

Stop the local game first to free port 8815. Run the same checks as the [pull request workflow](../.github/workflows/dhaka.yml) with `bun scene/dhaka/ci.mjs`. For an unchanged, already packaged build use `bun scene/dhaka/ci.mjs --skip-build`. See [CHECKS.md](../scene/dhaka/CHECKS.md) for the individual checks and output paths. Use `bun test --timeout 120000 scene/` to include the other cities' regression suites.

For a focused Exact pass after staging, run the following from the repository root. The city opens directly on the world canvas. The input target is `world`.

```sh
cd target/cache/build/dhaka-drive
bun exact.mjs test-rust
bun exact.mjs contract build app.contract --json
bun exact.mjs test web
bun exact.mjs agent web --size 1280x720 "type world key ArrowUp for 800" "screenshot drive.png"
```

Contract should print `[]`. Check the browser report and screenshots as well as the exit status. The detector checks the central third of the canvas separately so a visible HUD around a missing scene cannot pass. Keep generated screenshots, build products, local paths, caches and any credentials out of source control.
