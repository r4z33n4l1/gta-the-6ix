# Dhaka driving map sources

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The compiled `dhaka.json` database is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep this credit with the map and supply the derived database under the same license when you distribute it.

Streets, lakes, buildings, green spaces, trees, walking paths, plazas and place names come from the [Geofabrik Bangladesh extract](https://download.geofabrik.de/asia/bangladesh.html). The snapshot `bangladesh-261212.osm.pbf`, dated 12 December 2026, is 356,343,120 bytes with SHA-256 `eae9e896d991cffe0bb062b060e943e8459d07c8673c5bb2f5daa9a1bec797d9`.

## Rebuild

Download the snapshot into a writable cache directory, then run this command at the repository root.

```sh
uv run scene/dhaka/collect.py /path/to/bangladesh-261212.osm.pbf /path/to/cache/dhaka-clip.osm.pbf
bun test scene/dhaka/survey.test.mjs
```

The collector first copies the map extent from the country file, including every way and relation that touches it. The optional second path keeps that clip for later runs. Delete it after you change the source or the bounds. Reading the country file is the slow step. The same snapshot gives the same `dhaka.json`.

## Coverage and conventions

Coordinates in `dhaka.json` are metres south and east of Gulshan 1 Circle at 23.7806° N, 90.4168° E. They use 111,100 m per degree of latitude and 101,900 m per degree of longitude. The game reverses the second axis to point west, so a survey point `[x, y]` is `[x, -y]` in the game.

The playable rectangle is `[-2900, -1950, 1550, 1750]` in game metres south and west. In the survey's south and east frame, `bounds` is `[-2900, -1750, 1550, 1950]`. It runs from Baridhara and the Gulshan Lake Park in the north to Hatirjheel in the south, and from Banani and Mohakhali in the west to Badda in the east.

Roads keep their OSM way ids, directions, lanes and widths. One-way streets follow the mapped direction. Ways tagged `oneway=-1` are reversed. A mapped `width` between 3.5 and 30 m is used. Elsewhere the width is an estimate from the lane count and road class. Gulshan 1 Circle is the junction at the origin where Gulshan Avenue meets the Bir Uttam roads. Gulshan Avenue continues north to Gulshan 2 Circle. Banani Road 11 runs west from the Banani Bridge to New Airport Road.

Names prefer `name:en`, then a Latin `name` or `ref`. "Ave" and "Rd" are written in full. Bengali names stay in `bn` wherever OSM has them. Bengali-only names receive a simple English rendering of common words with a transliteration of the rest, so check them before you use them in signs. Unnamed roads are labelled "Local street", and unnamed slip roads are labelled "Ramp".

The district is a single deck. The collector drops tunnels, negative layers, layer 2 and above, and motorway bridges, so elevated decks do not sit on the streets below them. Lake bridges keep `bridge` and `layer`. Streets connect only at shared OSM vertices, from the junction nearest the origin. Private ways, isolated ways and service roads other than alleys are left out.

Water includes lakes, ponds, reservoirs, canals and river areas, mapped as closed ways or multipolygon relations. Gulshan Lake, its Banani and Baridhara arms and Hatirjheel are the largest. Polygons are clipped 400 m beyond the rectangle and split through islands to give simple rings. Parks include parks, gardens, playgrounds, recreation grounds, grass and woods. Paths are footways, paths, cycleways and steps that cross a park. Points of interest are named neighbourhoods, attractions and parks.

Buildings are limited to the rectangle plus 95 m. Footprints smaller than 20 m² are omitted. The collector also drops footprints that are more than half on a carriageway. Outlines are simplified to 0.3 m. Heights use the `height` tag, then `building:levels` at 3.2 m a level (`source: "levels"`). Otherwise the height is estimated from the footprint as 6, 12 or 20 m (`source: "estimate"`). Inner courtyards are filled. Most Dhaka buildings have no height tags, so the skyline is approximate.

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
