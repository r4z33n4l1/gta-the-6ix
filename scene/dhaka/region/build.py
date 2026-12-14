# /// script
# requires-python = ">=3.12"
# dependencies = ["shapely==2.2.0", "numpy>=2,<3"]
# ///
"""assemble the dhaka road graph, buildings, airport and metro from the cache.

usage: DHAKA_HEIGHTS=CACHE/heights-2023.npz uv run scene/dhaka/region/build.py CACHE

footprints without an osm height or level count take a measured height from
the google open buildings grid that heights.py writes.
"""

import gzip
import json
import math
import re
import subprocess
import sys
from collections import Counter
from itertools import pairwise
from pathlib import Path

import numpy as np
import shapely as geo
from coordinates import BOUNDS, CORE, local
from heightgrid import load as load_heights

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from editions.network import connected, flat, number, road_segments

ROOT = Path(__file__).resolve().parent
DRIVABLE = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
    "living_street",
    "service",
}
# hand-placed destinations, in degrees. each snaps to the nearest road node that
# can be reached from gulshan 1 and driven back from, then is checked for drift.
SITES = {
    "Gulshan 1 Circle": (23.78065, 90.41660),
    "Banani Road 11": (23.79380, 90.40330),
    "Gulshan 2 Circle": (23.79445, 90.41430),
    "Hatirjheel": (23.76340, 90.40880),
    "Police Plaza Concord": (23.772958, 90.415691),
    "Tejgaon": (23.76560, 90.39540),
    "Bashundhara City": (23.75105, 90.39040),
    "Jatiya Sangsad Bhaban": (23.76240, 90.37830),
    "Farmgate": (23.75760, 90.38950),
    "Dhanmondi": (23.74620, 90.37440),
    "Dhanmondi Lake": (23.74880, 90.37960),
    "Shahbag": (23.73830, 90.39570),
    "Shaheed Minar": (23.72710, 90.39670),
    "Curzon Hall": (23.72580, 90.40140),
    "Motijheel": (23.73290, 90.41780),
    "Kamalapur Station": (23.73180, 90.42590),
    "Old Dhaka": (23.71490, 90.40720),
    "Lalbagh Fort": (23.71900, 90.38820),
    "Ahsan Manzil": (23.70870, 90.40590),
    "Sadarghat": (23.70560, 90.41020),
    "Jatrabari": (23.71030, 90.43400),
    "Rampura": (23.76080, 90.42110),
    "Badda": (23.78080, 90.42620),
    "Mohakhali": (23.77810, 90.40500),
    "Bashundhara Residential Area": (23.81710, 90.43000),
    "Kuril Flyover": (23.82020, 90.42080),
    "Mirpur 10": (23.80700, 90.36860),
    "Mirpur Stadium": (23.80690, 90.36320),
    "Gabtoli": (23.78300, 90.34440),
    "Uttara": (23.87170, 90.39920),
    "Abdullahpur": (23.87950, 90.40330),
    "Shahjalal International Airport": (23.84410, 90.40550),
    "Purbachal Expressway": (23.82500, 90.47400),
    "Postogola Bridge": (23.69020, 90.43120),
    "Keraniganj": (23.69900, 90.39300),
}
LANDMARKS = {name: local(*site) for name, site in SITES.items()}
ORIGIN = LANDMARKS["Gulshan 1 Circle"]
# the dac terminal and runway sit inside the shahjalal aerodrome outline.
AIRPORT = ("DAC", "Hazrat Shahjalal International Airport")
LINES = {
    "subway": "#0f7c4a",
    "light_rail": "#0f7c4a",
    "train": "#a84a2a",
}
# outlines replaced by the landmark models in scene/dhaka/deck/landmarks.js.
LANDMARK_WAYS = {24448328, 24448713}
north, east, south, west = BOUNDS


def landmark_sites():
    script = ROOT / "sites.mjs"
    out = subprocess.run(["bun", str(script)], check=True, capture_output=True, text=True)
    sites = json.loads(out.stdout)
    assert {"parliament", "bashundhara-city"} <= {s["id"] for s in sites}
    return sites


def contained(x, z, bounds, pad=0):
    n, e, s, w = bounds
    return n - pad <= x <= s + pad and e - pad <= z <= w + pad


def label(tags):
    text = tags.get("name:en") or tags.get("ref") or tags.get("name") or ""
    return text.strip()


