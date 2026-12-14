# The 6ix licensing and credits

The [MIT license](LICENSE) covers the original source code and documentation by Rami Maalouf. The project includes software, data and media with separate terms. Keep the relevant notices when redistributing them.

## Software

| Component | License and credits |
| --- | --- |
| [Exact](https://github.com/expo/exact), including the generated CLI and starter code | [MIT](deck/exact-license.txt), © 2026 650 Industries, Inc. (Expo) |
| [Three.js](https://github.com/mrdoob/three.js), bundled in `deck/three.js` | [MIT](deck/three-license.txt), © 2010-2026 Three.js authors |
| [Earcut 3.0.2](https://github.com/mapbox/earcut/tree/v3.0.2), included in Three.js | [ISC](deck/three-license.txt), © 2024 Mapbox |
| [Draco](https://github.com/google/draco) glTF decoder, in `deck/draco/` | [Apache 2.0](deck/draco/draco-license.txt), © 2017 The Draco Authors |

Dependencies installed separately retain their own licenses. The [scene](scene/package.json) and [hosting](hosting/package.json) manifests list the direct JavaScript dependencies.

## Maps and public data

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The derived databases are available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/), including geographic data embedded in generated JavaScript and Rust files. The [Toronto data inventory](README.md#data-and-assets) lists the local extracts. The Toronto scene in `deck/bremner.glb` and the illustrated [launch map](launch/public/media/map.webp) also use this data.

Contains information licensed under the [Open Government Licence - Toronto](https://open.toronto.ca/open-data-licence/), including traffic counts and TTC schedule data. See the [Toronto sources and modifications](README.md#data-and-assets).

The following regional notes give the sources, licenses, modifications and required attribution for each map pack. Keep the notices with the data.

| Region | Sources |
| --- | --- |
| New York | [Midtown](scene/nyc/README.md), [regional map](scene/nyc/region/README.md), [street activity](scene/editions/activity/README.md) |
| Beirut and Lebanon | [Beirut Urban Lab, CNRS and OpenStreetMap](scene/beirut/README-sources.md), [regional map](scene/beirut/region/README-sources.md), [terrain and satellite imagery](scene/lebanon/README-sources.md) |
| Dubai | [Downtown](scene/dubai/README-sources.md), [regional map, imagery and Copernicus WorldDEM-30 obligations](scene/dubai/region/README-sources.md) |
| San Francisco | [City](scene/sf/README-sources.md), [Bay Area](scene/sf/region/README-sources.md) |
| Dhaka (in development) | [Dhaka pipeline](docs/PIPELINE.md), [Dhaka edition notes](#dhaka-edition) |

If you operate your own deployment, check the terms for the optional live [weather](https://open-meteo.com/en/terms) and [aircraft](https://www.adsb.lol/) services separately.

## Street recordings

The three clips under `deck/ambience` use excerpts from these Toronto field recordings released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The [audio preparation script](scene/music/streets.mjs) selects sections of the high-quality MP3 previews, filters and crossfades them, and adjusts their loudness. Run `bun scene/music/streets.mjs` with FFmpeg installed to rebuild them.

| Game sound | Freesound sources |
| --- | --- |
| Daytime traffic | [Chinatown street, Toronto](https://freesound.org/people/TRP/sounds/616851/) by TRP |
| Nighttime traffic | [Distant traffic from a residential rooftop](https://freesound.org/people/TRP/sounds/572530/) by TRP |
| Sidewalk voices and footsteps | [Luminato food festival on John Street](https://freesound.org/people/geogblog/sounds/157829/) and [A walk through Toronto's Koreatown](https://freesound.org/people/geogblog/sounds/157713/) by geogblog |

## Models, artwork and fonts

- The Vector GT and Vector R adapt Car Concept by Eric Chadwick, © 2024 Darmstadt Graphics Group GmbH, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [vehicle credits and modifications](deck/vehicle-credits.txt) and [upstream exclusions](https://github.com/KhronosGroup/glTF-Sample-Assets/blob/main/Models/CarConcept/LICENSE.md).
- The Mint sedan and crossover and the Poly Haven textures and environments are [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The [asset list](README.md#data-and-assets) links to the originals.
- [Archivo](launch/public/fonts/archivo-license.txt), [Mr Dafoe](launch/public/fonts/mr-dafoe-license.txt) and [Anton](launch/concepts/anton-license.txt) carry their respective SIL Open Font License notices.
- The [launch artwork and film credits](launch/README.md#map-and-film) describe how the illustrations, game footage and effects were made. The MIT license does not cover the project's standalone artwork, audio, videos, wordmark or branding. For permission to reuse those materials beyond existing rights, [contact Rami Maalouf](https://www.linkedin.com/in/rami-m).
- Names, logos, crests and trademarks belong to their respective owners. This independent game is not affiliated with or endorsed by the public agencies, transit operators or other brands depicted.

## Dhaka edition

GTA: The Dhaka is an unofficial, in-development edition of the original open-source game by Rami Maalouf. The [MIT license](LICENSE) and the notices above continue to apply to the shared code and data it builds on.

- Map data for Dhaka © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The [Dhaka pipeline](docs/PIPELINE.md) records the extracts, derived files and modifications. Keep this attribution with the Dhaka map pack and any screenshots of it.
- Building footprints that OpenStreetMap has not mapped come from [Google Open Buildings v3](https://sites.research.google/gr/open-buildings/), taken under its [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/) option so that the Dhaka survey stays a single ODbL database with the OpenStreetMap data. They are added only where they do not overlap a mapped building.
- Remaining footprint gaps are filled from [Overture Maps Foundation](https://overturemaps.org) buildings (ODbL 1.0). Tree density uses [ESA WorldCover 10 m 2021](https://esa-worldcover.org) (© ESA WorldCover project 2021, contains modified Copernicus Sentinel data, CC BY 4.0).
- Building heights without an OpenStreetMap height or level count come from the [Google Open Buildings 2.5D Temporal Dataset](https://sites.research.google/gr/open-buildings/temporal/) (2023 epoch), © Google, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), derived from Copernicus Sentinel-2 data. Only per-building heights joined to OpenStreetMap footprints are distributed. The raster stays in the build cache.
- The landmark models in `scene/dhaka/deck/landmarks.js` and `landmarks-city.js` are original low-poly models built from primitives, using public dimensions and mapped outlines only. They copy no 3D models, textures, logos or signage.
- Shop, restaurant, bank and building names on Dhaka's walls (`scene/dhaka/deck/stores.json`) come mainly from OpenStreetMap, under the same Open Database License 1.0. A few hundred extra storefronts come from [Overture Maps Foundation Places](https://docs.overturemaps.org/attribution/), using only records whose sources are under the [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/) (Meta, Microsoft and others) or CC0. The signs show names as plain text in generic category styles, never a logo, brand artwork, trademark colours or slogans. Names of businesses and chains belong to their owners, who do not endorse this game. See [stores sources](scene/dhaka/README-sources.md#shop-and-building-names).
- The [local landing page](scene/dhaka/landing/README.md) in `scene/dhaka/landing/` uses original hand-coded SVG illustrations made for the Dhaka edition, system fonts and no third-party photographs, artwork, fonts or audio. It does not use the Toronto edition's artwork, wordmark, film, music or branding, which remain excluded from the MIT license as described above.
- The in-game signs and interface use two locally bundled weights of Noto Sans Bengali, © 2025 The Noto Project Authors, under the [SIL Open Font License 1.1](scene/dhaka/deck/dhaka-bangla-OFL.txt). The unmodified Bengali subsets come from Fontsource 5.3.1.
- The Mint sedan and crossover, plus Poly Haven materials and skies, use the CC0 assets credited above. Dhaka's three-wheelers, pedal rickshaws, buses and shop illustrations are original to this edition. Its street ambience and radio stations are synthesised and composed in code. They use no recordings, including the Toronto street clips and radio songs credited above. The [Dhaka sound sources](scene/dhaka/README-sources.md#sound) list each one.
- Dhaka place names and Bangla signs are used for reference. The landmarks on the landing page are generic silhouettes. The Dhaka edition is not affiliated with or endorsed by any game publisher, Dhaka city corporation, transport authority, operator or brand.
