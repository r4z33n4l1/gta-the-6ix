# Dhaka water physics

The lakes, the rivers, the park ponds and street floods all answer one query. Cars go into the water and swimmers swim in it. This page is the contract for code that builds on the water, such as noka rides or an underwater area. Keep the names and fields below stable. Add new fields and kinds; don't rename or remove any.

The boats themselves are covered in [water.md](water.md).

## The query

```js
import { waterAt } from "./water-physics.js"; // scene/dhaka/deck/water-physics.js

waterAt(x, z, floods?) // → { wet, surface, depth, flow: [x, z], kind, deck, area }
```

| Field | Meaning |
|---|---|
| `wet` | `true` over mapped water or standing floodwater. Dry points return the frozen `DRY` object, so you can compare it by reference. |
| `surface` | The water surface height in world metres. The detailed core's lakes are drawn at −0.85 and the boat water at −0.12. Where both cover a point, the higher surface is the one you see, so that one wins. For a flood, the surface is relative to the street (its depth). |
| `depth` | Metres from the surface to the bed. The bank shelves from `SHORE` (0.3 m) at the mapped edge and gets `SLOPE` (0.35 m) deeper per metre out. It stops at the area's own depth: 3 m for a lake, 2 m for a pond, 6 m for the river. |
| `flow` | The current in m/s, as `[x, z]`. Only the Buriganga flows, east-south-east at about 0.36 m/s mid-river, and slower in its shallows. |
| `kind` | `"lake"`, `"river"`, `"pond"` or `"flood"`. Rust stores the kind as its index in `KINDS`, and 255 when dry. |
| `deck` | `0` for open water, `BRIDGE` (1) under a road bridge or footbridge, `JETTY` (2) on a pontoon or its gangway. Walkers and cars stay dry on a deck. A swimmer passes under a bridge and climbs out onto a jetty. |
| `area` | The area's id, such as `hatirjheel-lake-0`, `buriganga` or `core-63`. |

`floods` is the hazards list as deck/dhaka-hazards.js sends it to Rust (`f,x,z,radius,level;…`, parsed with `parseFloods`). Flood water only counts where no mapped water is.

The module also exports `makeWater(areas, decks)` to build the same query over your own areas, as the tests do. It exports the thresholds that the simulation uses too:

| Constant | Value | Use |
|---|---|---|
| `WADE` | 0.25 m | A walker slows from here, to half pace by `SWIM`. |
| `SWIM` / `UNSWIM` | 1.15 / 0.95 m | Start swimming at or above `SWIM`. Stand up again below `UNSWIM`. |
| `CAR_FLOAT` | 0.7 m | A car going this deep goes in and stalls. |
| `DIVE` | 1.6 m | A full dive takes the swimmer's eye this far under. `deepest(depth)` is the deepest dive (0 to 1) the water allows. |
| `SWIM_FEET`, `SWIM_EYE` | 1.36, 0.32 m | A swimmer's feet hang 1.36 m below the surface and their eye is 0.32 m above it. |
| `FLOAT`, `SETTLE` | 3 s, 9 s | A car floats for `FLOAT` seconds and has settled by `SETTLE`. `carSink(t)` gives how far below the surface it sits. |

## The same data in Rust

`logic/src/water.rs` runs the same algorithm in f32: point in polygon (even-odd over all rings), distance to the bank, then the decks. It uses no transcendental functions, so it is deterministic. `Lakes::default().at(x, z, flood)` returns a `Water { wet, surface, depth, flow, kind, deck }`.

The data is generated once, by [`water/areas.mjs`](water/areas.mjs), into two files:

- `deck/water-areas.js`: `AREAS`, `DECKS`, `SITES` (where swimmers gather) and `PROBE` (a clear street facing the Gulshan lake, used by the tests).
- `water-data.rs`: the same numbers. Staging copies it to `logic/src/water_data.rs`. Other cities ship the empty `logic/src/water_data.rs`, which makes every point dry.

`water/parity.csv` holds about 470 answers from the JS query. `water-physics.test.mjs` checks the deck against them, and `water-tests.rs` checks Rust against them.

Regenerate both files with `bun scene/dhaka/water/areas.mjs [path/to/district.json]`. The default path is `$DHAKA_OUTPUT/deck/district.json`. Run it after the survey, the boat water (`water/collect.py`) or the Hatirjheel bridges change.

| Source (© OpenStreetMap contributors, ODbL) | Areas |
|---|---|
| A build's `deck/district.json` `water`: the survey's water minus the roadway | The Gulshan, Banani and Baridhara lakes in the detailed core, and 8 park ponds. Anything within 320 m of Gulshan Lake Park takes its name. |
| `deck/water-routes.js` `water`, clipped to 300 m around the boat routes | Hatirjheel, Gulshan-Badda Lake and the Buriganga |
| `region/world.json.gz` roads, the district's roads and the Hatirjheel footbridges in `deck/landmarks.js` | 67 bridge decks |
| The boat network's jetties | 10 jetty decks, each from the berth up to the landing |

