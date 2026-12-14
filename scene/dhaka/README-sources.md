# Dhaka driving map sources

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The compiled `dhaka.json` database is derived from OpenStreetMap and is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep this credit with the map and supply the derived database under the same license when you distribute it.

Building heights where OpenStreetMap has no `height` or `building:levels` tag come from the [Google Open Buildings 2.5D Temporal Dataset](https://sites.research.google/gr/open-buildings/temporal/) (2023 epoch), © Google, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (also offered under ODbL 1.0). It is derived from Copernicus Sentinel-2 imagery. Credit it with the map wherever the heights are shown; the game does so in its credit line.

Footprints that OpenStreetMap has not mapped come from [Google Open Buildings v3](https://sites.research.google/gr/open-buildings/) (polygons from 2023 imagery), © Google, taken under its [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) option. The derived `dhaka.json` therefore stays one ODbL database with the OpenStreetMap data. They are credited beside OpenStreetMap in the game's credit line.

Where neither OpenStreetMap nor Open Buildings has a footprint, the [Overture Maps Foundation](https://overturemaps.org) buildings theme (release 2026-11-18.0, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)) fills it from its Microsoft and Google machine-learned footprints. Overture heights also replace a guessed height where the outlines agree.

The facade kit ([facades.md](facades.md)) reads the district's OpenStreetMap building tags and shop points from `facade-tags.json`, which [facade_tags.py](facade_tags.py) derives from the same Geofabrik snapshot.

Tree density comes from [ESA WorldCover 10 m 2021 v200](https://esa-worldcover.org) (© ESA WorldCover project 2021, contains modified Copernicus Sentinel data, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Its tree class is kept as the survey's `treeCover` mask, and half its clear cells get a planted tree.

Streets, lakes, buildings, green spaces, trees, walking paths, plazas and place names come from the [Geofabrik Bangladesh extract](https://download.geofabrik.de/asia/bangladesh.html). The snapshot `bangladesh-261212.osm.pbf`, dated 12 December 2026, is 356,343,120 bytes with SHA-256 `eae9e896d991cffe0bb062b060e943e8459d07c8673c5bb2f5daa9a1bec797d9`.

## Privacy · গোপনীয়তা

The game on the website sends a small anonymous health report when you start and once a minute while you play: a random session number that lives only in this tab, the game version, phone or desktop, a frame-rate range, the graphics quality step, solo or online with the number of players online, and up to three error messages. It never sends your IP address, cookies, browser details, position, name, guest ID or room code. Reports are kept for three months, then deleted. To turn it off, add `?telemetry=0` to the address, or turn on Do Not Track or Global Privacy Control in your browser. Nothing is sent when the game runs on your own computer.

ওয়েবসাইটের গেমটি শুরুতে এবং খেলার সময় প্রতি মিনিটে একটি ছোট বেনামি অবস্থা-রিপোর্ট পাঠায়: শুধু এই ট্যাবে থাকা একটি এলোমেলো সেশন নম্বর, গেমের সংস্করণ, ফোন না ডেস্কটপ, ফ্রেম-রেটের একটি সীমা, গ্রাফিক্স মানের ধাপ, একা না অনলাইনে (অনলাইনে কতজন খেলোয়াড়), এবং সর্বোচ্চ তিনটি ত্রুটির বার্তা। আপনার আইপি ঠিকানা, কুকি, ব্রাউজারের তথ্য, অবস্থান, নাম, গেস্ট আইডি বা রুম কোড কখনো পাঠানো হয় না। রিপোর্ট তিন মাস রাখা হয়, তারপর মুছে যায়। বন্ধ করতে ঠিকানার শেষে `?telemetry=0` যোগ করুন, অথবা ব্রাউজারে Do Not Track বা Global Privacy Control চালু করুন। নিজের কম্পিউটারে চালালে কিছুই পাঠানো হয় না।

## Rebuild

Download the snapshot into a writable cache directory, then run this command at the repository root.

```sh
uv run scene/dhaka/region/heights.py /path/to/cache      # heights-2023.npz, about 70 MB, 2 minutes
uv run scene/dhaka/region/footprints.py /path/to/cache   # openbuildings-v3.csv, streams a 2 GB tile, 3 minutes
uv run scene/dhaka/region/overture.py /path/to/cache     # overture-buildings.csv, bbox query of the S3 release
uv run scene/dhaka/region/worldcover.py /path/to/cache   # worldcover.npz, a window of tile N21E090
DHAKA_HEIGHTS=/path/to/cache/heights-2023.npz DHAKA_FOOTPRINTS=/path/to/cache/openbuildings-v3.csv \
DHAKA_OVERTURE=/path/to/cache/overture-buildings.csv DHAKA_WORLDCOVER=/path/to/cache/worldcover.npz \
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

## Shop and building names

`deck/stores.json` puts the real names of shops, restaurants, banks, pharmacies, hospitals, schools, mosques, offices, hotels and named buildings on the walls they stand behind. `stores/collect.py` builds it, and `stores/counts.json` records what it kept, by source, zone and category. It also records how many of the businesses mapped within 45 m of Gulshan Avenue, Banani Road 11 and Kamal Ataturk Avenue got a sign (335 of 344 and 423 of 431 in this build). For Gulshan 1, Gulshan 2 north, Banani and Hatirjheel, it records the signed businesses per km² and why each Overture row there was dropped. `stores/ids.json` lists each sign's source id (`n`, `w` or `r` with an OSM id, or `o:` with an Overture id) and its building, so a test can check that no business stands on two buildings. The sidecar stays out of the game build.

- [OpenStreetMap](https://www.openstreetmap.org/copyright) supplies most of the names, from the same Geofabrik extract as `dhaka.json`. The collector keeps nodes and areas tagged `shop`, `amenity` (restaurants, cafes, fast food, banks, pharmacies, hospitals, clinics, schools, places of worship, fuel and similar), `office`, `tourism=hotel`, `craft`, `healthcare` or `brand`, and buildings that have a `name`. It keeps `name`, `name:en`, `name:bn`, `brand` and `addr:street`. The data is © OpenStreetMap contributors, under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). `stores.json` is a derived database under the same licence.
- [Overture Maps Foundation Places](https://docs.overturemaps.org/guides/places/) fills gaps where OpenStreetMap has no storefront. The theme is published under the [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/), and its Foursquare records are under Apache 2.0. Each row lists its sources and their licences. The collector keeps only rows whose every source is CDLA Permissive 2.0 (Meta, Microsoft, Uberall, PinMeTo, DAC) or CC0 1.0 (AllThePlaces). Foursquare rows are left out. A row must also have a storefront category and no OpenStreetMap business with a similar name within 45 m. Its confidence must be at least 0.9, or 0.65 on Banani's shopping streets (survey `[-1650, -1700, -1050, -700]`), along Gulshan Avenue (`[-1600, -350, 50, 150]`) and in Gulshan 2 north (`[-2700, -1100, -1500, 300]`). Mid-confidence rows there are mostly real storefronts. Rows named after another town or district, such as "Cox's Bazar" or "Dhanmondi", are dropped as misplaced. A trailing "Gulshan" or "Banani" is removed from the name. Overture does not require attribution, but the game credits it as "Places: Overture Maps" beside "© OpenStreetMap contributors". CDLA Permissive 2.0 allows the data to be combined with the ODbL database, as long as the CDLA terms stay with it.
- No Google Maps, Google Places or Street View data or imagery is used, and no page was scraped.

Names are shown as plain text in a generic style for their category, such as a green cross for pharmacies or a pediment for banks. Chains such as KFC, Pizza Hut or Aarong get the same plain style as everyone else. No logo, brand artwork, trademark colour scheme or slogan is used. English comes from `name:en` or a Latin `name`, and Bangla from `name:bn` or a Bengali `name`. A sign shows both when both are mapped, and one when only one is mapped. It never shows a transliteration. Descriptions after a comma or a bar, addresses such as "House 12", and generic labels such as "Pharmacy" are dropped. Spellings are otherwise kept as mapped, so "MS Phramacy" stays as it is. A business mapped twice, as two OSM features or as OSM and Overture with the same letters and digits within 80 m, gets one sign. A complex whose footprints share a name gets one name, on the largest footprint. Differences between OSM and the street today are listed in [osm-fixes.md](region/osm-fixes.md).

Coordinates: `dhaka.json` is in survey metres (south, east), but `stores.json` uses the game's axes (south, west), so a survey point `[s, e]` is `[s, -e]` in `stores.json`. `stores.json` lists its row columns, and a test pins five landmarks (Westin, Azad Masjid, Navana Tower, Unimart and Bata on Gulshan Avenue) to their surveyed buildings.

Placement uses the walls the game draws. In the detailed district, the walls are the `dhaka.json` footprints, with the same road clearance and simplification as `scene/editions/stage.mjs`. Outside it, they are the regional boxes in `region/world.json.gz`. A business goes on the building that contains it, or the nearest one within 22 m in the district and 30 m in the region. It faces the street-facing wall nearest to it, and a wall facing its `addr:street` wins. A wall counts as facing a street only if it runs along that street, within about 53°, so an end wall whose view runs down the pavement to a far crossing gets no shop sign. Signs on one wall are packed side by side and then floor by floor, up to six floors, at 2.7 m and every 3.3 m above that. A full wall spills onto the building's other street walls, the nearest first. A fascia is 2.4 to 6.5 m wide (8.5 m for a mall) and 0.7 to 1.0 m high. A name made only of trade words ("Saloon", "Tailor Shop", "Electronics Shop", "Police Box") is a category, not a business, and is dropped. Named buildings that share a name within 600 m show it once. Named towers of at least 22 m, or 14 m when the name says Tower, Plaza, Centre, Complex, Mall, Market or Bhaban, get rooftop lettering along their longest street wall. Other named buildings get a sign over the entrance.

Heights and footprints come from the current `dhaka.json`, including measured heights and the Open Buildings gap-fill footprints. Rerun the collector after either changes; a test checks that every rooftop name sits on its building's surveyed height. The collector follows the landmark plan that `scene/editions/stage.mjs` builds the district with. `stores/plan.mjs` exports it, and it needs Bun. The OSM buildings that the landmark models replace are dropped, and the models' plots are cut out of their neighbours. A business inside a model gets no wall sign. Instead, Police Plaza Concord, Bashundhara City, Pan Pacific Sonargaon, InterContinental Dhaka and Jamuna Future Park carry their names on the model's roof. Overture rows that name a model elsewhere are dropped as misplaced. A tall building with no name of its own (30 m or more) takes the name of the OSM hotel, shopping mall or hospital inside it. Each Open Buildings gap-fill tower of 60 m or more takes the nearest Overture hotel within 120 m, one to one, and that hotel's sign moves to the tower. This is how the Banani Sheraton, which is missing from OSM, gets its name on its 68.5 m tower on Kemal Ataturk Avenue.

The covered area runs from the district's north edge to Dhanmondi, which is survey `[-2900, -4800, 5000, 1950]` (south, east). It includes Gulshan, Banani, Mohakhali, Tejgaon, Hatirjheel, Kawran Bazar, Panthapath and Dhanmondi. The game draws only the signs near the camera, from two canvas atlases: 64 fascias within 150 m and 32 rooftop names within 950 m, or 16 rooftop names on phones, which also use half-size atlases. Road-life's generic shopfronts stay only on walls that have no real sign within 9 m.

### Rebuild

```sh
cache="${TMPDIR:-/tmp}/dhaka-stores"
mkdir -p "$cache"
# optional: overture places for the same box. it is about 11 MB, so keep it out of git.
uvx overturemaps download --bbox=90.366,23.733,90.440,23.810 -f geoparquet --type=place -o "$cache/places.parquet"
uv run scene/dhaka/stores/collect.py /path/to/bangladesh-261212.osm.pbf "$cache/places.parquet"
bun test scene/dhaka/stores.test.mjs
```

The places file used here was downloaded on 13 December 2026. Rerun the collector whenever `dhaka.json` or `region/world.json.gz` changes, for example after a height join, so rooftop names sit on the roofs the game draws. Without the parquet path, the collector uses OpenStreetMap only.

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
