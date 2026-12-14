# Dhaka landmarks

`deck/landmarks.js` holds original low-poly models of Dhaka landmarks for the
regional world, and `deck/landmarks-city.js` adds more of the city's recognisable
buildings with the same geometry kit. Both are staged flat beside `three.js`, and
every shape is built from primitives in metres. They use no textures, copied art,
logos or signage.

The Parliament is the city's icon, as the CN Tower is Toronto's. **T** looks at it
from anywhere (`place.tower` in `location.js`). Its pierced shells and lantern glow
at night. Police Plaza Concord is the hero building: a mall you can walk into, a gold
label on the map and the finish of the Plaza Drop courier job.

| site id | landmark | anchor | modelled as |
|---|---|---|---|
| `parliament` | National Parliament House | way 24448328, centre of the outline | octagonal hall (47.2 m) ringed by eight 33.5 m blocks whose shells are cut with circles, triangles and round-headed arches; corner drums on the prayer block; Presidential Plaza (north), causeway, South Plaza sloping up to 6 m (south); the assembly lake and Crescent Lake as water |
| `shaheed-minar` | Central Shaheed Minar | node 401826555 | stepped marble platform, a 14 m centre frame stooping forward over a red sun disc, two shorter pairs turned toward it, iron grilles |
| `police-plaza` | Police Plaza Concord, Gulshan 1 | way 366560370 (15 levels; Open Buildings measures 75–80 m) | the mapped outline as a 24 m cream podium with brown floor bands, a glazed bay per facet of the curved front, a louvred band and a brown canopy; a glazed 78 m tower between brown piers and a 70 m brown and cream grid tower with a blank rooftop sign frame; a paved forecourt; doors through the curved front into an 8 m corridor and a 22 × 18 m, four-storey atrium with galleries, glass rails, lit shop windows, two escalators, a fountain and a glazed pyramid skylight |
| `bashundhara-city` | Bashundhara City | way 24448713 (8 levels) | the mapped footprint extruded to a 36 m podium with glazed bands, and a glass office slab up to 80 m (19 storeys) |
| `novo-theatre` | Bangabandhu Novo Theatre | way 737591047; dome from its mapped building | 30 m silver dome on a lit drum (top 23 m) over a two-tier round hall with glazed bands; paved north forecourt with fountain, entrance canopy and lamps |
| `sonargaon` | Pan Pacific Sonargaon Hotel | way 32562242 | terracotta two-storey podium on the outline; a 110 m guest wing on the south side stepping back in four terraces to 21 m toward a pool court; porte-cochère on the avenue |
| `intercontinental` | InterContinental Dhaka | way 741140903 (grounds); slab from its mapped outline | pale nine-floor slab (34.5 m) with horizontal window bands on a glazed two-storey podium; porte-cochère north-west, pool deck south-east |
| `jamuna-future-park` | Jamuna Future Park | way 586535435 | the outline extruded to 28 m with glazed floor bands, a red sign band and white cornice; three glass entrance drums on the Progoti Shoroni front; glazed central dome to 35 m |
| `airport-t3` | Shahjalal International Airport Terminal 3 | way 1172183216 | glass walls up to one roof that waves along the terminal and arches across it (to 34 m), reaching 13 m out over the landside kerb on branching columns above a raised departures road |
| `hatirjheel-amphitheatre` | Hatirjheel Amphitheatre | way 1065574904; stage at its east lobe | 18 stepped tiers rising about 6 m westward from a round stage at the water, cut to the outline; low open shell over the stage |
| `hatirjheel-*` | Hatirjheel bridges | ways listed in `SURVEY.bridges` | white fascias, rails and lamps. The four road decks the water taxi passes under hump to 4.6 m (`RAISED_ROADS`): Modhubag and the Gulshan link bridge, both with twin leaning arches, and the Hatir Jheel Link Road and Police Plaza bridges between Police Plaza and Gulshan Lake. The west and Rampura road decks stay at grade, each with a single arch. Footbridges are humped decks |

## Sources

- Police Plaza Concord: the outline is OSM way 366560370. The massing (a curved
  podium of about five storeys with cream panels, brown bands and glazed bays under
  two towers, one glazed and one a brown and cream grid) comes from public
  photographs on the mall's listing at getoccupi.com and on concordconcreteproducts.com
  (looked at only, not copied). Heights come from the Google Open Buildings 2.5D
  Temporal grid (CC BY 4.0). The plan's corridor, atrium and towers are an
  interpretation, not a survey of the interior.
- Positions, outlines and water come from OpenStreetMap (© OpenStreetMap contributors,
  ODbL 1.0), from the shared Bangladesh extract. The data is inlined in `SURVEY`
  with latitude and longitude rounded to six places. Paired one-way bridge ways
  (Modhubag, the Gulshan link and the Police Plaza bridge, ways 606381413,
  697817607 and 1108264285) are averaged into one deck. The Hatir Jheel Link
  Road bridge (way 444362405) is a single one-way deck (`oneway`).
- Dimensions come from the English Wikipedia articles on Jatiya Sangsad Bhaban,
  Shaheed Minar (Dhaka) and Bashundhara City. These gave the 155 ft hall, the
  110 ft blocks, the South Plaza rising 20 ft toward Manik Mia Avenue, the
  Presidential Plaza to the north, the 14 m Minar and the 19 storeys. Only the
  dimensions and massing were used. No media was copied.

