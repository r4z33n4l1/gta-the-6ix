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

## Metro, buses and the elevated expressway

`scene/dhaka/transit/collect.py` builds these layers from the same Geofabrik Bangladesh snapshot, © OpenStreetMap contributors, ODbL 1.0. It reads a clip of central Dhaka, 90.33–90.46° E and 23.70–23.89° N, made with `osmium extract -s complete_ways`. It writes `deck/metro-line.js`, `deck/bus-routes.js`, `deck/expressway-decks.js` and `deck/expressway.bin`. These derived files are under the same ODbL terms as `dhaka.json`.

- **MRT Line 6.** The alignment is route relation 15060935, Uttara North to Motijheel, about 19.0 km. Its 16 stations are the `railway=station` + `station=subway` nodes on that line, with `name:en` and `name:bn`. Two spellings follow the operator's usage: "Bijoy Sarawni" becomes Bijoy Sarani, and "Shahbagh" becomes Shahbag. The 5 mapped `railway=subway_entrance` nodes (Mirpur 10, Shahbag) get street signs. The four street stairs at each station are generated, not surveyed. The viaduct, concourses, platforms, platform screen doors and six-car trains are original models from primitives in a generic livery. They use no DMTCL logo or artwork.
- **Metro timetable: simulated.** No official GTFS feed for Dhaka Metro was found. DMTCL publishes no feed, and the 2015 DTCA/World Bank Greater Dhaka GTFS work is a model with no stated licence, so it is not used. Headways follow the late-2025 timetable reported in the press (Dhaka Tribune, October 2025): 6 minutes at the peaks (07:30–11:00, 16:00–20:00), 8 off-peak (11:00–16:00) and 10 at other times. Service runs 07:00–22:10. Trains cruise at 15 m/s, accelerate at 0.8 m/s² and dwell 40 s, which gives an end-to-end run of about 36 minutes. Times are approximate. Fridays and holidays are not modelled.
- **Buses.** The district's 46 `highway=bus_stop` nodes include the Dhaka Chaka stops in Gulshan and the Hatirjheel Circular stops. OSM has no bus route relations in the district, so each route is a named sequence of real stops. The path between stops is the shortest drivable route on the district street graph (`dhaka.json`). The routes are Dhaka Chaka (Gulshan circular), Hatirjheel Circular, Airport Road, Pragati Sarani and Gulshan Link. Their paths, timetables and headways (6–10 min, 06:30–23:00) are simulated. Buses do not interact with the street traffic. The buses are original models in route colours, with no operator logos.
- **Dhaka Elevated Expressway.** The `highway=motorway` and `motorway_link` ways named Dhaka Elevated Expressway, with their layers. Deck height is 6.4 m per OSM layer, ramped at no more than 5.5 % from nodes that are at grade. Three carriageways are drivable. Each starts on a ramp that begins on a playable street: Banani to Mohakhali (southbound), Kakoli to Kuril (northbound, ending at grade near the Kuril flyover) and Mohakhali to Tejgaon (southbound). The other raised motorway and flyover ways nearby, including the Mohakhali and Tejgaon link flyovers, are drawn but not drivable. Rust (`scene/dhaka/gardiner.rs`) and the renderer (`deck/expressway.js`) read the same rows from `expressway.bin`. Each deck sits on the ground at its two ends and runs straight between them.
- **Hatirjheel road bridges.** The Modhubag and Gulshan link road decks from `landmarks.js` now hump to 4.6 m, so the water taxi passes beneath them. Both directions are drivable carriageways in `expressway.bin`, with the same sine profile `landmarks.js` draws.

Rebuild with:

```sh
osmium extract -b 90.33,23.70,90.46,23.89 -s complete_ways bangladesh-261212.osm.pbf -o dhaka-clip.osm.pbf
uv run scene/dhaka/transit/collect.py dhaka-clip.osm.pbf
bun test scene/dhaka/transit.test.mjs
```
