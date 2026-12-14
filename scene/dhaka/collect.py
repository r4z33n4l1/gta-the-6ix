# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium==4.2.0", "shapely==2.2.0", "text-unidecode==1.3", "numpy>=2,<3"]
# ///
"""build the gulshan and banani driving survey from a local geofabrik pbf.

DHAKA_HEIGHTS=/path/to/heights-2023.npz \
  uv run scene/dhaka/collect.py /path/to/bangladesh.osm.pbf [/path/to/clip.osm.pbf]

DHAKA_HEIGHTS is the grid written by region/heights.py (google open buildings
2.5d temporal). footprints without an osm height or level count take their
measured height from it. DHAKA_FOOTPRINTS is the csv region/footprints.py
writes (google open buildings v3, taken under odbl): polygons that osm has not
mapped are added as buildings with `footprint: "openbuildings"`.
DHAKA_OVERTURE is the csv region/overture.py writes (overture maps buildings,
odbl): its non-osm polygons fill what neither osm nor open buildings covers
(`footprint: "overture"`), and its heights back up the measurement.
DHAKA_WORLDCOVER is the npz region/worldcover.py writes (esa worldcover 2021,
cc by 4.0): its tree class becomes the survey's `treeCover` mask, which sets
the density of trees along roads, lakes and compounds.

the optional second path keeps the clipped extract for quicker reruns. it is
written when missing and reused when present.

coordinates are metres south and east of gulshan 1 circle. the game's z axis
points west, so a runtime point is (x, -y).
"""

import base64
import csv
import json
import zlib
import os
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

import osmium
from shapely import (
    LineString,
    Point,
    Polygon,
    STRtree,
    box,
    get_parts,
    from_wkt,
    make_valid,
    union_all,
)
from shapely.affinity import scale
from shapely.ops import split
from text_unidecode import unidecode

sys.path.insert(0, str(Path(__file__).resolve().parent / "region"))
from heightgrid import ATTRIBUTION as HEIGHTS_ATTRIBUTION  # noqa: E402
from heightgrid import load as load_heights  # noqa: E402

HEIGHTS = None
FOOTPRINTS = None
OVERTURE = None
WORLDCOVER = None
OVERTURE_ID = 9_500_000_000_000
# open buildings v3 ids sit far above osm's, so they never collide with a way.
FOOTPRINT_ID = 9_000_000_000_000
# an open buildings polygon is added only where at most this share of it lies
# on a mapped osm building, and as much on water.
OVERLAP = 0.1
# nor where this share of it lies on a mapped carriageway: a misplaced or misread
# polygon there becomes a blank wall flush on the footpath once the road clips it
# (as on banani road 11).
ON_ROAD = 0.4
FOOTPRINTS_ATTRIBUTION = (
    "Additional footprints: Google Open Buildings v3, "
    "Open Database License 1.0, https://sites.research.google/gr/open-buildings/"
)
# osm appearance tags kept on each building, under short keys.
LOOKS = {
    "roof:shape": "roof",
    "roof:colour": "roofColour",
    "building:colour": "colour",
    "building:material": "material",
    "roof:material": "roofMaterial",
}

