# Dhaka driving map sources

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The compiled `dhaka.json` database is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep this credit with the map and supply the derived database under the same license when you distribute it.

Building heights where OpenStreetMap has no `height` or `building:levels` tag come from the [Google Open Buildings 2.5D Temporal Dataset](https://sites.research.google/gr/open-buildings/temporal/) (2023 epoch), © Google, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (also offered under ODbL 1.0). It is derived from Copernicus Sentinel-2 imagery. Credit it with the map wherever the heights are shown; the game does so in its credit line.

Footprints that OpenStreetMap has not mapped come from [Google Open Buildings v3](https://sites.research.google/gr/open-buildings/) (polygons from 2023 imagery), © Google, taken under its [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) option. The derived `dhaka.json` therefore stays one ODbL database with the OpenStreetMap data. They are credited beside OpenStreetMap in the game's credit line.

Streets, lakes, buildings, green spaces, trees, walking paths, plazas and place names come from the [Geofabrik Bangladesh extract](https://download.geofabrik.de/asia/bangladesh.html). The snapshot `bangladesh-261212.osm.pbf`, dated 12 December 2026, is 356,343,120 bytes with SHA-256 `eae9e896d991cffe0bb062b060e943e8459d07c8673c5bb2f5daa9a1bec797d9`.

## Rebuild

Download the snapshot into a writable cache directory, then run this command at the repository root.

```sh
uv run scene/dhaka/region/heights.py /path/to/cache      # heights-2023.npz, about 70 MB, 2 minutes
uv run scene/dhaka/region/footprints.py /path/to/cache   # openbuildings-v3.csv, streams a 2 GB tile, 3 minutes
DHAKA_HEIGHTS=/path/to/cache/heights-2023.npz DHAKA_FOOTPRINTS=/path/to/cache/openbuildings-v3.csv \
  uv run scene/dhaka/collect.py /path/to/bangladesh-261212.osm.pbf /path/to/cache/dhaka-clip.osm.pbf
bun test scene/dhaka/survey.test.mjs
```

`heights.py` reads the dataset's public cloud-optimised GeoTIFFs over HTTP (bucket `open-buildings-temporal-data`, manifest `v1/manifests/37_EPSG_32646_2023_06_30.json`). It needs no account or key. It keeps only the 2 m overview of the height and presence bands, resampled to a 2 m grid in game metres. The grid stays in the cache and out of git. The collector refuses to run without it.

The collector first copies the map extent from the country file, including every way and relation that touches it. The optional second path keeps that clip for later runs. Delete it after you change the source or the bounds. Reading the country file is the slow step. The same snapshot gives the same `dhaka.json`.

## Coverage and conventions

Coordinates in `dhaka.json` are metres south and east of Gulshan 1 Circle at 23.7806° N, 90.4168° E. They use 111,100 m per degree of latitude and 101,900 m per degree of longitude. The game reverses the second axis to point west, so a survey point `[x, y]` is `[x, -y]` in the game.

The playable rectangle is `[-2900, -1950, 1550, 1750]` in game metres south and west. In the survey's south and east frame, `bounds` is `[-2900, -1750, 1550, 1950]`. It runs from Baridhara and the Gulshan Lake Park in the north to Hatirjheel in the south, and from Banani and Mohakhali in the west to Badda in the east.

Roads keep their OSM way ids, directions, lanes and widths. One-way streets follow the mapped direction. Ways tagged `oneway=-1` are reversed. A mapped `width` between 3.5 and 30 m is used. Elsewhere the width is an estimate from the lane count and road class. Gulshan 1 Circle is the junction at the origin where Gulshan Avenue meets the Bir Uttam roads. Gulshan Avenue continues north to Gulshan 2 Circle. Banani Road 11 runs west from the Banani Bridge to New Airport Road.

Names prefer `name:en`, then a Latin `name` or `ref`. "Ave" and "Rd" are written in full. Bengali names stay in `bn` wherever OSM has them. Bengali-only names receive a simple English rendering of common words with a transliteration of the rest, so check them before you use them in signs. Unnamed roads are labelled "Local street", and unnamed slip roads are labelled "Ramp".

The district is a single deck. The collector drops tunnels, negative layers, layer 2 and above, and motorway bridges, so elevated decks do not sit on the streets below them. Lake bridges keep `bridge` and `layer`. Streets connect only at shared OSM vertices, from the junction nearest the origin. Private ways, isolated ways and service roads other than alleys are left out.

Water includes lakes, ponds, reservoirs, canals and river areas, mapped as closed ways or multipolygon relations. Gulshan Lake, its Banani and Baridhara arms and Hatirjheel are the largest. Polygons are clipped 400 m beyond the rectangle and split through islands to give simple rings. Parks include parks, gardens, playgrounds, recreation grounds, grass and woods. Paths are footways, paths, cycleways and steps that cross a park. Points of interest are named neighbourhoods, attractions and parks.

Buildings are limited to the rectangle plus 95 m. Footprints smaller than 20 m² are omitted. The collector also drops footprints that are more than half on a carriageway. Outlines are simplified to 0.3 m. Heights use the `height` tag, then `building:levels` at 3.2 m a level (`source: "levels"`), then the Open Buildings measurement (`source: "measured"`). Otherwise the height is estimated from the footprint as 6, 12 or 20 m (`source: "estimate"`). Inner courtyards are filled. OSM `building:material`, `roof:material`, `roof:shape`, `roof:colour` and `building:colour` are kept as `material`, `roofMaterial`, `roof`, `roofColour` and `colour`. Only `building:material` is common here (tin, mixed and brick), and the district paints tin sheds as bare metal.

A footprint is measured when at least 30% of its 2 m cells have building presence of 0.5 or more. Its height is then the upper quartile of those cells, because the model's 4 m effective resolution blurs heights down at the edges. Values under 3 m, and footprints the model misses, keep the estimate. The model's range is 0 to 100 m, and it reads tall towers low; Bashundhara City's 80 m slab measures about 60 m. Mapped amphitheatres (`amenity=theatre` named as one) are kept at 2.5 m.

`footprints.py` streams the v3 S2 tile `375` from the public bucket `open-buildings-data`, with no account or key. It keeps polygons inside the collection extent with confidence 0.75 or more and at least 40 m². The collector adds one only where at most 10% of it lies on a mapped OSM building and at most 10% on water. It must also stay clear of the landmark footprints, and it goes through the same carriageway and size rules as OSM buildings. Added buildings have `footprint: "openbuildings"`, ids from 9,000,000,000,000 up, and a measured height or the same footprint estimate.

In this snapshot, the district rectangle holds 36,466 footprints: 34,446 from OSM and 2,020 from Open Buildings (602 of them in the fine core). 61% are measured, 9% use `building:levels` and 0.5% a `height` tag, leaving 30% estimated, mostly sheds and small outbuildings. [region/osm-fixes.md](region/osm-fixes.md) lists the tallest unmapped towers so that a person can map them in OSM.

## Sound

The Dhaka edition ships no audio files. Every sound is synthesised in the browser with Web Audio from code in `deck/`. Nothing is recorded, sampled, streamed or downloaded, and none of the Toronto edition's radio songs or street recordings are used. `scene/editions/dhaka.mjs` keeps `deck/radio/` and `deck/ambience/` out of the build and fails it if they appear.

| Sound | Source | Licence |
| --- | --- | --- |
| Horn chorus, rickshaw bells, CNG putter, traffic drone and crowd murmur | `deck/street-synth.js`, original synthesis | MIT, with the game's code |
| Crows, wordless bus-conductor and vendor calls, market clatter, motorbike and CNG pass-bys, motorbike swarm, bazaar murmur, rain on tin roofs, lapping water, boat diesels, water-taxi and launch horns | `scene/dhaka/deck/dhaka-audio*.js`, original synthesis | MIT, with the game's code |
| Radio: Jamjot (traffic desk), Ektara (baul-inspired folk) and Gali Beat (hip-hop) | `scene/dhaka/deck/dhaka-radio-stations.js`, composed in code | MIT, with the game's code |
| Engine, tyres, crashes, monsoon rain and thunder | the shared `deck/audio.js`, original synthesis | MIT |

The station names, bulletins and melodies are fictional and original. The bulletins appear as Bangla and English text on the radio screen and are never spoken. The radio's brand, টং FM, is not a real station.

There is no call to prayer. No qualifying CC0 recording was added, and a synthesised imitation of a human call would not be appropriate.
