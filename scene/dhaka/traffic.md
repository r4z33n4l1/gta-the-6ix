# Dhaka street traffic and crowds

Dhaka's streets are drawn by its own deck modules (`scene/dhaka/deck/`). The shared deck only
gains hooks that stay inert unless the Dhaka `place` sets them.

## The model

**Vehicles** (`fleet.js`, driven by the shared `deck/traffic-flow.js`)

- The street holds up to `MAX.vehicles` (184) poses. `place.trafficTarget` sets how many are on
  the road from the density setting and the hour's traffic activity (`activity-profile.js`,
  peaking at 1.6 in the evening rush). Late night thins to about a quarter of the rush.
- A vehicle's kind depends on its road class (`street.js` `roadClass`) and the hour (`fleet.js`
  `MIX`):
  - **main** roads (divided avenues, wide one-ways): CNGs, buses, cars and motorbikes, with a
    few human haulers (legunas), and rickshaws at 5%.
  - **side** roads: about 57% rickshaws.
  - **lane** (under 4.6 m): almost all rickshaws.
  - Goods trucks are 1 to 2% by day and five times that from 22:00 to 05:00.
- Loose lane discipline (`fleet.js` `lateral`). Each vehicle drives off its lane centre by
  `lateral`, positive toward the left kerb:
  - rickshaws hug the kerb;
  - motorbikes ride the lines between lanes, so they filter past queues;
  - buses keep near the kerb;
  - the rest spread across the lanes of wide roads.
- Spacing uses each kind's oriented footprint (`halfLength`, `halfWidth`). A footprint vehicle
  never steps into a new overlap with any neighbour; one already tangled may still drive clear.
- Each frame `fleet.observe` sets every vehicle's pace from its cruise speed:
  - main roads at the rush crawl in jam waves that run back through the queue at about 5 m/s;
  - buses dwell 6 to 15 s at the survey-derived stops, and anywhere every few hundred metres, but
    never within 45 m of the player (one already standing within 25 m moves off), where a bus
    would fill the camera;
  - rain and the monsoon slow everyone.
- The transit buses (`bus.js` `busFlow`, the timetabled routes ridden from `rides.js`) share the
  street. A bus holds back from whatever is in its lane ahead and then makes up its time at up to
  9 m/s. It keeps 5 m to street traffic and to other buses, at a stop too, and stops 13 m behind
  the player's car, clear of the chase camera. Street traffic yields to the buses the way
  Toronto's yields to streetcars (`rides.vehicles` as `trams`). For the first minute of a session
  no bus but the one being ridden is shown within 160 m of the spawn, so the first views are the
  same every run. The bus being ridden keeps its timetable. `buses.test.mjs` checks the gaps.
- A packed junction can knot into a circular wait. Dhaka retires vehicles stuck for 40 s once
  they are 60 m from the player, and fresh ones spawn behind.
- Horns: `street-synth.js` `hornRate` keeps rising past four waiting vehicles, up to 4.6 calls
  a second (5.75 in the wet).

**Crowds** (`crowd.js`, figures in `people.js`)

- They sit beside the shared walkers (`pedestrians.js`), which keep their detailed figures and
  car impacts. `place.createCrowd` wraps the walkers and returns the same interface.
- Footpaths are the build's `footways.json` walks when present. Otherwise they are derived from
  the surveyed roads (both sides of two-way roads, the outer kerb of one-ways) and broken where
  they would cross a carriageway.
- Walkers are stateless: each one's position is a function of its seed and the clock. A
  footpath section seeds up to 0.3 people a metre, times the hotspot boost. The setting, the
  hour's walking activity and the rain pick the best-ranked share.
- Hotspots (`HOTSPOTS`, the survey's places with z negated, plus the circles from
  `courses.js`): Gulshan 1 and 2, Banani, Mohakhali, Notun Bazar, the Baddas, Shahjadpur, Korail
  and two mosques.
- About 22% of the budget stands in knots at bus stops and in front of tea stalls and carts.
- Mid-block crossers:
  - Each long block has crossing slots. A group of one to three waits at the kerb, then
    crosses where `crossingClear` finds a gap: no footprint on the line and nothing moving that
    could not stop.
  - To weave between stopped vehicles in a jam, they try up to 9 m either way along the kerb.
  - People on the carriageway are flagged `path.crossing`, so traffic yields to them.
- Outfits: shirt and trousers, lungi (banded checks), salwar kameez with orna, a covered robe
  and scarf, school uniform with satchel, and panjabi with tupi (more near mosques). Each outfit
  is one instanced draw, with per-person skin, top, bottom and accent colours. Legs and arms
  swing in the vertex shader.
- In rain about 72% carry umbrellas (one more draw) and the crowd thins by up to 55%.
- People step aside from the player's moving car (`dodge`). They have no impacts of their own.