ORIGIN = (23.7806, 90.4168)
SOUTH, EAST = 111100, 101900
# the game's rectangle is [-2900, -1950, 1550, 1750] south and west.
BOUNDS = (-2900, -1750, 1550, 1950)
AREA = box(*BOUNDS)
SCENERY = AREA.buffer(95, join_style="mitre")
EXTENT = AREA.buffer(400, join_style="mitre")
NORTH, WEST, FAR_SOUTH, FAR_EAST = EXTENT.bounds
LAT_MIN, LAT_MAX = ORIGIN[0] - FAR_SOUTH / SOUTH, ORIGIN[0] - NORTH / SOUTH
LON_MIN, LON_MAX = ORIGIN[1] + WEST / EAST, ORIGIN[1] + FAR_EAST / EAST
ATTRIBUTION = (
    "© OpenStreetMap contributors, https://www.openstreetmap.org/copyright. "
    "Open Database License 1.0, https://opendatacommons.org/licenses/odbl/1-0/. "
    + HEIGHTS_ATTRIBUTION
    + ". "
    + FOOTPRINTS_ATTRIBUTION
    + ". Footprints and heights also from Overture Maps Foundation buildings, ODbL 1.0, "
    "https://overturemaps.org. Tree cover: ESA WorldCover 10 m 2021 v200, CC BY 4.0, "
    "https://esa-worldcover.org"
)
MAJOR = {"motorway", "trunk", "primary", "secondary", "tertiary"}
MINOR = {"residential", "living_street", "unclassified", "service"}
OPEN = ("yes", "designated", "permissive", "destination", "public")
BENGALI = re.compile("[ঀ-৿]")
LATIN = re.compile("^[\\x00-\\u024f\\u2018-\\u201d\\u2013\\u2014]+$")
WATER = {"lake", "pond", "reservoir", "river", "canal", "lagoon", "oxbow", None}
PARKS = {"park", "garden", "playground", "recreation_ground", "golf_course"}
GREEN = {"grass", "village_green", "forest", "recreation_ground", "meadow"}


def point(lon, lat):
    return (round((ORIGIN[0] - lat) * SOUTH, 2), round((lon - ORIGIN[1]) * EAST, 2))


def position(node):
    return point(node.location.lon, node.location.lat)


def near(location):
    return (
        location.valid()
        and LAT_MIN <= location.lat <= LAT_MAX
        and LON_MIN <= location.lon <= LON_MAX
    )


def coords(ring, digits=2):
    return [(round(x, digits), round(y, digits)) for x, y in ring.coords][:-1]


def number(value):
    match = re.match(r"\s*([0-9]+(?:\.[0-9]+)?)\s*(m|ft|')?\s*$", value or "")
    if not match:
        return 0
    amount = float(match.group(1))
    return amount * 0.3048 if match.group(2) in ("ft", "'") else amount


# common words in bengali-only street names, before a plain transliteration.
WORDS = {
    "সড়ক": "Road",
    "রোড": "Road",
    "লিংক": "Link",
    "গলি": "Lane",
    "লেন": "Lane",
    "এভিনিউ": "Avenue",
    "সরণি": "Sarani",
    "মার্কেট": "Market",
    "সুপার": "Super",
    "বনানী": "Banani",
    "গুলশান": "Gulshan",
    "বাড্ডা": "Badda",
    "হাতিরঝিল": "Hatirjheel",
    "ডিআইটি": "DIT",
    "কবরস্থান": "Graveyard",
    "মসজিদ": "Mosque",
    "বাজার": "Bazar",
}
SHORT = ((re.compile(r"\bAve\b\.?"), "Avenue"), (re.compile(r"\bRd\b\.?"), "Road"))


def roman(word):
    if word in WORDS:
        return WORDS[word]
    text = unidecode(word).replace("'", "").replace("N", "")
    text = re.sub(r"([a-z])\1", r"\1", text)
    return text[:1].upper() + text[1:]


def label(tags):
    # english first, then a latin local name or ref, then a transliteration.
    for key in ("name:en", "name", "official_name:en", "alt_name:en", "ref"):
        text = tags.get(key, "").strip()
        if text and LATIN.match(text):
            for pattern, word in SHORT:
                text = pattern.sub(word, text)
            return text
    return " ".join(roman(w) for w in tags.get("name", "").split()).strip()


def bengali(tags):
    for key in ("name:bn", "name"):
        text = tags.get(key, "").strip()
        if BENGALI.search(text):
            return text
    return ""


def named(item, tags):
    if text := bengali(tags):
        item["bn"] = text
    return item


