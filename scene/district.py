"""shared road, collision and mesh geometry in metres south and east."""

import json
import math
import os
from collections import defaultdict
from pathlib import Path

from area import BOUNDS
from shapely import (
    LineString,
    MultiLineString,
    Point,
    Polygon,
    STRtree,
    box,
    line_merge,
    prepare,
    union_all,
)
from shapely.affinity import scale
from shapely.ops import substring

SOURCE = Path(__file__).resolve().parent
# raised road decks that a city's landmarks draw in place of the street: dicts
# with a world (south, west) "line" and a "width". dhaka stages its own.
DECKS = []
midtown = os.environ.get("MIDTOWN_OUTPUT")
if midtown:
    from nyc import layout

    ROOT = Path(midtown).resolve()
    if ROOT == SOURCE.parent or ROOT.name != "midtown-drive":
        raise RuntimeError("use a separate output folder for midtown")
    data = json.loads((SOURCE / "nyc/midtown.json").read_text())
    features = {}
    area = box(*data["bounds"])
    core = box(-720, -440, 1020, 965)
    extent = area.buffer(95, join_style="mitre")
    landmarks = set()
else:
    ROOT = Path(__file__).resolve().parent.parent
    data = json.loads((ROOT / "scene/toronto.json").read_text())
    features = json.loads((ROOT / "scene/neighbourhood.json").read_text())["features"]
    area = box(*BOUNDS)
    core = box(-1950, -275, 380, 1670)
    extent = area.buffer(75, join_style="mitre")
    from distillery import OVERHEAD

    landmarks = {
        7969701,
        24008403,
        33296458,
        32742038,
        34320520,
        197447638,
        1086987729,
        *OVERHEAD,
    }
    parking = (177, 230, 239, 293, 300, 307, 395, 405, 490, 499, 545, 552)
    bays = ((166, 191), (223, 247), (286, 314), (387, 413), (482, 506), (536, 559))
    roads_by_id = {r["id"]: r for r in data["roads"]}
    bremner = LineString(
        [
            p
            for i in (203963763, 542415688, 371542513, 23630613, 365986906)
            for p in roads_by_id[i]["points"]
        ]
    )


def parts(shape, kind=Polygon):
    if shape.is_empty:
        return
    if isinstance(shape, kind):
        yield shape
    elif hasattr(shape, "geoms"):
        for item in shape.geoms:
            yield from parts(item, kind)


def road_width(r):
    # widths in metres, including clearance to each curb where no survey width exists
    if midtown:
        return layout.width(r)
    if r["id"] in (203963763, 542415688, 371542513, 23630613):
        return 10
    if r["id"] in (
        5103830,
        219144641,
        219144643,
        219144649,
        435303921,
        176090835,
        176090836,
    ):
        return 8.2
    if r["name"] == "Queens Quay West":
        return 4.2 if r["one"] else 9.5
    return {1: 5.2, 2: 8.2, 3: 10.8, 4: 14.4, 5: 17.3}.get(r["lanes"], 8.2)


def get_roads():
    groups = defaultdict(list)
    for row in data["roads"]:
        if row["name"] in ("Yo-Yo Ma Lane",):
            continue
        line = LineString(row["points"])
        if not area.intersects(line):
            continue
        key = (row["name"], road_width(row), row["one"])
        groups[key].extend(parts(line.intersection(area), LineString))
    for (name, width, one), group in groups.items():
        for line in parts(
            line_merge(MultiLineString(group), directed=True), LineString
        ):
            if line.length > 1:
                yield name, width, one, line


def connected(collection):
    # ignore isolated construction fragments and turn pockets clipped by the map edge
    links = defaultdict(set)
    for idx, (_, _, _, line) in enumerate(collection):
        for xy in line.coords:
            links[xy].add(idx)
    seen = set()
    seed = min(links, key=lambda xy: math.hypot(*xy)) if midtown else (0, 0)
    queue = list(links[seed])
    while queue:
        idx = queue.pop()
        if idx in seen:
            continue
        seen.add(idx)
        for xy in collection[idx][3].coords:
            queue.extend(links[xy] - seen)
    return [r for i, r in enumerate(collection) if i in seen]