**Street life** (`street-life.js`)

- Tea stalls (counter, kettle, jars, hanging snacks, tarp, bench), fruit carts with a parasol,
  jhalmuri and fuchka carts, and ranks of parked rickshaws.
- Sites lie along every side and main road, set back 2.8 to 3.1 m from the kerb, off
  buildings and away from bus stops.
- Each model is one draw; instances are only rewritten when the focus moves 10 m.

## The knobs

| Where | Knob | Effect |
| --- | --- | --- |
| `density.js` `LEVELS` | `vehicles`, `people`, `stalls`, `radius` | the three settings: Low 72 / 150 / 0.5 per 100 m / 75 m, Normal 128 / 320 / 1 / 105 m, Dhaka 184 / 540 / 1.4 / 125 m |
| `density.js` `defaultLevel` | phone low, laptop normal | stored in `localStorage` as `dhaka-street-density` |
| `density.js` `trafficTarget`, `congestion` | the rush curve | target by hour; jam strength from activity 0.9 to 1.6 |
| `fleet.js` `MIX`, `mix` | kinds by road class and hour | night trucks x5, buses x0.5 |
| `fleet.js` `lateral` | lane positions | kerb room, line filtering |
| `fleet.js` `observe` | jam wave depth (0.94), wavelength (30 m), period (about 37 s), bus dwell, monsoon slowdown, knot retirement (40 s, 60 m) | |
| `crowd.js` `PER_METRE`, `HOTSPOTS`, groups share (0.22) | crowd density and where it gathers | |
| `crowd.js` `busStops(every = 360)`, `crossingSlots` | stop spacing, crossing places | |
| `street-life.js` `SITES_PER_100M`, kinds split (tea 40%, fruit 20%, snack 15%, rank 25%) | stall density | |
| `people.js` `PALETTES`, `outfitFor`, `STRIDE` | clothing mix and colours, walk swing | |

## Integration points

- `scene/dhaka/location.js` sets `streetCapacity`, `trafficTarget`, `createCrowd` and
  `pauseSettings`.
- `deck/traffic.js`: `place.streetCapacity`, and `custom.observe(streets, dt, focus)` after each
  flow update.
- `deck/traffic-flow.js`:
  - `place.trafficTarget`;
  - the `lateral` offset in `moveTo` and the obstacle look-ahead;
  - narrower lanes (3.8 m) open to traffic when keeping left;
  - `one` on route spans;
  - footprint vehicles check every neighbour;
  - a 40 m neighbour grid when more than 64 vehicles are on the street.
- `deck/city.js`: `place.createCrowd?.(walkers, { scene, district, footways, view })`.
- `deck/pause.js`: `place.pauseSettings?.(document)` is appended to the pause actions, styled
  in `dhaka.css`.
- `deck/street-synth.js` `hornRate` (only Dhaka's synthesized street uses it).

## Budget

- One draw per batch:
  - traffic: about 25 batches when every kind is in view;
  - crowd: six outfits, umbrellas and blob shadows;
  - street life: three models and four rickshaw palettes.
- At 18:00 near Gulshan 1, `streets.test.mjs` measured (vehicles / people / visible draws /
  instances):

  | Level | Vehicles | People | Draws | Instances |
  | --- | --- | --- | --- | --- |
  | Low | 72 | 150 | 29 | 603 |
  | Normal | 127 | 320 | 35 | 1,175 |
  | Dhaka | 183 | 527 | 35 | 1,809 |

- Simulation took about 0.3 to 2.5 ms a frame at 30 Hz on a heavily loaded laptop. Without the
  neighbour grid, the Dhaka level cost about 9 ms.
- Instance buffers are sized once for the Dhaka level, so switching levels never rebuilds a
  mesh. Far vehicles drop wheels, legs and indicators; far people stop swinging and lose their
  shadows.

## Known gaps

- Crowd figures have no collisions. They step aside from the player's car, but a car driven
  onto a packed footpath passes through them. The shared walkers keep the real impacts.
- Road-derived footpaths are a fallback. In game the build's footways are used, and stalls are
  only checked against building outlines, not walls, trees or lamp posts.
- Stalls, ranks and stops come from the road network, not surveyed shops, markets or bus stops.
  The survey has no shop frontages or stop points for Gulshan.
- Vehicles hold their lateral offset through junctions. A bus pulling in at a stop moves
  sideways without an overlap check.
- Street sound counts only the shared walkers, not the crowd.
- Rickshaws are rare on main roads rather than banned outright. Trucks are restricted by
  weight rather than by an hour gate.
- Timing in the tests is loose because this machine was heavily loaded. Frame rates still need
  checking on a real laptop and phone in the built game.
