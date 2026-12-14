"""street dimensions, vegetation and waterfront for independent city builds."""

import json
import random
from collections import Counter
from functools import cache
from pathlib import Path

from shapely import LineString, Point, Polygon, union_all

from .street import parking

try:  # dhaka stages its streetscape beside this file; other cities have none.
    from . import streetscape
except ImportError:
    streetscape = None

__all__ = [
    "coast",
    "facade",
    "ground",
    "labels",
    "parking",
    "trees",
    "water_faces",
    "width",
]


def width(road):
    return road["width"]


# osm building:material for the walls, where the survey records it. corrugated
# tin sheds read as bare metal, without lit windows; brick stays brick.
MATERIALS = {"tin": "steel", "metal": "steel", "brick": "brick"}


@cache
def materials():
    survey = Path(__file__).resolve().parents[1] / "survey.json"
    if not survey.exists():
        return {}
    buildings = json.loads(survey.read_text()).get("buildings", [])
    return {b["id"]: b["material"].lower() for b in buildings if b.get("material")}


def facade(h, key, default):
    if wall := MATERIALS.get(materials().get(key, "")):
        return wall
    if h < 37:
        return "sand" if key % 4 else default
    return default


def coast(data, roadway):
    water = union_all([Polygon(p).buffer(0) for p in data["water"]])
    return water.difference(roadway.buffer(1.6))


def labels(roads):
    lengths = Counter()
    for name, width, _, way in roads:
        if name and width >= 7:
            lengths[name] += way.length * width
    return {name: "nyroad_" + name for name, _ in lengths.most_common(72)}


# share of worldcover tree cells that get a planted tree, where the ground is clear.
COVER_DENSITY = 0.5


def cover_trees(city, plant):
    """plant into the survey's worldcover tree mask (10 m cells), where present:
    the canopy along roads, lake edges and compound gardens."""
    import base64
    import zlib

    cover = city.data.get("treeCover")
    if not cover:
        return
    mask = zlib.decompress(base64.b64decode(cover["mask"]))
    north, west, _, _ = cover["extent"]
    cell, cols = cover["cell"], cover["cols"]
    rng = random.Random(51)
    for i in range(cover["rows"]):
        for j in range(cols):
            if not mask[i * cols + j]:
                continue
            # draw the same three numbers for every tree cell, so the layout is stable.
            keep, du, dv = rng.random(), rng.uniform(-3.5, 3.5), rng.uniform(-3.5, 3.5)
            p = (north + (i + 0.5) * cell + du, west + (j + 0.5) * cell + dv)
            if keep < COVER_DENSITY and city.area.contains(Point(p)):
                plant(p, 5.5)


def trees(city, plant):
    # planned street rows claim their spacing before the canopy fill does.
    if streetscape:
        streetscape.trees(city, plant)
    cover_trees(city, plant)
    rng = random.Random(33)
    for park in city.parts(city.parks):
        x1, y1, x2, y2 = park.bounds
        for _ in range(int(park.area / 145)):
            p = rng.uniform(x1, x2), rng.uniform(y1, y2)
            if park.contains(Point(p)) and not city.paths.dwithin(Point(p), 0.6):
                plant(p, 6.5)
    for _, width, _, line in city.roads:
        if width < 7:
            continue
        for s in range(19, int(line.length) - 10, 33):
            p, _ = city.pose(line, s, rng.choice([-1, 1]) * (width / 2 + 1.7))
            if not city.near_crossing(Point(p), 12):
                plant(p, 6.5)


def ground(b, city):
    ground = city.area.buffer(480)
    b.surface("path", ground.difference(city.lake), -0.055, 3.5)
    b.surface("lake", city.lake, -0.85)
    b.edges("concrete", city.lake, -0.88, 0)
    # parks mapped over open water (gulshan lake park) must not grass or pave over the lake.
    b.surface("grass", city.parks.difference(city.asphalt).difference(city.lake), 0.012, 6)
    city.paths = union_all([LineString(p).buffer(1.15) for p in city.data["paths"]])
    b.surface("path", city.paths.intersection(city.parks).difference(city.lake).simplify(0.14), 0.035, 3)
    plazas = union_all([Polygon(p).buffer(0) for p in city.data["plazas"]])
    b.surface(
        "stone", plazas.intersection(city.area).difference(city.asphalt), 0.16, 3.2
    )


def water_faces(water):
    # the sim consumes simple rings. split at islands and bridges before export.
    from shapely import box, get_parts

    for face in get_parts(water):
        if not isinstance(face, Polygon) or face.is_empty:
            continue
        if not face.interiors:
            yield face
            continue
        x1, y1, x2, y2 = face.bounds
        x = Polygon(face.interiors[0]).representative_point().x
        for half in (box(x1, y1, x, y2), box(x, y1, x2, y2)):
            yield from water_faces(face.intersection(half))