In total there are 72 areas with 2,499 vertices, about 16 KB gzipped. The Turag is not in the extract, so it has no water yet.

## In the simulation

`Driver` in `logic/src/physics.rs` uses the query every tick, except on the expressway or inside a building:

- **Cars.** Shallow water adds drag, the same as a flood. A car that reaches `CAR_FLOAT` goes in. The splash takes 55% of its speed and adds a knock. After that the engine is dead (rpm 0), the water slows the car quickly, and a river carries it slowly downstream. It cannot drive or drift back onto the bank. It floats for 3 s and has settled by 9 s. You can get out and swim, but you can't get back in. A restart builds a new, dry car.
- **On foot.** Walkers slow down in the shallows and start swimming at `SWIM`. A swimmer turns at 1.7 rad/s and swims at up to 1.25 m/s forward or 0.5 m/s back, and the current moves them too. Holding Space (the brake) dives at 0.9/s, down to what the depth allows, and letting go surfaces at 0.7/s. A swimmer climbs out where the water is shallower than `UNSWIM`, at any bank, or onto a jetty. Standing still in deep water starts the swim on the next tick.
- **Bridges.** On a bridge deck, a walker or car stays dry, and a swimmer swims underneath.

In the core, the lake polygons are no longer collision walls. `scene/collisions.mjs` keeps them out of `BUILDINGS` whenever the staged deck has `water-areas.js`. Every other city still treats its water as a wall.

Rust publishes `water` as `swim,dive,surface,depth,kind,sunk,carSurface,splashes`, or as an empty string while everything is dry. `splashes` counts every entry into the water. `parseWaterPose` reads it.

## In the deck

| File | Role |
|---|---|
| `deck/water-physics.js` | The query and the constants. It has no three.js and no DOM. |
| `deck/water-effects.js` | Sets `pose.carY` (afloat, settling) and `pose.roadY` (wading, or a swimmer's feet) before the camera rig reads the pose. It draws pooled splashes (one `Points` draw call, 288 drops) and ripples and foam (one mesh, 40 quads), with a wake behind each moving boat near the camera. It plays synthesized splash, stroke and "glug" sounds through `sound.voice()`. The surface-held swim camera follows the swimmer, and dragging the view switches back to free look. While diving it adds an underwater tint. |
| `deck/swimmers.js` | Daytime swimmers at Gulshan Lake Park (4), Hatirjheel (3) and Gulshan Lake (3). They do lengths and tread water. They keep 22 m from boats and 5 m from the player. Nobody swims before 07:00, after 17:30 or in the rain or the monsoon. Each site has its own seeded random stream. |
| `deck/pedestrians.js` | `p.swim = { stroke, motion, dive }` draws the pedestrian rig swimming. `motion` 0 is treading water upright and sculling. `motion` 1 is a front crawl with a flutter kick. `createPeople` takes a size for small groups like the swimmers. |
| `gameplay.js` | Mounts the water and passes the hazards string on. `gameplay.waters` is the mounted object, with `waterAt` (floods included), `splash(x, z, size)` and `swimmers`. |

The hooks in `deck/city.js` are `gameplay.water(pose, dt, { camera, transit, sound, hour, sky })` before the rig, and the existing `gameplay.camera` after it. `transit.boats` lists the boats drawn near the eye, with position, direction, surface, wake and hull length.

## Online

A swimmer's pose carries `swim`, their dive from 0 to 1, and `roadY` is their feet. `online/districts.js` lists `swim` in `strokes` and accepts it only on foot. `online/plausibility.js` gives swimmers the `swim` speed class: 6 m/s, against 14 for a walker. Peers draw swimmers with the same rig, and leave the swimmer's car on the ground.

## Checks

- `bun test scene/dhaka/water-physics.test.mjs`: the query, the decks, the probe, JS and Rust parity, and swimmers staying on the surface and clear of boats.
- `scene/dhaka/online/*.test.mjs`: the relay accepts swimmers at a swimming pace. It refuses a swim on a driven car or out of range, and a swimmer moving at car speed.
- `rustc --test logic/src/water.rs`: the Rust query on its own. `physics.rs` tests cover a car driven into a lake, a swim to the bank, a dive, climbing onto a jetty and crossing a bridge. `water-tests.rs` runs the same through the real Gulshan lake and a restart.
- `bun scene/dhaka/water-check.mjs [url] --out dir`, in CI's `water` step, takes these screenshots in order: `car-splash`, `car-settled`, `swimming-player`, `diving`, `climbed-out-jetty` and `npc-swimmer`.

## Known gaps

- Depth is modelled from the distance to the bank, not surveyed.
- Where the boat water is clipped to its 300 m box, the clipped edge also counts as a bank.
- Everything walkable is 2D. A swimmer can climb out at any bank, including the 0.85 m concrete edge of the core's lakes.
- The cars in the water are only the player's. Street traffic stays on its lanes, and parked cars that get shunted into the water don't float.
- Peers see a swimmer's car parked on the ground, not afloat.