def road(way, points):
    tags = way.tags
    kind = tags["highway"]
    base = kind.removesuffix("_link")
    if base not in MAJOR and kind not in MINOR or tags.get("area") == "yes":
        return
    if kind == "service" and tags.get("service") not in (None, "alley"):
        return
    access = next(
        (
            tags[k]
            for k in ("motorcar", "motor_vehicle", "vehicle", "access")
            if k in tags
        ),
        "yes",
    )
    if access not in OPEN:
        return
    layer = int(tags["layer"]) if re.fullmatch(r"-?\d", tags.get("layer", "")) else 0
    # the district is one deck. keep lake bridges, drop tunnels and the elevated
    # expressway that runs above the avenue it shadows.
    if tags.get("tunnel", "no") != "no" or layer < 0:
        return
    if layer >= 2 or base == "motorway" and tags.get("bridge", "no") != "no":
        return
    if not AREA.intersects(LineString(points)):
        return
    if tags.get("oneway") == "-1":
        points.reverse()
    one = tags.get(
        "oneway",
        "yes" if kind == "motorway" or tags.get("junction") == "roundabout" else "no",
    ) in ("yes", "1", "true", "-1")
    default = 1 if one or kind == "service" else 2
    lanes = max(
        1, min(6, int(tags["lanes"]) if tags.get("lanes", "").isdigit() else default)
    )
    wide = base in MAJOR
    width = max(4.3 if wide else 3.9, lanes * (3.35 if wide else 2.9))
    mapped = number(tags.get("width"))
    if 3.5 <= mapped <= 30:
        width = mapped
    name = label(tags) or ("Ramp" if kind.endswith("_link") else "Local street")
    item = {
        "id": way.id,
        "name": name,
        "lanes": lanes,
        "one": one,
        "width": round(width, 2),
        "points": points,
    }
    named(item, tags)
    if tags.get("junction") == "roundabout":
        item["roundabout"] = True
    if tags.get("bridge", "no") != "no":
        item["bridge"] = True
    if layer:
        item["layer"] = layer
    return item


def connected(roads):
    # crossing lines only connect at shared osm vertices, from gulshan 1 circle.
    at = defaultdict(list)
    for i, item in enumerate(roads):
        for x, y in item["points"]:
            if BOUNDS[0] <= x <= BOUNDS[2] and BOUNDS[1] <= y <= BOUNDS[3]:
                at[x, y].append(i)
    queue = list(at[min(at, key=lambda p: p[0] ** 2 + p[1] ** 2)])
    seen = set()
    while queue:
        i = queue.pop()
        if i not in seen:
            seen.add(i)
            for p in roads[i]["points"]:
                queue.extend(at.pop(p, ()))
    return [roads[i] for i in sorted(seen)]


def simple(shape):
    # split through islands so a simple-ring consumer keeps them dry.
    pieces = [shape]
    while any(p.interiors for p in pieces):
        out = []
        for piece in pieces:
            if not piece.interiors:
                out.append(piece)
                continue
            x = Polygon(piece.interiors[0]).representative_point().x
            _, y1, _, y2 = piece.bounds
            cut = LineString([(x, y1 - 1), (x, y2 + 1)])
            out.extend(p for p in get_parts(split(piece, cut)) if p.area > 1)
        pieces = out
    return pieces


def polygons(rings):
    shape = make_valid(Polygon(rings[0], rings[1:]))
    return [p for p in get_parts(shape) if isinstance(p, Polygon) and p.area > 1]


def area_rings(obj):
    for outer in obj.outer_rings():
        rings = [[position(n) for n in outer]]
        rings += [[position(n) for n in inner] for inner in obj.inner_rings(outer)]
        if len(rings[0]) >= 4:
            yield rings


def building(obj, tags, shape, levels_height):
    height = number(tags.get("height"))
    levels = number(tags.get("building:levels"))
    item = {"id": obj.orig_id() if obj.from_way() else -obj.orig_id()}
    if text := label(tags) if tags.get("name") else "":
        item["name"] = text
    named(item, tags)
    measured = None
    # open-air amphitheatres are mapped as buildings; their tiers stay low.
    amphi = tags.get("amenity") == "theatre" and (
        "amphi" in tags.get("name", "").lower() or tags.get("theatre:type") == "amphi"
    )
    if amphi and not height:
        height = 2.5
    if not height and not levels and HEIGHTS:
        # survey points are (south, east); the grid is (south, west).
        measured = HEIGHTS.measure(scale(shape, 1, -1, origin=(0, 0)))
    if height:
        item["height"] = round(height, 1)
    elif levels:
        item.update(height=round(levels * levels_height, 1), source="levels")
    elif measured:
        item.update(height=measured, source="measured")
    else:
        item.update(
            height=6 if shape.area < 90 else 12 if shape.area < 400 else 20,
            source="estimate",
        )
    for key, short in LOOKS.items():
        if value := tags.get(key, "").strip():
            item[short] = value
    item["points"] = coords(shape.exterior, 1)
    return item


