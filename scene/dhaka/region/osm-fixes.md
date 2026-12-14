# Buildings missing from OpenStreetMap

These towers stand in the Google Open Buildings v3 footprints (2023 imagery) but have no outline in the OpenStreetMap snapshot the Dhaka survey uses (2026-12-12). The game fills them in from Open Buildings (`footprint: "openbuildings"` in `dhaka.json`). Mapping them in OpenStreetMap is the lasting fix: a person checks each against current imagery in an OSM editor and draws the outline, with `building:levels` where known. Then re-pin the snapshot and rebuild. Do not import this list automatically.

Heights are the upper quartile of the Open Buildings 2.5D Temporal grid (2023, CC BY 4.0) over each footprint. Positions are footprint centres.

403 added footprints are 20 m or taller. These are the 60 tallest:

| # | latitude | longitude | height (m) | footprint (m²) | OSM |
|---|---|---|---|---|---|
| 1 | 23.793877 | 90.404657 | 68.6 | 632 | [view](https://www.openstreetmap.org/#map=19/23.793877/90.404657) |
| 2 | 23.793728 | 90.405465 | 68.5 | 308 | [view](https://www.openstreetmap.org/#map=19/23.793728/90.405465) |
| 3 | 23.801917 | 90.406531 | 61.0 | 175 | [view](https://www.openstreetmap.org/#map=19/23.801917/90.406531) |
| 4 | 23.793862 | 90.404860 | 59.5 | 526 | [view](https://www.openstreetmap.org/#map=19/23.793862/90.404860) |
| 5 | 23.807599 | 90.417264 | 53.0 | 315 | [view](https://www.openstreetmap.org/#map=19/23.807599/90.417264) |
| 6 | 23.795734 | 90.410892 | 51.8 | 127 | [view](https://www.openstreetmap.org/#map=19/23.795734/90.410892) |
| 7 | 23.807289 | 90.401204 | 50.0 | 1478 | [view](https://www.openstreetmap.org/#map=19/23.807289/90.401204) |
| 8 | 23.778620 | 90.416933 | 49.6 | 67 | [view](https://www.openstreetmap.org/#map=19/23.778620/90.416933) |
| 9 | 23.796970 | 90.414218 | 49.5 | 257 | [view](https://www.openstreetmap.org/#map=19/23.796970/90.414218) |
| 10 | 23.798241 | 90.411058 | 49.0 | 694 | [view](https://www.openstreetmap.org/#map=19/23.798241/90.411058) |
| 11 | 23.802891 | 90.410764 | 47.5 | 576 | [view](https://www.openstreetmap.org/#map=19/23.802891/90.410764) |
| 12 | 23.807391 | 90.400625 | 47.5 | 519 | [view](https://www.openstreetmap.org/#map=19/23.807391/90.400625) |
| 13 | 23.791187 | 90.400954 | 47.4 | 420 | [view](https://www.openstreetmap.org/#map=19/23.791187/90.400954) |
| 14 | 23.773511 | 90.423936 | 46.0 | 5405 | [view](https://www.openstreetmap.org/#map=19/23.773511/90.423936) |
| 15 | 23.802216 | 90.414576 | 46.0 | 100 | [view](https://www.openstreetmap.org/#map=19/23.802216/90.414576) |
| 16 | 23.768072 | 90.398765 | 44.5 | 1028 | [view](https://www.openstreetmap.org/#map=19/23.768072/90.398765) |
| 17 | 23.776642 | 90.417176 | 44.5 | 606 | [view](https://www.openstreetmap.org/#map=19/23.776642/90.417176) |
| 18 | 23.795570 | 90.413397 | 44.2 | 241 | [view](https://www.openstreetmap.org/#map=19/23.795570/90.413397) |
| 19 | 23.781191 | 90.415355 | 43.5 | 338 | [view](https://www.openstreetmap.org/#map=19/23.781191/90.415355) |
| 20 | 23.798836 | 90.412905 | 43.5 | 342 | [view](https://www.openstreetmap.org/#map=19/23.798836/90.412905) |
| 21 | 23.807106 | 90.400573 | 43.5 | 482 | [view](https://www.openstreetmap.org/#map=19/23.807106/90.400573) |
| 22 | 23.774478 | 90.407227 | 43.0 | 181 | [view](https://www.openstreetmap.org/#map=19/23.774478/90.407227) |
| 23 | 23.803956 | 90.412024 | 42.5 | 260 | [view](https://www.openstreetmap.org/#map=19/23.803956/90.412024) |
| 24 | 23.765784 | 90.406514 | 42.0 | 309 | [view](https://www.openstreetmap.org/#map=19/23.765784/90.406514) |
| 25 | 23.795300 | 90.410688 | 41.8 | 349 | [view](https://www.openstreetmap.org/#map=19/23.795300/90.410688) |
| 26 | 23.800174 | 90.418629 | 41.5 | 369 | [view](https://www.openstreetmap.org/#map=19/23.800174/90.418629) |
| 27 | 23.794602 | 90.410076 | 41.0 | 177 | [view](https://www.openstreetmap.org/#map=19/23.794602/90.410076) |
| 28 | 23.765806 | 90.423231 | 40.5 | 727 | [view](https://www.openstreetmap.org/#map=19/23.765806/90.423231) |
| 29 | 23.789557 | 90.401068 | 40.5 | 388 | [view](https://www.openstreetmap.org/#map=19/23.789557/90.401068) |
| 30 | 23.793969 | 90.412136 | 40.0 | 569 | [view](https://www.openstreetmap.org/#map=19/23.793969/90.412136) |
| 31 | 23.767758 | 90.431134 | 39.5 | 1016 | [view](https://www.openstreetmap.org/#map=19/23.767758/90.431134) |
| 32 | 23.773095 | 90.425227 | 39.5 | 386 | [view](https://www.openstreetmap.org/#map=19/23.773095/90.425227) |
| 33 | 23.774406 | 90.406991 | 39.5 | 253 | [view](https://www.openstreetmap.org/#map=19/23.774406/90.406991) |
| 34 | 23.781518 | 90.418074 | 39.5 | 97 | [view](https://www.openstreetmap.org/#map=19/23.781518/90.418074) |
| 35 | 23.790571 | 90.419494 | 39.0 | 183 | [view](https://www.openstreetmap.org/#map=19/23.790571/90.419494) |
| 36 | 23.796903 | 90.404448 | 39.0 | 218 | [view](https://www.openstreetmap.org/#map=19/23.796903/90.404448) |
| 37 | 23.792962 | 90.404967 | 38.9 | 222 | [view](https://www.openstreetmap.org/#map=19/23.792962/90.404967) |
| 38 | 23.802582 | 90.404132 | 38.0 | 194 | [view](https://www.openstreetmap.org/#map=19/23.802582/90.404132) |
| 39 | 23.804451 | 90.407772 | 38.0 | 290 | [view](https://www.openstreetmap.org/#map=19/23.804451/90.407772) |
| 40 | 23.796366 | 90.434833 | 37.9 | 142 | [view](https://www.openstreetmap.org/#map=19/23.796366/90.434833) |
| 41 | 23.798075 | 90.416726 | 37.9 | 263 | [view](https://www.openstreetmap.org/#map=19/23.798075/90.416726) |
| 42 | 23.790276 | 90.407912 | 37.5 | 334 | [view](https://www.openstreetmap.org/#map=19/23.790276/90.407912) |
| 43 | 23.804182 | 90.418206 | 37.5 | 345 | [view](https://www.openstreetmap.org/#map=19/23.804182/90.418206) |
| 44 | 23.789713 | 90.401065 | 37.0 | 202 | [view](https://www.openstreetmap.org/#map=19/23.789713/90.401065) |
| 45 | 23.766307 | 90.428325 | 36.6 | 204 | [view](https://www.openstreetmap.org/#map=19/23.766307/90.428325) |
| 46 | 23.787702 | 90.420266 | 36.6 | 218 | [view](https://www.openstreetmap.org/#map=19/23.787702/90.420266) |
| 47 | 23.796181 | 90.410197 | 36.5 | 349 | [view](https://www.openstreetmap.org/#map=19/23.796181/90.410197) |
| 48 | 23.766775 | 90.436382 | 36.4 | 862 | [view](https://www.openstreetmap.org/#map=19/23.766775/90.436382) |
| 49 | 23.802523 | 90.404346 | 36.1 | 248 | [view](https://www.openstreetmap.org/#map=19/23.802523/90.404346) |
| 50 | 23.782087 | 90.426802 | 36.0 | 378 | [view](https://www.openstreetmap.org/#map=19/23.782087/90.426802) |
| 51 | 23.779000 | 90.417769 | 35.8 | 87 | [view](https://www.openstreetmap.org/#map=19/23.779000/90.417769) |
| 52 | 23.771961 | 90.406244 | 35.5 | 219 | [view](https://www.openstreetmap.org/#map=19/23.771961/90.406244) |
| 53 | 23.793917 | 90.404261 | 35.5 | 77 | [view](https://www.openstreetmap.org/#map=19/23.793917/90.404261) |
| 54 | 23.800023 | 90.419777 | 35.5 | 82 | [view](https://www.openstreetmap.org/#map=19/23.800023/90.419777) |
| 55 | 23.766410 | 90.425356 | 35.0 | 535 | [view](https://www.openstreetmap.org/#map=19/23.766410/90.425356) |
| 56 | 23.771956 | 90.406477 | 34.8 | 199 | [view](https://www.openstreetmap.org/#map=19/23.771956/90.406477) |
| 57 | 23.796473 | 90.434770 | 34.8 | 171 | [view](https://www.openstreetmap.org/#map=19/23.796473/90.434770) |
| 58 | 23.766233 | 90.425300 | 34.5 | 1084 | [view](https://www.openstreetmap.org/#map=19/23.766233/90.425300) |
| 59 | 23.785400 | 90.399890 | 34.5 | 52 | [view](https://www.openstreetmap.org/#map=19/23.785400/90.399890) |
| 60 | 23.788983 | 90.407262 | 34.5 | 122 | [view](https://www.openstreetmap.org/#map=19/23.788983/90.407262) |

## Gulshan Road 69

Road 69 in Gulshan 2 (about 23.802–23.804 N, 90.409–90.413 E) shows the gap clearly. Open Buildings adds three towers there: 47.5 m at 23.802891, 90.410764; 42.5 m at 23.803956, 90.412024; and 33.2 m at 23.803046, 90.411997. A fourth, 48 m tall and about 680 m² at 23.802218, 90.410962, shows in the height grid but has no v3 footprint at the 0.75 confidence the game uses, so the game still lacks it.

## Possibly demolished

These OSM outlines near Road 69 have under 15% built cells in the 2023 height grid. They may be demolished, rebuilt or just low and missed by the model. The game keeps them. Check them on the ground or against current imagery.

| way | share built in 2023 |
|---|---|
| [440930804](https://www.openstreetmap.org/way/440930804) | 0% |
| [440930853](https://www.openstreetmap.org/way/440930853) | 0% |
| [1428409781](https://www.openstreetmap.org/way/1428409781) | 0% |
| [1435744746](https://www.openstreetmap.org/way/1435744746) | 0% |
| [538979498](https://www.openstreetmap.org/way/538979498) | 0% (the Gulshan Lake Park amphitheatre, low by design) |
| [429021152](https://www.openstreetmap.org/way/429021152) | 12% |
| [440930851](https://www.openstreetmap.org/way/440930851) | 12% |
| [1127926357](https://www.openstreetmap.org/way/1127926357) | 14% |
| [1127926364](https://www.openstreetmap.org/way/1127926364) | 14% |

# OpenStreetMap differences seen on the ground

The game takes names and positions from OpenStreetMap as they are, typos included. This file lists places where 2026 walk-through footage disagrees with the map. Each is a candidate edit for openstreetmap.org, made by someone who has checked it locally. Nothing here changes the game's data. The game picks up a fix when the extract is refreshed and the collectors run again.

| Place | OSM today | On the ground | Game behaviour |
| --- | --- | --- | --- |
| Gulshan 2 Circle, way 498432169 (Doreen Tower, 6A North Avenue) | `name=Four Points by Sheraton` | The sign reads "Crowne Plaza Dhaka-Gulshan" | Shows "Four Points by Sheraton". Overture has a "Crowne Plaza Dhaka" row on the same building. The store collector drops it, because an Overture hotel within 40 m of a mapped hotel counts as already mapped. |
| Tasty Treat, Banani Road 11 | Not mapped near Road 11. The nearest `Tasty Treat` nodes are on Gulshan–Badda Link Road (n7292502562) and in Badda. | A branch trades on Road 11 | No Tasty Treat sign on Road 11 until it is mapped. |
| Bulu Ocean Tower, Banani (ways 341373699, 1105617004, 1105617005, 1453040710) | Four footprints carry the same name | One complex | The store collector draws the name once, on the largest footprint. |
