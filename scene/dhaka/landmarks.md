# Dhaka landmarks

`deck/landmarks.js` holds original low-poly models of four Dhaka landmarks for the
regional world. It is staged flat beside `three.js`, and every shape is built from
primitives in metres. It uses no textures, copied art, logos or signage.

| site id | landmark | anchor | modelled as |
|---|---|---|---|
| `parliament` | National Parliament House | way 24448328, centre of the outline | octagonal hall (47.2 m) ringed by eight 33.5 m blocks whose shells are cut with circles, triangles and round-headed arches; corner drums on the prayer block; Presidential Plaza (north), causeway, South Plaza sloping up to 6 m (south); the assembly lake and Crescent Lake as water |
| `shaheed-minar` | Central Shaheed Minar | node 401826555 | stepped marble platform, a 14 m centre frame stooping forward over a red sun disc, two shorter pairs turned toward it, iron grilles |
| `bashundhara-city` | Bashundhara City | way 24448713 (8 levels) | the mapped footprint extruded to a 36 m podium with glazed bands, and a glass office slab up to 80 m (19 storeys) |
| `hatirjheel-*` | Hatirjheel bridges | ways listed in `SURVEY.bridges` | road decks stay at grade (white fascias, rails, lamps), with twin leaning arches on Modhubag and the Gulshan link bridge and a single arch on the west and Rampura bridges; footbridges are humped decks |

## Sources

- Positions, outlines and water come from OpenStreetMap (© OpenStreetMap contributors,
  ODbL 1.0), from the shared Bangladesh extract. The data is inlined in `SURVEY`
  with latitude and longitude rounded to six places. Paired one-way bridge ways
  (Modhubag and the Gulshan link) are averaged into one deck.
- Dimensions come from the English Wikipedia articles on Jatiya Sangsad Bhaban,
  Shaheed Minar (Dhaka) and Bashundhara City. These gave the 155 ft hall, the
  110 ft blocks, the South Plaza rising 20 ft toward Manik Mia Avenue, the
  Presidential Plaza to the north, the 14 m Minar and the 19 storeys. Only the
  dimensions and massing were used. No media was copied.

## Assumptions

- The Minar is mapped only as a node, so its facing is assumed: the frames face
  south (`SURVEY.minar.heading`, radians counter-clockwise from above).
- The Parliament's plan is drawn at roughly 1:1.2 and stretched horizontally
  (`spread`) to fit the mapped 151 m × 174 m outline. Heights are not scaled.
- The OSM assembly lake has no inner ring, so its water also lies under the
  building. The paved plinth (1.1 m) covers it. The water is drawn 6 cm above
  ground with a polygon offset.

## Integration

```js
const landmarks = addLandmarks(scene); // { group, sites, update(lights), dispose() }
landmarks.update(sunlight(hour).lights); // optional: night glazing and lamp heads
```

- Four merged draws (solid, glass, water, glow), about 21k triangles, with
  `matrixAutoUpdate` off. Solid and glass cast shadows.
- `sites[i]` has `id`, `name`, `x`, `z` (x south, z west from 23.7806 N,
  90.4168 E), `latitude`, `longitude`, `heading`, `height`, `radius`, `footprint`
  (world [x, z] outline), `osm` (way ids the model replaces), `view`
  ({ from, at } for screenshots) and, for bridges, `line`, `width`, `length`
  and `kind`. The parliament also has `building` (the mapped outline) and
  `water`.
- `landmarkAt(x, z, margin)` returns the site whose footprint holds a point.
  Use it to drop regional buildings, and also drop the `osm` ids:
  ways 24448328 and 24448713 are the parliament and the mall themselves.
- Road bridge decks sit at grade, so traffic passes through. The arches stay
  outside the deck edge until they are 8–10 m up. On the single-arch bridges,
  the hangers slope down to both rails across the lanes. They are only
  visual and have no collision.

Tests: `bun test dhaka/landmarks.test.mjs` from `scene/`. The tests stage the module
beside `deck/three.js` in a temp directory.