def clip(source, target):
    # copy the extent and every way or relation touching it out of the country file.
    tracker = osmium.IdTracker()
    for node in osmium.FileProcessor(str(source), osmium.osm.NODE):
        if near(node.location):
            tracker.add_node(node.id)
    for way in osmium.FileProcessor(str(source), osmium.osm.WAY):
        if tracker.contains_any_references(way):
            tracker.add_way(way.id)
    for relation in osmium.FileProcessor(str(source), osmium.osm.RELATION):
        if tracker.contains_any_references(relation):
            tracker.add_relation(relation.id)
    tracker.complete_backward_references(str(source), relation_depth=2)
    with osmium.SimpleWriter(str(target)) as writer:
        for obj in osmium.FileProcessor(str(source)).with_filter(tracker.id_filter()):
            writer.add(obj)


def collect(path):
    roads, buildings, parks, trees, plazas = [], [], [], [], []
    pedestrian, pois, paths, water = [], [], [], []
    source = osmium.FileProcessor(str(path)).with_locations("flex_mem").with_areas()
    for obj in source.with_filter(
        osmium.filter.KeyFilter(
            "natural",
            "highway",
            "leisure",
            "landuse",
            "place",
            "tourism",
            "water",
            "waterway",
            "building",
            "amenity",
        )
    ):
        tags = obj.tags
        if obj.is_node():
            if not near(obj.location):
                continue
            p = position(obj)
            if not AREA.contains(Point(p)):
                continue
            if tags.get("natural") == "tree":
                trees.append(p)
            elif (
                tags.get("place") in ("suburb", "neighbourhood", "quarter")
                or tags.get("tourism") in ("attraction", "museum", "viewpoint")
            ) and (text := label(tags)):
                pois.append(named({"name": text, "point": p}, tags))
        elif obj.is_way():
            if "highway" not in tags or not obj.nodes:
                continue
            if not near(obj.nodes[0].location) and not near(obj.nodes[-1].location):
                continue
            points = [position(n) for n in obj.nodes if n.location.valid()]
            if len(points) < 2 or tags.get("area") == "yes":
                continue
            kind = tags["highway"]
            if kind in ("pedestrian", "footway", "path", "cycleway", "steps"):
                if tags.get("footway") in ("crossing", "sidewalk"):
                    continue
                line = LineString(points)
                if AREA.intersects(line):
                    paths.append(points)
                    if kind == "pedestrian" and label(tags):
                        pedestrian.append(
                            named(
                                {"id": obj.id, "name": label(tags), "points": points},
                                tags,
                            )
                        )
            elif item := road(obj, points):
                roads.append(item)
        elif obj.is_area():
            if not any(near(n.location) for r in obj.outer_rings() for n in r):
                continue
            lake = (
                tags.get("natural") == "water"
                and tags.get("water") in WATER
                or tags.get("landuse") in ("reservoir", "basin")
                or tags.get("waterway") == "riverbank"
            ) and tags.get("leisure") != "swimming_pool"
            park = (
                tags.get("leisure") in PARKS
                or tags.get("landuse") in GREEN
                or tags.get("natural") in ("wood", "scrub", "grassland")
            )
            plaza = (
                tags.get("place") == "square"
                or tags.get("highway") == "pedestrian"
                or tags.get("amenity") == "marketplace"
            )
            tall = "building" in tags and tags["building"] not in ("no", "roof")
            if not (lake or park or plaza or tall):
                continue
            for rings in area_rings(obj):
                for shape in polygons(rings):
                    if lake:
                        clip = shape.intersection(EXTENT)
                        water.extend(
                            p
                            for p in get_parts(clip)
                            if isinstance(p, Polygon) and p.area > 40
                        )
                    elif not AREA.intersects(shape):
                        continue
                    elif tall:
                        if (
                            SCENERY.intersects(shape)
                            and shape.area >= 20
                            and tags.get("location") != "underground"
                        ):
                            buildings.append(
                                (
                                    shape.simplify(0.3),
                                    building(obj, tags, shape.simplify(0.3), 3.2),
                                )
                            )
                    else:
                        (parks if park else plazas).append(coords(shape.exterior, 1))
                        if park and tags.get("name") and label(tags):
                            pois.append(
                                named(
                                    {
                                        "name": label(tags),
                                        "point": [
                                            round(c, 1)
                                            for c in shape.representative_point().coords[
                                                0
                                            ]
                                        ],
                                    },
                                    tags,
                                )
                            )
    roads = connected(roads)
    roadway = union_all([LineString(r["points"]).buffer(r["width"] / 2) for r in roads])
    lakes = union_all(water)
    if FOOTPRINTS:
        buildings += unmapped(FOOTPRINTS, buildings, lakes, roadway)
    if OVERTURE:
        buildings += overture(OVERTURE, buildings, lakes, roadway)
    park_index = STRtree([Polygon(p) for p in parks])
    return {
        "attribution": ATTRIBUTION,
        "origin": ORIGIN,
        "bounds": BOUNDS,
        "roads": roads,
        "water": [coords(p.exterior) for w in get_parts(lakes) for p in simple(w)],
        "buildings": street_buildings(buildings, roadway),
        "parks": parks,
        "trees": trees,
        "plazas": plazas,
        "pedestrian": pedestrian,
        "pois": pois,
        "parts": [],
        **({"treeCover": tree_cover(WORLDCOVER)} if WORLDCOVER else {}),
        "paths": [
            p
            for p in paths
            if len(park_index.query(LineString(p), predicate="intersects"))
        ],
    }