roads = connected(list(get_roads()))
roadway = union_all(
    [line.buffer(width / 2, quad_segs=4) for _, width, _, line in roads]
)


def deck_cover(inset, margin):
    """the ground under the raised decks: each mapped line less inset metres
    at either end (where the deck is still near grade), grown by margin
    beyond the deck's half width, with square ends."""
    shapes = []
    for deck in DECKS:
        line = LineString([(x, -z) for x, z in deck["line"]])
        if line.length > 2 * inset + 1:
            middle = substring(line, inset, line.length - inset)
            shapes.append(middle.buffer(deck["width"] / 2 + margin, cap_style="flat"))
    return union_all(shapes) if shapes else Polygon()


# the deck is the only road over the water: no street surface, kerb or
# pavement under it, and the lake stays open beneath. the road graph keeps the
# bridge ways, so traffic still crosses (on the deck, see deck/traffic.js).
# six metres in from each end the deck is already above the kerb.
decks = deck_cover(6, 1.5)
roadway = roadway.difference(decks)
# where street furniture and paint stay off: the whole mapped deck.
deck_zone = deck_cover(0, 3)
if midtown:
    lake = reserved = Polygon()
    special = []
else:
    import cn_tower

    shore = data["shore"]
    lake = (
        Polygon([*shore, (2200, shore[-1][1]), (2200, shore[0][1])])
        .buffer(0)
        .difference(roadway.buffer(4))
    )
    stadium = scale(Point(-92, 192).buffer(1, quad_segs=16), 104.5, 117.5)
    tower = cn_tower.footprint()
    special = [stadium, tower] + [
        Polygon(features[str(key)])
        for key in (
            24008403,
            33296458,
            197447638,
            34320520,
            1104121988,
            1104121989,
            1104121990,
            1086987729,
        )
    ]
    reserved = union_all(special).buffer(0)


clearance = roadway.buffer(1.2)


for shape in (extent, reserved, clearance, roadway, lake, core):
    prepare(shape)


def get_buildings():
    for b in data["buildings"]:
        if b["id"] in landmarks or len(b["points"]) < 3:
            continue
        shape = Polygon(b["points"]).buffer(0)
        if shape.area < 15 or not extent.intersects(shape) and b["height"] < 35:
            continue
        if reserved.intersects(shape):
            shape = shape.difference(reserved.buffer(0.15))
        if clearance.intersects(shape):
            shape = shape.difference(clearance)
        for piece in parts(shape.simplify(0.28 if core.intersects(shape) else 0.65)):
            if piece.area > 14 and piece.area / piece.length > 0.35:
                h = b["height"] or (
                    5 if piece.area < 95 else 12 if piece.area < 450 else 20
                )
                yield piece, h, b["id"]


buildings = list(get_buildings())
footprints = special + [s for s, _, _ in buildings if s.intersects(area)]
structures = union_all(footprints)
obstacles = []
props = []
parks = (
    union_all([Polygon(p).buffer(0) for p in data["parks"]])
    .intersection(extent)
    .difference(roadway)
)
junctions = defaultdict(dict)
for name, width, _, line in roads:
    for xy in line.coords:
        junctions[xy][name] = max(width, junctions[xy].get(name, 0))
junctions = {xy: widths for xy, widths in junctions.items() if len(widths) >= 2}


crossings = STRtree([Point(xy) for xy in junctions])


def near_crossing(geometry, margin):
    return crossings.query(geometry, predicate="dwithin", distance=margin).size > 0


def pose(line, s, offset=0, span=2):
    # the same tangent is used for a bay, its model transform, and collision capsules
    s = min(max(s, 0), line.length)
    a, b = line.interpolate(max(0, s - span)), line.interpolate(s + span)
    centre = line.interpolate(s)
    angle = math.atan2(a.x - b.x, b.y - a.y)
    return (
        centre.x + offset * math.cos(angle),
        centre.y + offset * math.sin(angle),
    ), angle


def bay(line, start, end, offset):
    return Polygon(
        [
            pose(line, s, offset + add)[0]
            for s, add in (
                (start, -1),
                (start + 3.5, 2.55),
                (end - 3.5, 2.55),
                (end, -1),
            )
        ]
    )


