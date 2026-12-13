# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium==4.2.0"]
# ///
"""stream the bangladesh pbf into a small dhaka cache in local game metres.

usage: uv run scene/dhaka/region/extract.py bangladesh.osm.pbf CACHE
requires osmium-tool on the path for the first crop.
"""

import json
import subprocess
import sys
from pathlib import Path

import osmium
from coordinates import BOUNDS, EAST, LAT, LON, SOUTH, local

MARGIN = 1500
north, east, south, west = BOUNDS
LAT_MIN, LAT_MAX = LAT - (south + MARGIN) / SOUTH, LAT - (north - MARGIN) / SOUTH
LON_MIN, LON_MAX = LON - (west + MARGIN) / EAST, LON - (east - MARGIN) / EAST

KEYS = (
    "highway",
    "building",
    "railway",
    "aeroway",
    "landuse",
    "natural",
    "water",
    "waterway",
    "leisure",
    "place",
    "public_transport",
    "amenity",
    "tourism",
    "historic",
    "bridge",
    "route",
)
TAGS = {
    *KEYS,
    "name",
    "name:en",
    "ref",
    "colour",
    "tunnel",
    "layer",
    "oneway",
    "junction",
    "lanes",
    "width",
    "height",
    "building:levels",
    "access",
    "motor_vehicle",
    "motorcar",
    "area",
    "service",
    "location",
    "wetland",
    "surface",
    "man_made",
    "subway",
    "train",
    "light_rail",
}
RAIL_ROUTES = ("subway", "light_rail", "monorail", "train", "tram", "ferry")


def inside(location):
    return (
        location.valid()
        and LAT_MIN <= location.lat <= LAT_MAX
        and LON_MIN <= location.lon <= LON_MAX
    )


def kept(tags):
    return {k: v for k, v in tags if k in TAGS}


def ring(nodes):
    return [local(n.lat, n.lon) for n in nodes]


def relations(source, cache):
    routes = {}
    for rel in osmium.FileProcessor(source, osmium.osm.RELATION).with_filter(
        osmium.filter.KeyFilter("route")
    ):
        if rel.tags.get("route") in RAIL_ROUTES:
            routes[rel.id] = [
                dict(rel.tags),
                [
                    m.ref
                    for m in rel.members
                    if m.type == "w" and m.role in ("", "forward", "backward")
                ],
            ]
    (cache / "routes.json").write_text(json.dumps(routes, ensure_ascii=False))
    print("rail and ferry relations", len(routes), flush=True)
    return {w for _, members in routes.values() for w in members}


def features(source, cache, members):
    counts = {"n": 0, "w": 0, "a": 0}
    processor = (
        osmium.FileProcessor(source)
        .with_locations("flex_mem")
        .with_areas()
        .with_filter(osmium.filter.KeyFilter(*KEYS))
    )
    with (cache / "features.jsonl").open("w") as out:

        def emit(row):
            counts[row[0]] += 1
            out.write(json.dumps(row, separators=(",", ":"), ensure_ascii=False))
            out.write("\n")

        for obj in processor:
            if obj.is_node():
                if inside(obj.location):
                    emit(["n", obj.id, kept(obj.tags), local(obj.lat, obj.lon)])
            elif obj.is_way():
                nodes = obj.nodes
                if len(nodes) < 2 or not inside(nodes[0].location):
                    continue
                if not all(n.location.valid() for n in nodes):
                    continue
                tags = obj.tags
                # closed outlines without a linear role are read as areas.
                linear = (
                    "highway" in tags
                    or "railway" in tags
                    or "waterway" in tags
                    or tags.get("aeroway") in ("runway", "taxiway")
                    or obj.id in members
                )
                if linear:
                    emit(["w", obj.id, kept(tags), ring(nodes)])
            elif obj.is_area():
                tags = obj.tags
                if "highway" in tags and tags.get("area") != "yes":
                    continue
                polygons = []
                for outer in obj.outer_rings():
                    if len(outer) < 4 or not all(n.location.valid() for n in outer):
                        continue
                    holes = [
                        ring(inner)
                        for inner in obj.inner_rings(outer)
                        if len(inner) >= 4
                    ]
                    polygons.append([ring(outer), *holes])
                if polygons and inside(next(iter(obj.outer_rings()))[0].location):
                    source_id = obj.orig_id()
                    kind = "w" if obj.from_way() else "r"
                    emit(["a", f"{kind}{source_id}", kept(tags), polygons])
    print("cached", counts, flush=True)


def crop(source, cache):
    # osmium-tool keeps whole ways and the members of crossing multipolygons,
    # so rivers and outlines that leave the box stay closed.
    out = cache / "dhaka.osm.pbf"
    if not out.exists():
        box = f"{LON_MIN:.4f},{LAT_MIN:.4f},{LON_MAX:.4f},{LAT_MAX:.4f}"
        subprocess.run(
            ["osmium", "extract", "-b", box, "-s", "smart", "-o", str(out), source],
            check=True,
        )
    return str(out)


if __name__ == "__main__":
    source, cache = sys.argv[1], Path(sys.argv[2])
    cache.mkdir(parents=True, exist_ok=True)
    source = crop(source, cache)
    members = relations(source, cache)
    features(source, cache, members)