- The six models in `landmarks-city.js` use only dimensions and massing from these
  public sources. Their outlines are OSM (2026-12-12 snapshot, inlined in its
  `SURVEY`), and their heights come from the Open Buildings grid.
  - Novo Theatre: English Wikipedia, "Bangabandhu Sheikh Mujibur Rahman Novo Theatre"
    (21 m dome, architect Ali Imam), and go-astronomy.com's planetarium listing.
  - Pan Pacific Sonargaon: Shimizu's project page (1981, 8 storeys, 27,312 m²) and
    English Wikipedia, "Pan Pacific Sonargaon".
  - InterContinental Dhaka: English Wikipedia (William B. Tabler, 1966) and lhatlas.com.
  - Jamuna Future Park: English Wikipedia (8 floors, 7 of them retail, roof dome).
  - Terminal 3: Dhaka Tribune, The Business Standard and The Daily Star reporting
    (three storeys, 230,000 m², designed by Rohani Baharin).
  - Hatirjheel Amphitheatre: Bangla Wikipedia (হাতিরঝিল অ্যাম্ফিথিয়েটার) and
    audiala.com (semicircular tiers, about 2,000 seats).

## Assumptions

- Facing directions were assumed where the sources did not settle them: the
  Sonargaon's terraces face its court (north), the InterContinental's porte-cochère
  faces north-west, and Terminal 3's kerb is on the east, away from the runway.
- The amphitheatre's outline mostly lies over the Hatirjheel water polygon, so its
  eastern tiers step down into the lake.

- The Minar is mapped only as a node, so its facing is assumed: the frames face
  south (`SURVEY.minar.heading`, radians counter-clockwise from above).
- The Parliament's plan is drawn at roughly 1:1.2 and stretched horizontally
  (`spread`) to fit the mapped 151 m × 174 m outline. Heights are not scaled.
- The OSM assembly lake has no inner ring, so its water also lies under the
  building. The paved plinth (1.1 m) covers it. The water is drawn 6 cm above
  ground with a polygon offset.

## Walk-in plan

Police Plaza Concord publishes `collision` on its site: `solids` (convex pieces of
the podium outline that leave the corridor and atrium open), `bollards` (`[x, z, r]`
circles across the doors at 1.4 m centres, plus the fountain) and `plot` (the
building and forecourt). The city build stages every site's `osm` ids and these
plans as `scene/geography/landmark-plan.json` (`scene/editions/stage.mjs`). The
district then drops the mapped ways, carves generic buildings out of each plot, and
writes the solids and circles into the simulation's collision data. Walkers
(0.35 m) pass between the bollards. Cars (0.98 m) do not. The site also has
`door` and `kerb` points for routes, and `interior`, the atrium centre.

## Night and the skyline

`addLandmarks` returns `update(lights)`, and the deck calls it every frame with the
darkness from `time.js`. Glazing and glow scale with it. The Parliament draws with
its own materials, whose fog uses 22% of the true distance (`HAZE`), so it reads
through the street haze. The street camera's far plane is 1.9 km, and the
Parliament is 4.4 km from Gulshan 1. Beyond the far plane a copy of the building,
scaled about the camera, stands inside it (`skylinePose`). The copy covers the same
pixels and takes the fog of the true distance. In flight the far plane reaches the
real model, and the copy collapses.

## Integration

```js
const landmarks = addLandmarks(scene); // { group, sites, update(lights), dispose() }
landmarks.update(sunlight(hour).lights); // optional: night glazing and lamp heads
```

- Four merged draws (solid, glass, water, glow) for most sites, four more for the
  Parliament and two for its skyline copy, with `matrixAutoUpdate` off. Solid and
  glass cast shadows.
- `sites[i]` has `id`, `name`, `x`, `z` (x south, z west from 23.7806 N,
  90.4168 E), `latitude`, `longitude`, `heading`, `height`, `radius`, `footprint`
  (world [x, z] outline), `osm` (way ids the model replaces), `view`
  ({ from, at } for screenshots) and, for bridges, `line`, `width`, `length`
  and `kind`. The parliament also has `building` (the mapped outline) and
  `water`.
- `landmarkAt(x, z, margin)` returns the site whose footprint holds a point.
  Use it to drop regional buildings, and also drop the `osm` ids:
  ways 24448328 and 24448713 are the parliament and the mall themselves.
- The raised road decks (`RAISED_ROADS`) are the only road over the water. The
  district bake leaves the mapped street under them out: its surface, kerbs,
  pavement, paint, lamps and parking (`DECKS` in `scene/district.py`, from the
  landmark plan that `scene/editions/stage.mjs` stages). The lake stays open
  beneath. The road graph keeps the bridge ways, so street traffic still
  crosses. `roadDeckAt(x, z)` gives the deck's height and grade, and
  `deck/traffic.js` lifts and pitches the cars with it (`place.roadDeck`). The
  player drives the same profile on the carriageways in `scene/dhaka/gardiner.rs`.
  Regionally, `deck/expressway.js` hands the Modhubag road edges to its deck.
- The other road bridge decks sit at grade, so traffic passes through. The arches stay
  outside the deck edge until they are 8–10 m up. On the single-arch bridges,
  the hangers slope down to both rails across the lanes. They are only
  visual and have no collision.

Tests: `bun test dhaka/landmarks.test.mjs` from `scene/`. The tests stage the module
beside `deck/three.js` in a temp directory.
