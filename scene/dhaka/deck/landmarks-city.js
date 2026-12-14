// the city's other recognisable buildings, as original low-poly models built
// from primitives in metres. landmarks.js owns the geometry kit and passes it in,
// so this module imports nothing and has no cycle with it.

// sites in the same shape as landmarks.js publishes: id, name, latitude,
// longitude, osm, x, z, heading, height, footprint, view. kit is the helper set.
export function describeCity(kit) {
  return [];
}

// draw one site into the shared buckets.
export function buildCity(builder, site, kit) {}