def landmark_footprints():
    # the landmark models own their ground (region/sites.mjs prints them).
    script = Path(__file__).with_name("region") / "sites.mjs"
    out = subprocess.run(["bun", str(script)], capture_output=True, text=True, check=True)
    return [Polygon([(x, -z) for x, z in s["footprint"]]).buffer(0) for s in json.loads(out.stdout)]


def unmapped(path, found, lakes, roadway):
    """open buildings v3 polygons that osm has not mapped, as survey buildings."""
    mapped = STRtree([shape for shape, _ in found])
    sites = landmark_footprints()
    rows = sorted(csv.DictReader(path.open()), key=lambda r: (r["latitude"], r["longitude"]))
    added = []
    for n, row in enumerate(rows):
        outline = from_wkt(row["wkt"])
        if not isinstance(outline, Polygon):
            continue
        shape = make_valid(
            Polygon([point(lon, lat) for lon, lat in outline.exterior.coords])
        ).buffer(0)
        if not isinstance(shape, Polygon) or shape.area < 40:
            continue
        if not SCENERY.intersects(shape):
            continue
        shape = shape.simplify(0.3)
        overlap = sum(
            mapped.geometries[i].intersection(shape).area
            for i in mapped.query(shape, predicate="intersects")
        )
        if overlap > OVERLAP * shape.area or lakes.intersection(shape).area > OVERLAP * shape.area:
            continue
        if roadway.intersection(shape).area > ON_ROAD * shape.area:
            continue
        if any(site.intersects(shape) for site in sites):
            continue
        measured = HEIGHTS.measure(scale(shape, 1, -1, origin=(0, 0))) if HEIGHTS else None
        item = {"id": FOOTPRINT_ID + n, "footprint": "openbuildings"}
        if measured:
            item.update(height=measured, source="measured")
        else:
            item.update(
                height=6 if shape.area < 90 else 12 if shape.area < 400 else 20,
                source="estimate",
            )
        item["points"] = coords(shape.exterior, 1)
        added.append((shape, item))
    print(f"open buildings v3: {len(added)} of {len(rows)} polygons added", flush=True)
    return added


