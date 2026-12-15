# Dhaka region

The pack covers 24 km north to south and 20 km west to east around central Dhaka. It runs from Abdullahpur and Uttara past Hazrat Shahjalal International Airport (DAC), south across the Buriganga to Keraniganj and Postogola, and from the Turag at Gabtoli east to the Balu and the Purbachal Expressway. Coordinates are local metres south (x) and west (z) of 23.7806 N, 90.4168 E (Gulshan 1): `x = (23.7806 − lat) × 111100` and `z = (90.4168 − lon) × 101900`. The detailed district mesh covers the core `[-2900, -1950, 1550, 1750]` (north, east, south, west). The regional layer adds 30,792 road polylines, 170,000 simplified building volumes, 39 reachable destinations, the DAC runway, Dhaka Metro Rail Line 6 and 19 metro station records.

Destinations include Gulshan 1 and 2 Circles, Banani Road 11, Police Plaza Concord, Hatirjheel and four of its road bridges (Modhubag, the Gulshan link, west and Rampura), Tejgaon, Bashundhara City, Jatiya Sangsad Bhaban (Parliament House), Farmgate, Dhanmondi and its lake, Shahbag, the Central Shaheed Minar, Curzon Hall, Motijheel, Kamalapur, Old Dhaka, Lalbagh Fort, Ahsan Manzil, Sadarghat, Jatrabari, Mirpur, Uttara, Bashundhara R/A, Kuril and Shahjalal International Airport. Each snaps to a road node that can be reached from Gulshan 1 and driven back from, and the build fails if a site drifts more than 450 m.

## Sources and limits