def latin(text):
    return bool(text) and not re.search("[ঀ-৿]", text)


def street(tags, pts):
    if tags.get("highway") not in DRIVABLE:
        return []
    rows = list(road_segments(dict(tags), pts, BOUNDS, LANDMARKS))
    for row in rows:
        # a mapped lanes=0 gives a sliver. keep one usable lane.
        row[1] = max(4.5, row[1])
        # prefer an english name where the source has only bengali script.
        if not latin(row[0]):
            fallback = tags.get("ref")
            row[0] = fallback if latin(fallback) else "Local Road"
    return rows


def runway(tags, pts):
    (x, z), (u, v) = pts[0], pts[-1]
    a, b = tags["ref"].replace(" ", "").split("/")[:2]
    heading = math.radians(10 * int(re.match(r"\d+", a)[0]))
    if math.cos(heading) * (x - u) + math.sin(heading) * (z - v) < 0:
        x, z, u, v = u, v, x, z
    width = number(tags, "width") or 45
    return [a, b, x, z, u, v, round(width)]


def polygon(rings):
    shape = geo.Polygon(rings[0], rings[1:])
    return shape if shape.is_valid else shape.buffer(0)


def chains(ways):
    # join relation members in order. never bridge a gap with a straight chord.
    pieces = []
    for pts in ways:
        if pieces:
            prev = pieces[-1]
            if prev[-1] not in (pts[0], pts[-1]) and prev[0] in (pts[0], pts[-1]):
                prev.reverse()
            if prev[-1] == pts[-1]:
                pts = pts[::-1]
            if prev[-1] == pts[0]:
                prev.extend(pts[1:])
                continue
        pieces.append(list(pts))
    return pieces


def clip(path):
    line = geo.LineString(path).intersection(geo.box(north, east, south, west))
    out = []
    for part in geo.get_parts(line):
        if part.geom_type == "LineString" and part.length > 150:
            coords = [(round(x, 1), round(z, 1)) for x, z in part.simplify(2).coords]
            out.append(coords)
    return out


def transit(cache, rails, nodes):
    routes = json.loads((cache / "routes.json").read_text())
    tracks, elevated, seen = [], {}, set()
    for rid, (tags, members) in sorted(routes.items(), key=lambda r: int(r[0])):
        kind = tags.get("route")
        if kind not in LINES:
            continue
        ways = [rails[w] for w in members if w in rails]
        # skip lines still being built, such as mrt line 5 north.
        if not ways or any(t.get("railway") in ("construction", "proposed") for t, _ in ways):
            continue
        name = tags.get("name:en") or tags.get("name") or tags.get("ref") or ""
        if kind == "train":
            # several intercity services share one corridor. keep a single
            # commuter itinerary per distinct track set.
            key = frozenset(w for w in members if w in rails)
            if key in seen or not latin(name):
                continue
            seen.add(key)
        elif not latin(name):
            name = "Dhaka Metro " + (tags.get("ref") or "")
        colour = tags.get("colour", "")
        if not re.fullmatch("#[A-Fa-f0-9]{6}", colour):
            colour = LINES[kind]
        for w in members:
            if w in rails and rails[w][0].get("bridge", "no") != "no":
                elevated[w] = flat(rails[w][1])
        for piece in chains([pts for _, pts in ways]):
            for path in clip(piece):
                tracks.append([name.strip(), colour, flat(path), kind])
    # the metro is the main light transit layer. keep the longest train itineraries.
    # each direction is its own relation. keep the longest piece per line name.
    metro = {}
    for t in tracks:
        if t[3] == "train":
            continue
        length = geo.LineString(np.reshape(t[2], (-1, 2))).length
        if length > metro.get(t[0], (0, None))[0]:
            metro[t[0]] = (length, t)
    metro = [t for _, t in metro.values()]
    trains = sorted(
        (t for t in tracks if t[3] == "train"),
        key=lambda t: -geo.LineString(np.reshape(t[2], (-1, 2))).length,
    )[:3]
    tracks = [t[:3] for t in metro + trains]
    lines = [geo.LineString(np.reshape(p, (-1, 2))) for _, _, p in tracks]
    stations = []
    for name, x, z in nodes:
        if not contained(x, z, BOUNDS):
            continue
        if any(n == name and math.dist((x, z), (a, b)) < 225 for n, a, b in stations):
            continue
        if any(line.dwithin(geo.Point(x, z), 115) for line in lines):
            stations.append([name, x, z])
    return tracks, stations, list(elevated.values())