def overture(path, found, lakes, roadway):
    """overture's ml footprints where neither osm nor open buildings has one, and
    overture heights for buildings that are still guessed."""
    rows = list(csv.DictReader(path.open()))
    known = STRtree([shape for shape, _ in found])
    sites = landmark_footprints()
    added, lifted = [], 0
    for n, row in enumerate(rows):
        outline = from_wkt(row["wkt"])
        if not isinstance(outline, Polygon):
            continue
        shape = make_valid(Polygon([point(lon, lat) for lon, lat in outline.exterior.coords])).buffer(0)
        if not isinstance(shape, Polygon) or shape.area < 40 or not SCENERY.intersects(shape):
            continue
        floors = float(row["num_floors"] or 0)
        height = float(row["height"] or 0) or floors * 3.2
        hits = [i for i in known.query(shape, predicate="intersects")]
        if height:
            # back up a guessed height with overture's where the outlines agree.
            for i in hits:
                other, item = found[i]
                inter = other.intersection(shape).area
                if item.get("source") == "estimate" and inter > 0.6 * other.union(shape).area:
                    item.update(height=round(height, 1), source="overture")
                    lifted += 1
        if row["dataset"] == "OpenStreetMap":
            continue
        overlap = sum(found[i][0].intersection(shape).area for i in hits)
        if overlap > OVERLAP * shape.area or lakes.intersection(shape).area > OVERLAP * shape.area:
            continue
        if roadway.intersection(shape).area > ON_ROAD * shape.area:
            continue
        if any(site.intersects(shape) for site in sites):
            continue
        shape = shape.simplify(0.3)
        measured = HEIGHTS.measure(scale(shape, 1, -1, origin=(0, 0))) if HEIGHTS else None
        item = {"id": OVERTURE_ID + n, "footprint": "overture"}
        if measured:
            item.update(height=measured, source="measured")
        elif height:
            item.update(height=round(height, 1), source="overture")
        else:
            item.update(height=6 if shape.area < 90 else 12 if shape.area < 400 else 20, source="estimate")
        item["points"] = coords(shape.exterior, 1)
        added.append((shape, item))
    print(f"overture: {len(added)} footprints added, {lifted} guessed heights replaced", flush=True)
    return added


def tree_cover(path):
    """worldcover's tree class (10) as a zlib-packed 10 m mask in survey metres."""
    import numpy as np

    data = np.load(path)
    mask = (data["classes"] == 10).astype(np.uint8)
    north, west, south, east = (int(v) for v in data["extent"])
    return {
        "extent": [north, west, south, east],
        "cell": int(data["cell"]),
        "rows": int(mask.shape[0]),
        "cols": int(mask.shape[1]),
        "mask": base64.b64encode(zlib.compress(mask.tobytes(), 9)).decode(),
    }


def street_buildings(found, roadway):
    # duplicate rings (a way and a multipolygon) keep the lowest id. footprints
    # that mostly sit on a carriageway are mapping errors or market sheds.
    seen, result = {}, []
    for shape, item in sorted(found, key=lambda b: abs(b[1]["id"])):
        key = tuple(sorted(item["points"]))
        if key in seen:
            continue
        seen[key] = True
        if shape.intersection(roadway).area > 0.5 * shape.area:
            continue
        result.append(item)
    return result


if __name__ == "__main__":
    HEIGHTS = load_heights()
    if HEIGHTS is None:
        sys.exit("set DHAKA_HEIGHTS to the grid from region/heights.py")
    if not os.environ.get("DHAKA_FOOTPRINTS"):
        sys.exit("set DHAKA_FOOTPRINTS to the csv from region/footprints.py")
    FOOTPRINTS = Path(os.environ["DHAKA_FOOTPRINTS"])
    for name in ("DHAKA_OVERTURE", "DHAKA_WORLDCOVER"):
        if not os.environ.get(name):
            sys.exit(f"set {name}; see the docstring")
    OVERTURE = Path(os.environ["DHAKA_OVERTURE"])
    WORLDCOVER = Path(os.environ["DHAKA_WORLDCOVER"])
    with TemporaryDirectory() as work:
        local = Path(sys.argv[2] if len(sys.argv) > 2 else work + "/dhaka.osm.pbf")
        if not local.exists():
            clip(Path(sys.argv[1]), local)
        result = collect(local)
    print({k: len(v) for k, v in result.items() if isinstance(v, list)})
    Path(__file__).with_name("dhaka.json").write_text(
        json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n"
    )
