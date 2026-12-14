# Dhaka city-wide beautification

Branch `dhaka/beautify`, cut from `dhaka/integration` (e67ac2d, which already contains `dhaka/bus-fix`). It is checked against the live build.

## What changed

- **Facade kit, whole district.** The Gulshan and Banani facade kit now draws all ~37,400 district buildings. See [facades.md](../scene/dhaka/facades.md). Typologies come from OpenStreetMap tags (`facade-tags.json`), heights, footprints, frontage and shop density. Special facades (fins, frames, cladding, canopies, LED screens) are inferred by rule. No reference annotations are used, and nothing is derived from reference footage.
- **Streetscape, whole district.**
  - medians and hedges on every paired carriageway
  - footpath finish, kerb paint and drain covers on every road 9 m or wider
  - street-tree rows
  - compound walls and gates for villas, and for apartments on the walled avenues
  - utility poles with collision, cable bundles, coils, transformers and service drops on roads narrower than 12 m
- **Regional layer.** Beyond the district (Kawran Bazar, Tejgaon, Hatirjheel, Dhanmondi), the boxes wear the kit's canvases: apartments, walk-ups, offices, shop rows and car parks. They get weathering, ground and corner occlusion, glass roughness and lit windows. Within one 560 m chunk of the camera, roofs get water tanks and stair huts, and local roads get poles and wires.
- **Light and air.**
  - ground-floor ambient occlusion baked into vertex colours
  - Dhaka haze, a golden dusk and a smoggy night (`place.air`)
  - the kit's footpaths catch the lamps' pools
- **From hifi round 3:**
  - original LED adverts
  - clipped median hedges and leaf-card bushes
  - old rain trees on Gulshan Avenue
  - walled avenue apartments
  - 97 gap-fill footprints dropped for lying on roads

## Budgets

Measured on the Mac with `perf.mjs` at 4× CPU throttle, 1280×720, 18:00. Load average was under 10, and no other browser was running.

| | live (e67ac2d) | after (CI run 49395867124), runs 1 / 2 |
|---|---|---|
| Dhaka density, driving | 41 fps | **34 / 33 fps** |
| Dhaka density, driving + turning | 45 fps | 34 / 34 fps |
| Dhaka density, idle at spawn | 56 fps | 53 / 53 fps |
| Driving p95 frame | 37 ms | 41 ms |
| Heap while driving | ~370 MB | ~470–520 MB |
| Download | 44.6 MB (content-length, live) / 41.9 MB (integration web-dist, gzip) | 45.1 MB (web-dist, gzip): +7.6% |

The district's draw calls were the cost: 227 draws on live. The first port reached 325 draws and 28 fps. That was cut back with:

- facade details drawn within 240 m (180 m on phones) instead of a reach of about 680 m
- 400 m streetscape tiles built lazily, with a 300 m reach
- 224 m tree cells
- a 20% WorldCover canopy fill instead of 50%
- no shadows from poles or roof props