def boxes(footprints, roads, runways, sites):
    # oriented rectangles scaled back towards the outline area.
    polys = np.array([f[0] for f in footprints])
    heights = np.array([f[1] for f in footprints], dtype=float)
    ids = np.array([f[2] for f in footprints])
    areas = geo.area(polys)
    with np.errstate(divide="ignore", invalid="ignore"):
        rects = geo.oriented_envelope(polys)
    ok = geo.get_type_id(rects) == 3
    polys, heights, ids, areas, rects = (
        polys[ok],
        heights[ok],
        ids[ok],
        areas[ok],
        rects[ok],
    )
    corners = geo.get_coordinates(rects).reshape(-1, 5, 2)
    centers = (corners[:, 0] + corners[:, 2]) / 2
    lengths = np.linalg.norm(np.diff(corners[:, :3], axis=1), axis=2)
    scale = np.minimum(0.97, np.sqrt(areas / np.maximum(1, lengths.prod(axis=1))))
    lengths *= scale[:, None]
    x, z = centers.T
    n, e, s, w = CORE
    outside = (x < n) | (x > s) | (z < e) | (z > w)
    keep = (
        outside
        & (lengths.min(axis=1) > 3.5)
        & (lengths.max(axis=1) < 600)
        & (areas > 40)
        & (x > north)
        & (x < south)
        & (z > east)
        & (z < west)
    )
    strips = [geo.LineString([r[2:4], r[4:6]]) for r in runways]
    if strips:
        near = geo.STRtree(strips).query(
            geo.points(centers), predicate="dwithin", distance=150
        )[0]
        keep[near] = False
    # landmark models own their ground. skip any box within half its diagonal
    # of a footprint, the same test as landmarkAt(x, z, margin) in landmarks.js.
    models = geo.STRtree([geo.Polygon(s["footprint"]) for s in sites])
    reach = np.hypot(*lengths.T) / 2
    i, j = models.query(geo.points(centers), predicate="dwithin", distance=float(reach.max()))
    gap = geo.distance(geo.points(centers[i]), models.geometries[j])
    keep[i[gap <= reach[i] + 0.5]] = False
    surface = [r for r in roads if r[2] >= 0]
    lines = geo.STRtree(
        [geo.LineString(np.reshape(r[-1], (-1, 2))) for r in surface]
    )
    clearance = np.array([r[1] / 2 + 0.6 for r in surface])
    footprint = centers[:, None, :] + (corners - centers[:, None, :]) * scale[:, None, None]
    shapes = geo.polygons(footprint)
    i, j = lines.query(shapes, predicate="dwithin", distance=16)
    gap = geo.distance(shapes[i], lines.geometries[j])
    keep[i[gap < clearance[j]]] = False
    # dhaka is dense mid-rise. estimate floors from footprint and a stable hash.
    missing = heights <= 0
    floors = np.where(areas < 90, 2, np.where(areas < 400, 5, np.where(areas < 1500, 7, 4)))
    floors = floors + (ids % 3)
    heights[missing] = floors[missing] * 3.2
    heights = np.clip(heights, 3, 220)
    angle = np.arctan2(*(corners[:, 1] - corners[:, 0]).T[::-1])
    # keep tall and large structures first, then the frontage of dense streets.
    score = np.sqrt(areas) + heights * 1.5
    order = np.flatnonzero(keep)
    order = order[np.argsort(-score[order], kind="stable")][:170000]
    rows = [
        [
            round(float(x[k]), 1),
            round(float(z[k]), 1),
            round(float(lengths[k][0]), 1),
            round(float(lengths[k][1]), 1),
            round(float(heights[k]), 1),
            round(float(angle[k]), 3),
        ]
        for k in order
    ]
    rows.sort(key=lambda r: (r[0] // 256, r[1] // 256, r[0], r[1]))
    print("buildings", int(keep.sum()), "kept", len(rows), flush=True)
    return rows


def build(cache):
    roads, rails, runway_ways, footprints = [], {}, [], []
    stations, terminals, aerodrome = [], [], None
    for line in (cache / "features.jsonl").open():
        kind, oid, tags, data = json.loads(line)
        if kind == "w":
            pts = [tuple(p) for p in data]
            if "highway" in tags:
                roads.extend(street(tags, pts))
            if "railway" in tags or "route" in tags:
                rails[oid] = (tags, pts)
            if tags.get("aeroway") == "runway" and "/" in tags.get("ref", ""):
                runway_ways.append((tags, pts))
        elif kind == "n":
            rail = any(tags.get(k) == "yes" for k in ("subway", "train", "light_rail"))
            if tags.get("railway") in ("station", "halt", "stop") or (
                tags.get("public_transport") == "station" and rail
            ):
                name = label(tags)
                if latin(name):
                    stations.append([name, *data])
        elif kind == "a":
            shapes = [polygon(rings) for rings in data]
            if "building" in tags and tags["building"] not in ("no", "roof"):
                if tags.get("location") == "underground":
                    continue
                if oid[0] == "w" and int(oid[1:]) in LANDMARK_WAYS:
                    continue
                height = number(tags, "height") or number(tags, "building:levels") * 3.2
                serial = int(oid[1:])
                for shape in shapes:
                    if shape.geom_type == "Polygon" and not shape.is_empty:
                        footprints.append((shape, height, serial))
            if tags.get("railway") == "station" and latin(label(tags)):
                c = geo.union_all(shapes).centroid
                stations.append([label(tags), round(c.x, 1), round(c.y, 1)])
            if tags.get("aeroway") == "terminal":
                terminals.append(geo.union_all(shapes))
            if tags.get("aeroway") == "aerodrome" and "Shahjalal" in label(tags):
                aerodrome = geo.union_all(shapes)
    print("collected", len(roads), "roads", len(footprints), "footprints", flush=True)
    grid = load_heights()
    if grid is None:
        raise SystemExit("set DHAKA_HEIGHTS to the grid from heights.py")
    measured = 0
    for k, (shape, height, serial) in enumerate(footprints):
        x, z = shape.centroid.coords[0]
        n, e, s, w = CORE
        if height > 0 or (n <= x <= s and e <= z <= w):
            continue
        if value := grid.measure(shape):
            footprints[k] = (shape, value, serial)
            measured += 1
    print("measured heights", measured, flush=True)
    if aerodrome is None:
        raise ValueError("missing the shahjalal aerodrome outline")
    strips = [
        runway(t, p)
        for t, p in runway_ways
        if aerodrome.buffer(50).contains(geo.LineString(p))
    ]
    if not strips:
        raise ValueError("no mapped dac runway")
    terminal = [t for t in terminals if aerodrome.contains(t.centroid)]
    if terminal:
        # the passenger terminals face the airport road on the west side.
        best = max(terminal, key=lambda t: t.area).centroid
        LANDMARKS["Shahjalal International Airport"] = (
            round(best.x, 1),
            round(best.y, 1),
        )
    # the hatirjheel road bridges modelled in landmarks.js become destinations.
    sites = landmark_sites()
    for site in sites:
        if site.get("group") == "Hatirjheel bridges" and site.get("kind") == "road":
            LANDMARKS[site["name"]] = (round(site["x"], 1), round(site["z"], 1))
    roads, places = connected(roads, ORIGIN, LANDMARKS)
    for name, x, z in places:
        drift = math.dist((x, z), LANDMARKS[name])
        if drift > 450:
            raise ValueError(f"{name} snapped {drift:.0f} m from its site")
    access = next(p[1:] for p in places if p[0] == "Shahjalal International Airport")
    airports = [
        {
            "id": AIRPORT[0],
            "name": AIRPORT[1],
            "runways": sorted(strips),
            "access": access,
        }
    ]
    tracks, stations, raised = transit(cache, rails, stations)
    buildings = boxes(footprints, roads, strips, sites)
    data = {
        "bounds": list(BOUNDS),
        "roads": roads,
        "buildings": buildings,
        "airports": airports,
        "places": places,
        "transit": tracks,
        "stations": stations,
        "elevated": raised,
    }
    print({k: len(v) for k, v in data.items()}, flush=True)
    names = Counter(t[0] for t in tracks)
    print("transit", dict(names), flush=True)
    payload = json.dumps(
        data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode()
    blob = gzip.compress(payload, compresslevel=9, mtime=0)
    (ROOT / "world.json.gz").write_bytes(blob)
    print(f"{len(payload):,} bytes, {len(blob):,} gzipped", flush=True)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