def parking_lanes():
    if midtown:
        return layout.parking(
            roads, structures, roadway, area, pose, bay, near_crossing
        )
    # the original bremner bays share the same offsets as the close-up street props
    pockets = [bay(bremner, a, b, 5) for a, b in bays]
    cars = [pose(bremner, s, 6.23, 9) for s in parking]
    side_streets = {
        "Blue Jays Way",
        "Robertson Crescent",
        "Station Street",
        "John Street",
        "Grand Trunk Crescent",
        "Windsor Street",
        "Navy Wharf Court",
    }
    for name, width, one, line in roads:
        if (
            name not in side_streets
            or one
            or line.length < 100
            or not core.intersects(line)
        ):
            continue
        for s in range(38, int(line.length) - 18, 29):
            pocket = bay(line, s - 10, s + 10, width / 2)
            if (
                not core.contains(pocket)
                or structures.dwithin(pocket, 3)
                or lake.dwithin(pocket, 4)
            ):
                continue
            if near_crossing(pocket, 13):
                continue
            seats = [pose(line, s + d, width / 2 + 1.23) for d in (-3.25, 3.25)]
            if min(roadway.distance(Point(p)) for p, _ in seats) < 1.1:
                continue
            pockets.append(pocket)
            cars.extend(seats)
            break
        if len(cars) >= 24:
            break
    return pockets, cars


pockets, cars = parking_lanes()
pockets = [p for p in pockets if not deck_zone.intersects(p)]
cars = [(p, angle) for p, angle in cars if not deck_zone.dwithin(Point(p), 3)]
# closing the sharp corners gives the pavement a continuous turning radius
asphalt = (
    union_all([roadway, *pockets])
    .buffer(2.3, quad_segs=3)
    .buffer(-2.3, quad_segs=3)
    .simplify(0.06)
)
walk = (
    asphalt.buffer(4.85, quad_segs=3)
    .simplify(0.08)
    .difference(asphalt)
    .difference(deck_cover(6, 6.5))
)
for geom in [asphalt, walk, roadway, lake, structures, parks]:
    prepare(geom)


def clear(p, radius):
    probe = Point(p[0], p[1])
    return area.contains(probe) and not any(
        shape.dwithin(probe, radius) for shape in (asphalt, structures, lake)
    )


def local(p):
    return [round(p[0], 2), round(-p[1], 2)]


def outline(shape):
    return [local(p) for p in shape.exterior.coords[:-1]]


def add_obstacle(p, radius):
    if area.contains(Point(p[0], p[1])):
        obstacles.append([*local(p), radius])


def prop(kind, p, angle, side=1, detailed=False):
    x, z = local(p)
    props.append(
        {
            "kind": kind,
            "x": x,
            "z": z,
            "angle": round(angle, 6),
            "side": side,
            "detailed": detailed,
        }
    )


def write_map():
    output = {
        "bounds": [area.bounds[0], -area.bounds[3], area.bounds[2], -area.bounds[1]],
        "roads": [
            {
                "name": name,
                "one": one,
                "width": width,
                "points": [local(p) for p in line.coords],
            }
            for name, width, one, line in roads
        ],
        "buildings": [outline(shape.simplify(0.25)) for shape in footprints],
        "water": [
            outline(shape.simplify(0.4)) for shape in parts(area.intersection(lake))
        ],
        "parks": [
            outline(shape.simplify(0.5))
            for shape in parts(area.intersection(parks))
            if shape.area > 30
        ],
        "props": props,
        "obstacles": obstacles,
    }
    path = ROOT / "deck/district.json"
    path.write_text(json.dumps(output, separators=(",", ":")))


def report():
    print(
        f"area {area.area:,} m², {len(roads)} road lines, {sum(r[3].length for r in roads):,.0f} m, "
        f"{len(footprints)} buildings, {len(obstacles)} obstacles"
    )
    for s in parts(roadway):
        print("road surface", round(s.area), tuple(round(i) for i in s.bounds))
    for s in special:
        if roadway.intersects(s):
            print("road overlaps landmark", s.bounds, roadway.intersection(s).area)


if __name__ == "__main__":
    report()