- [OpenStreetMap](https://www.openstreetmap.org/copyright) supplies the roads, buildings, airport, metro, water and land use through [Geofabrik's Bangladesh extract](https://download.geofabrik.de/asia/bangladesh.html) dated 2026-12-12. The derived database in [world.json.gz](world.json.gz) is © OpenStreetMap contributors, licensed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Keep the attribution visible in the game and offer this database and its collector alongside it. Roads keep shared vertices and mapped one-way directions. Turn restrictions and live closures are omitted. Widths are estimates where tags are missing. Building heights use the `height` tag, then `building:levels`, then the [Google Open Buildings 2.5D Temporal Dataset](https://sites.research.google/gr/open-buildings/temporal/) (2023, © Google, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), derived from Copernicus Sentinel-2), sampled by [heightgrid.py](heightgrid.py) from the grid [heights.py](heights.py) caches. The rest are estimates. In this build 320,538 of 718,046 regional footprints take a measured height. Across the playable core (23.735–23.81 N, 90.365–90.43 E: Gulshan, Banani, Tejgaon, Hatirjheel, Kawran Bazar and Dhanmondi), 73.6% of 95,036 footprints have a mapped or measured height: 64.2% from Open Buildings, 8.9% from `building:levels` and 0.5% from `height`. Buildings are oriented boxes that approximate the outlines. The 170,000 kept boxes favour large and tall footprints. Boxes that would overlap a road, the runway or the landmark models are dropped. English names are used where mapped. Otherwise the `ref` or a generic label is used.
- [world.webp](world.webp) is an original 3,413 × 4,096 north-up map texture at 5.86 m per pixel. It is painted only from the same OpenStreetMap water, land use, building, rail and road geometry, over a procedural ground pattern. It contains no satellite or aerial imagery and no third-party map tiles. As a work produced from the database, it carries the same © OpenStreetMap contributors attribution.
- [world.bin](world.bin) is a 513 × 513 grid of signed little-endian metres. It is flat, with every sample at 0 m. Dhaka lies on a low river plain, and one datum keeps the district, bridges and airfield level. No elevation data is used.
- The DAC runway endpoints come from the mapped 14/32 centreline inside the Shahjalal aerodrome outline. Runway 14 is listed first. Ground access is the reachable road node nearest the largest mapped passenger terminal. Airport geometry and flight behaviour are game approximations and must not be used for navigation.
- Transit is Dhaka Metro Rail Line 6 (Uttara North to Motijheel), taken from its route relation. The `elevated` list holds its viaduct ways. MRT Line 5 is skipped because it is mapped under construction. Timetables are simulated. The lake and rivers appear on the map texture. Ferries are not in `world.json.gz`; the boats have their own pack, described under Water transit below.
- Parliament House (way 24448328) and Bashundhara City (way 24448713) are drawn by the landmark models in [landmarks.js](../deck/landmarks.js). Their outlines are left out of the regional buildings and roof texture. The Novo Theatre, Pan Pacific Sonargaon, InterContinental, Jamuna Future Park, Terminal 3 and Hatirjheel amphitheatre models in [landmarks-city.js](../deck/landmarks-city.js) also own their ground. Any other box that a landmark footprint touches is also dropped. The landmark names, outlines and footprints are read through [sites.mjs](sites.mjs).

## Water transit

[water-routes.js](../deck/water-routes.js) holds Dhaka's boat services, collected from the same Geofabrik extract by [water/collect.py](../water/collect.py). It is © OpenStreetMap contributors, licensed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), like the rest of this pack, and the same attribution applies.

- Routes are `route=ferry` ways, pinned by id: the Hatirjheel water taxi (ways 604886517 and 1260771418 from FDC through Police Plaza to Gulshan Lake, and way 604883278 from Police Plaza to Rampura), the Buriganga launch from Babu Bazar past Sadarghat to Lalkuthi (ways 661285938, 332502218 and 991040943), the Zinzira crossing (ways 859921889 and 859921891) and, as scenery only, the Dhaka–Chandpur launch way 332502218 as far as the regional boundary. Joining ways into lines, and running each line out and back, is the game's choice. Timetables, fleets and speeds are simulated.
- Jetties are the mapped `amenity=ferry_terminal` features. Bengali names come from `name` or `name:bn`. "বাবুবাজার ঘাট" and "জিনজিরা ফেরিঘাট" are editorial spellings for terminals mapped with an English name only. When a route passes a terminal out in the stream, the collector adds a berthing call to the nearest bank, 9 m off the mapped shore. A terminal mapped as a building berths at its waterside corner.
- Water areas are the mapped `natural=water` or `waterway=riverbank` polygons that the routes cross (Hatirjheel Lake, Gulshan-Badda Lake and the Buriganga), clipped to 300 m around the routes. Every route sample must fall inside them, except within 70 m of a berth.
- Each jetty's landing is the kerb of the nearest dry surface street in `world.json.gz`, faced along the street with the jetty on the left, as Dhaka drives.
- The boats, pontoons and gangways are original models in [boats.js](../deck/boats.js), built from primitives. No vessel livery, logo or photograph is used.
- The noka's waters ([noka-waters.js](../deck/noka-waters.js), baked by [water/noka.mjs](../water/noka.mjs)) add Banani Lake's outline and the streets that cross the lakes at grade. Both are taken from the district's OpenStreetMap water and roads (© OpenStreetMap contributors, ODbL 1.0). The ghats are placed by the game beside the mapped terminals or a lakeside street. The nokas, the ghat walks and the lakebed are original procedural models with no textures.

```sh
uv run scene/dhaka/water/collect.py "$cache/bangladesh.osm.pbf" "$cache"  # deck/water-routes.js, about 40 seconds
bun test scene/dhaka/water.test.mjs
```

## Rebuilding

Run these from the repository root with Bun, uv and [osmium-tool](https://osmcode.org/osmium-tool/) installed. The cache and the intermediate files stay outside the repository.

```sh
cache="${TMPDIR:-/tmp}/dhaka-region"
mkdir -p "$cache"
curl -fLsS -o "$cache/bangladesh.osm.pbf" https://download.geofabrik.de/asia/bangladesh/bangladesh-261212.osm.pbf
uv run scene/dhaka/region/extract.py "$cache/bangladesh.osm.pbf" "$cache"  # crops with osmium, about 1.5 minutes
uv run scene/dhaka/region/heights.py "$cache"                            # heights-2023.npz from open buildings
DHAKA_HEIGHTS="$cache/heights-2023.npz" uv run scene/dhaka/region/build.py "$cache"  # world.json.gz
uv run scene/dhaka/region/raster.py "$cache"                             # world.webp and world.bin
uv run scene/dhaka/region/check.py
```

The pinned extract is 356,343,120 bytes, with SHA-256 `eae9e896d991cffe0bb062b060e943e8459d07c8673c5bb2f5daa9a1bec797d9` and MD5 `2c59940a5e371c4023a3e49a615719d3`. Geofabrik rotates snapshots. With a newer extract, recheck the metro relation, runway, terminal and landmark way IDs, then review the snap distances the build prints. The check reads only the files in the distribution. It traverses the directed graph out from Gulshan 1 and back, and requires every destination, the airport access point and the district core to be on that round-trip network. It also checks the runway, stations, building limits and raster sizes.
