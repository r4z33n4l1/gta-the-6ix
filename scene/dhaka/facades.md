# Dhaka facade kit (hifi M3)

Every building whose outline centre lies in the hifi box, survey `box(-2850, -1800, 650, 1350)`
(south, east), is drawn by the facade kit instead of the generic extrusion. There are about
21,500 buildings. The kit has two halves:

| file | runs | does |
|---|---|---|
| `facades.py` | in the district build (`landmarks.build`), staged as `scene/geography/facades.py` | sets each building's typology, storeys, bays, colours and street faces. Bakes walls, parapets and roofs into `bremner.glb` with per-material texture coordinates and a vertex colour. Writes `deck/facades.json` |
| `deck/facades.js` | in the browser | draws the eleven facade canvases from parameters. Instances the depth: balconies (slab, parapet, sides, grill), floor slab edges, sunshades, window grills, AC units, shop canopies and kiosk awnings, curtain-wall fins, stair huts, water tanks, mosque domes and minarets |

No photo pixels are used: every texture is drawn on a canvas from parameters (floors, bays,
colours, glass ratio, balcony columns, grill pattern), and the reference footage is never read.

## Typologies

`glass-office-tower`, `residential-balcony`, `commercial-podium`, `villa-compound`,
`mall-plaza`, `mosque`, `tinshed-kiosk`. Assignment, in order:

1. **An annotation** in `hifi/annotations.json`, matched by OSM way, survey index or point.
2. **OSM tags** from `hifi/facade-tags.json` (`facade_tags.py`). These are building values,
   levels, colour and use, plus the shop, amenity, office and craft points used for shop
   density.
3. **Height, footprint and frontage.** Tin or metal material and small sheds make a tin-shed or
   kiosk. Mosque names and tags make a mosque. Markets and large retail make a mall. Hotels make
   a mall, or a glass tower above 45 m. Above 36 m, office names, tags or a commercial road make
   a glass tower; otherwise the building is residential. Shop density or a commercial road
   frontage makes a podium. Below 10.5 m, a building is a villa. Everything else is residential.
4. **Neighbours.** A mid-rise block on a commercial street, among annotated podiums, becomes
   a podium too.

Colours come from the annotation, then OSM `building:colour`, then a seeded Dhaka palette:
cream, off-white, terracotta, faded pastels, and grey-blue, teal or bronze glass. Annotated
storeys override a guessed survey height that is more than 35% off.

## Materials and texture grid

Each material's canvas holds a grid of bays across and storeys up (`GRID`, the same in both
files, checked by `facades.test.mjs`). The bake puts one bay and one storey on one cell. A
building's phase shifts the columns, and its row offset shifts the storeys.

