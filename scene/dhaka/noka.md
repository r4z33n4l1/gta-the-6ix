# Nokas and the lakebed

A noka is the long wooden country boat of Bangladesh. In the game you hire one from a majhi (boatman) at a ghat. You can row it yourself, or let him row you to another ghat. From the boat you can lower a glass-bottomed diving bell to the bed of the lake.

## Ghats

| Ghat | Water | Beside |
|---|---|---|
| Police Plaza Ghat · পুলিশ প্লাজা ঘাট | Hatirjheel Lake | the Police Plaza water taxi jetty |
| FDC Ghat · এফডিসি ঘাট | Hatirjheel Lake | the FDC jetty |
| Rampura Ghat · রামপুরা ঘাট | Hatirjheel Lake | the Rampura jetty |
| Gulshan Lake Ghat · গুলশান লেক ঘাট | Gulshan-Badda Lake | the Gulshan Lake jetty |
| Banani Lake Ghat · বনানী লেক ঘাট | Banani Lake | a lakeside street off Road 16 |
| Sadarghat Noka Ghat · সদরঘাট নৌকাঘাট | Buriganga | Sadar Ghat |

Hatirjheel and Gulshan-Badda Lake join where the water taxi passes between them, so the majhi rows between any of the first four ghats. Banani Lake and the Buriganga each have one ghat. There the ride goes round to the far shore and back.

## Data

`water/noka.mjs sources <district.json>` writes `water/noka-sources.json` from a built district. It holds Banani Lake's outline, the streets that cross the lakes at grade (on the Hatir Jheel Link Road and Gulshan Avenue by Police Plaza) and each ghat's berth, heading and landing. A berth is open water 4 to 12 m off the bank, clear of the taxi fairway, with room for a noka along the bank. `water/noka.mjs` then bakes the following into `deck/noka-waters.js` for the deck and `noka_water.rs` for Rust, with the same numbers in both:

- those sources
- the OpenStreetMap water from `deck/water-routes.js`
- every Hatirjheel bridge's soffit every 2 m along its line, from `deck/landmarks.js`
- columns every 24 m under the raised road decks, wherever the column stands in water more than 3 m from the bank, 16 m from a taxi fairway and 30 m from any berth
- the Buriganga's downstream line, along the launch fairway

`noka.test.mjs` fails when the baked files are stale.

## Code

