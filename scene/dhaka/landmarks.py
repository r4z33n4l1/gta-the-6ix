"""Street-level details baked into the district. Blender axes are south, east, up."""

import json
import math
from itertools import pairwise
from pathlib import Path

from shapely import Point, STRtree

try:  # staged beside this file as scene/geography/facades.py
    from geography import facades, streetscape
except ImportError:  # the source tree
    import facades
    import streetscape


# OSM ways drawn by deck/landmarks.js instead: the Parliament (24448328) and
# Bashundhara City (24448713). Dropping them avoids drawing either twice. The
# city build stages the full list beside this file as landmark-plan.json, from
# every model's `osm` ids (scene/editions/stage.mjs).
LANDMARK_WAYS = {24448328, 24448713}
PLAN = Path(__file__).with_name("landmark-plan.json")


def custom_ids(data):
    ids = set(LANDMARK_WAYS)
    if PLAN.exists():
        ids |= set(json.loads(PLAN.read_text())["osm"])
    # the facade kit draws every building in the district itself (build below).
    return ids | facades.claimed(data)


def shop(b, origin, along, out, width, key):
    """A recessed tea shop under a striped awning, with a lit bilingual fascia."""
    half = along * (width / 2)
    face = origin + out * 0.46
    b.wall("entryglass", face - half, face + half, 0.28, 3.04, 4.2)
    for column in [-1, 0, 1]:
        p = face + half * column + out * 0.035
        b.wall("navy", p - along * 0.08, p + along * 0.08, 0.24, 3.05)
    shade = face + out * 1.06
    colours = ["red", "navy", "amber", "hedge"]
    # Above head height, over the pavement. The fabric has a dropped valance.
    n = max(5, int(width / 0.56) | 1)
    for i in range(n):
        start = along * width * (i / n - 0.5)
        end = start + along * (width / n)
        paint = "ivory" if i % 2 else colours[key % 4]
        b.quad(
            paint,
            face + start + b.up * 3.13,
            shade + start + b.up * 2.82,
            shade + end + b.up * 2.82,
            face + end + b.up * 3.13,
        )
        b.wall(paint, shade + start, shade + end, 2.58, 2.82)
    board = face + out * 0.13
    b.wall("shop" + str(key % 8), board - half, board + half, 3.15, 4.28, fit=True)
    b.wall("dark", board - half, board + half, 4.28, 4.39)


def rooftop(b, p, key):
    """Service room and cylindrical water tank with a pair of steel hoops."""
    b.box("stone", p + b.up * 1.12, 3.8, 3.2, 2.28)
    b.box("rim", p + b.up * 2.31, 4.12, 3.5, 0.12)
    top = p + b.up * 2.37
    b.tube("navy" if key % 3 else "dark", top, top + b.up * 1.91, 0.99, 10)
    for h in (0.29, 1.67):
        b.tube("steel", top + b.up * h, top + b.up * (h + 0.055), 1.02, 10)
    b.tube("dark", top + b.up * 1.91, top + b.up * 2.08, 1.02, 10, 0.21)


def build(b, city):
    # Decorate actual frontages along the main roads. A short outward probe
    # rejects courtyard walls and façades facing into an adjoining building.
    kit = facades.plan(city)
    for facade in kit:
        facades.draw(b, facade)
    counts = facades.write(city.ROOT / "deck/facades.json", kit, city.local)
    print("Dhaka facades:", ", ".join(f"{n} {t}" for t, n in counts.items()))
    # villa boundary walls (with collision) and the hero streets' footpath finish.
    print("Dhaka compound walls:", facades.build_walls(b, city, kit))
    print("Dhaka hero footpaths:", facades.streetscape(b, city))
    # medians, railings, junction dressing and street tree rows (before streets()).
    streetscape.build(b, city, kit)
    drawn = facades.claimed(city.data)
    corridors = STRtree([line for _, width, _, line in city.roads if width >= 6.4])
    shops = tanks = 0
    for footprint, height, key in city.buildings:
        if height < 5 or key in drawn or not footprint.intersects(city.area):
            continue
        centre = footprint.representative_point()
        near_start = math.hypot(centre.x, centre.y) < 320
        if not near_start and key % 3 and height < 20:
            continue
        if height >= 10 and (key % 6 == 0 or near_start) and height < 40:
            if centre.distance(footprint.exterior) > 2.7:
                rooftop(b, b.point(centre.coords[0], height), key)
                tanks += 1
        if (not near_start and key % 3) or not corridors.query(
            centre, predicate="dwithin", distance=52
        ).size:
            continue
        ring = footprint.exterior
        for a, c in pairwise(ring.coords):
            length = math.dist(a, c)
            if length < 6.6:
                continue
            origin = (b.point(a) + b.point(c)) * 0.5
            # Orient sign UVs so the artwork reads from the street.
            along = (b.point(c) - b.point(a)).normalized()
            if not ring.is_ccw:
                along = -along
            out = b.radial(math.atan2(along.y, along.x) - math.pi / 2)
            probe = Point((origin + out * 1.8)[:2])
            if not city.clear(probe.coords[0], 0.21):
                continue
            nearest = corridors.geometries[corridors.nearest(probe)]
            if probe.distance(nearest) >= min(21, Point(origin[:2]).distance(nearest) - 0.6):
                continue
            shop(b, origin, along, out, min(length - 0.66, 9.6), key)
            shops += 1
            break
    print(f"Dhaka district: {shops} shopfronts, {tanks} rooftop tanks")