| material | grid | used for |
|---|---|---|
| `dk_resi` | 4×4 | apartments: grilled window, balcony, grilled window, breeze-block stair column |
| `dk_punch` | 4×4 | villas and older commercial floors: grilled punched windows with sunshades |
| `dk_office` | 4×4 | offices and hotels: punched glazing, no grills (also the landmark towers) |
| `dk_podium` | 4×2 | the two floors over the shops on a podium: sign boards and shop glazing |
| `dk_ribbon` | 4×2 | ribbon glazing between spandrels |
| `dk_curtain` | 6×4 | curtain wall, tinted by the vertex colour (also the landmarks' glass) |
| `dk_mosque` | 3×1 | pointed arches with jali |
| `dk_tin` | 4×1 | corrugated sheet |
| `dk_shop` | 8×1 | ground floor shops: fascia band, shutters or lit interiors |
| `dk_pilotis` | 6×1 | apartment car parks: columns, boundary wall, steel gates |
| `dk_plain` | 1×1 (4 m) | parapets and plinths |
| `dk_led` | 4×2 (6.4 × 3.4 m) | LED podiums and single screens: the animated LED canvas, lit day and night |
| `dk_clad` | 4×4 | metal cladding panels |
| `dk_screen` | 4×4 (1.8 m) | the bronze perforated screen |
| `dk_wall` | 4×1 (2.8 m) | compound walls: plain, a pilaster, a railing on top, a creeper |
| `dk_gate` | 2×1 (3.6 m) | compound gates: a slatted sliding gate, or sheet panels |

## Draw calls and budget

The baked walls add one mesh per material to the district model, so 11 draws for the whole
box. Details are instanced per 400 m tile, with five instanced meshes per tile. A tile is
built in 4 ms idle slices, nearest tile first, and is only drawn within 400 m of the camera
(300 m on phones, never in flight). A tile 300 m past that reach frees its instances and is
rebuilt, identically, if the camera returns; tiles whose nearest building is over about 250 m
away draw their roof tanks and domes with fewer facets. The LED canvas redraws only while a
screen within 700 m is ahead of the camera (or within 60 m). `facadeStats` reports the tiles
built now, their draws and instances, and the tiles freed.

## Sign bands (for the signage pass)

```js
import { signBands, bandsOf } from "./facades.js";
const all = await signBands();      // every building's bands
const one = await signBands(wayId); // one building's
// { id, face, floor, facing: "N"|"E"|"S"|"W", a: [x, z], b: [x, z], normal: [nx, nz], bottom, top, width }
```

- Every street-facing ground-floor shop face of a building with shops gets a fascia band
  over the shopfronts (`floor: 1`). A commercial podium also gets a band on floors 2 and 3.
- `a` and `b` are the band's ends, 6 cm proud of the wall, in world metres (x south, z west).
  `bottom` and `top` are heights in metres. `facing` uses the annotations' compass letters.
- The build has the same rule as `facades.sign_bands(facade)` in Python. The band area is
  painted as a blank fascia board, so a sign placed there covers it.

## Landmarks

`addLandmarks(scene, { facadeMaterial })` gives the landmark models' `glass` bucket the kit's
curtain wall, and a `dk_office` bucket the office glazing. Both use world-aligned texture
coordinates (`FACADES` in `landmarks.js`), and both light up at night with the district. Roofs
and soffits in a `dk_*` bucket stay plain solid. Landmark models own the massing; the kit owns
the surface.

## Tools

- `hifi/facade_report.py`: typology counts and every annotated assignment, from a stand-in
  city, without a build (`uv run --no-project --with shapely==2.2.0 python -I …`).
- `hifi/facade-shots.mjs`: fixed-camera shots of the five proof spots (`--extra` adds two
  residential streets).
- `hifi/facade-sheet.sh`: reference | before | after sheets. These contain reference frames,
  so they are written to the DhakaWork image only.

## Round 2 (after the M6 review)

**LED screens.** `ledScreens()` in `deck/facades.js` is one canvas of eight screens:
original bilingual adverts (a sale, flats, a phone, food, savings, a collection)
and colour loops (hue bands, rings, a ticker). It uses no brands, logos or photos.
It redraws at 5 fps, and only while the camera is within 700 m of a screen (450 m on phones).
- The M5 corner screens and pole billboards are now in the landmarks' `led` bucket.
- The hook in `landmarks.js` (`LED_SCREENS`) keeps each box's UV and maps it to the
  next screen cell. Without the kit, those boxes join the plain glow.
- Annotated LED podiums bake `dk_led` walls. Both stay lit by day and night.

**Special facades.** `special()` in `facades.py` reads the annotation's `windows`
text into flags (`SPECIAL_WORDS`, shared as `SPECIAL` with the deck):

| flag | effect |
|---|---|
| LED | screens over up to six podium storeys; ONE_SCREEN is a single screen over the entrance |
| FINS | fins every other bay, alternating the tint and stripe colours |
| BRONZE | a perforated `dk_screen` panel 0.4 m off the longest street face |
| CLAD | `dk_clad` on the two storeys over the shops |
| FRAME | a column-and-beam grid on a podium, an outline on a tower |
| CANOPY | a 3.4 m entrance canopy |

The record gains three fields: `special`, `tint` and `stripe`.

**Compound walls.** `build_walls()` gives villa plots their boundary walls:
- Each wall runs along a street face, 2.4–3 m tall, just behind the back of the
  footpath, extended 3 m past each end.
- Each wall is trimmed off roads, buildings, water and earlier walls.
- Each plot gets one steel gate, near the house's front. Where the front yard
  allows it, a guard hut stands inside beside the gate.
- The wall strips (0.22 m) join `city.footprints`, so the simulation collides
  with them. `city.clear` keeps trees off them.
- The build prints the walls, metres, gates and huts.

**Hero footpaths.** `streetscape()` lays a finish 5–8 mm over the plain footpath
along `HERO_ROADS` and within 220 m of both circles:
- Gulshan Avenue, the circles and Roads 69–71: grooved grey tiles with an ochre
  tactile strip 2.1–2.7 m from the kerb.
- Banani Road 11 and Kemal Ataturk: red pavers with a yellow strip 1.0–1.6 m from the kerb.
- Everywhere: concrete drain covers along the kerb, and black and yellow painted kerbs.

These `GROUND` materials use polygon offset and cast no shadow.

**Roofs.** `roof()` adds, by typology and a per-building draw: dish antennas,
telecom masts on blocks over 24 m, potted roof gardens, pergolas, solar panels,
billboard frames on commercial roofs, and railings over the parapet.