| File | Role |
|---|---|
| `deck/noka-physics.js` | The waters (`createWaters`), the fixed-step boat (`stepNoka`), the majhi's course planner (`planCourse`, A* on a 4 m grid of open water, then string-pulled) and his autopilot (`majhi`). It has no rendering, clock or trigonometry in the step. |
| `noka.rs` | The Rust twin of the step and the waters, in f64, staged into `logic/src` (dhaka's `gardiner.rs` names it, for tests only). It pins golden runs that `noka.test.mjs` reproduces bit for bit. |
| `deck/noka-water.js` | `nokaWorld()`, the exact waters the noka collides with (and `noka.rs` reads), and the ghats. It re-exports `waterAt` from [water-physics.js](water-physics.md), which gives the current, the depth for the pole, and whether a lake or pond is deep enough to dive. |
| `deck/noka-rental.js` | The majhi, his bilingual lines and the hire. It uses `haggle.js`'s bargain with a boatman's lines. The hire is paid once, up front, from the shared wallet. |
| `deck/noka-model.js` | The original procedural noka and its parts: a tarred bottom, oiled planking, an upswept stem and stern, painted bands and diamonds, thwarts and a steering oar. Options are a woven chhoi, sweeping oars, a lagi pole or a shallow engine. It also builds the crew and the bamboo ghat walks. |
| `deck/noka.js` | Hiring, rowing, riding, cameras, docking and the dive, joined to the street, the DOM and the wallet. `deck/transit.js` creates it. **B** and the Transit button pick the nearest of a taxi jetty, a noka ghat, an MRT station or a bus stop. |
| `deck/underwater.js` | The lakebed. It is loaded with `import()` only when the player dives, and drawn through `transit.underground()` in place of the city. |
| `noka-check.mjs` | The browser check (see [CHECKS.md](CHECKS.md)). |

## Physics

All values are SI. A loaded noka masses 420 kg. Drag is 40u + 50u|u| along the hull and 420w + 300w|w| across it, and the keel holds the boat to its heading. The hull feels the water's velocity relative to the current. Wind pushes on the crew, the ends and the canopy, more on a chhoi. A pair of oars peaks at 300 N per side, in a triangular pulse over a 1.5 s stroke, for about 2 m/s. Pulling one oar turns the boat. Backing the other spins it in place. A lagi pushes harder over a 2.2 s stroke but needs the bottom: its grip fades from 1.7 m of water to none at 3.2 m. The shallow engine gives 1,100 N ahead and half that astern, for about 4.3 m/s. Its rudder steers in proportion to the water flowing past.

Eight hull points are checked every step: the stem, the stern, both sides amidships and the four quarters. The boat is blocked on a bank, a street at grade, a pier, or a bridge whose soffit is lower than the boat's height plus 0.15 m. The canopy sets that height: 1.45 m for oars and engine, 1.5 m for the pole and 1.85 m for the chhoi. If the next step would put any point on an obstacle, the boat bounces off with 30 % restitution and loses 15 % of its speed. It tries the turn and the move separately. The boat never leaves open water, and Rust tests drive into every bank at full throttle to check it. The raised decks clear even the chhoi over the middle of their span. Their ends, and the at-grade West and Rampura bridges, stop it.

## The lakebed

There are two ways down. From a stopped noka over at least 1.8 m of lake or pond (by `waterAt().depth`), **V** lowers the glass-bottomed bell. A swimmer (see [water-physics.md](water-physics.md)) who holds Space to dive in the same depth sees **Explore the lakebed · V**. That takes the same bed as a guided dive behind a mask, and **Esc** or **V** brings them back up beside where they went down.

The bed is 150 m across. It lies at the shared query's depth under the drop (at least 1.8 m), with silt in value-noise hummocks about half a metre high. Caustics are shaded into the silt, the footings and the columns. Other features:

- light shafts and the surface seen from below
- 420 swaying weed blades
- 36 fish in three schools
- 900 drifting motes
- green-brown exponential fog
- a porthole vignette

The sights are an old rickshaw wheel, a scatter of bottles, a tyre, drain pipes, a clay pot, a tin plate and a sunken noka (the same model, weathered green). The footings and columns of any bridge piers within 80 m stand where the piers do. Otherwise there is one old footing. A seed from the dive spot makes the same spot lay out the same bed. The bell descends for 3 s, then tours the sights. Keys take over until they rest for 6 s. The bell stays within 58 m of the drop, between the bed and the surface.

## Multiplayer

A noka rider shares `{ travel: "noka", x, z }` once a second, as the other riders do. The relay accepts `noka` as a travel (`online/districts.js`), excuses the boarding jump with a `noka` notice and checks speed against `maxSpeed.noka = 24` m/s. That limit covers a majhi's ride at ×8 with headroom. Peers see "on a noka · নৌকায়". A dive withdraws the position, like a pause.

## Known gaps

- The noka collides against its own baked waters, the same numbers Rust tests. Depth and current come from the shared water query, whose banks shelve faster. The two agree on every ghat and both treat the clipped boat water's edge as a bank.
- While the player rows, `water-effects.js` stands down (it runs only when no transit is active), so the hired noka throws no splashes and the swimmers pause. Swimmers keep clear of the moored nokas through `transit.boats`.
- Depth is a shore-distance profile, not survey data, and lakes have no current.
- The district draws Banani Lake at −1.22 m. The noka's own surface at −0.12 m is laid over it, as the water taxi's is over Hatirjheel.
- Moored nokas at a ghat are scenery. The hired boat does not collide with them.
- The lakebed is the same procedural bed at every lake. Only the piers and the seed change.
