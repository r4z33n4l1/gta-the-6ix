# /// script
# requires-python = ">=3.12"
# ///
"""collect dhaka's water transit from the bangladesh extract into deck/water-routes.js.

usage: uv run scene/dhaka/water/collect.py bangladesh.osm.pbf CACHE
requires osmium-tool on the path. the cache holds the crop and the exports; the
only file written to the repository is scene/dhaka/deck/water-routes.js.

the services are pinned by openstreetmap id below so the same snapshot always
gives the same routes. each id is checked against its tags, and every route
sample must fall inside a mapped water area (or within a jetty's berth).
"""

import gzip
import json
import math
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "region"))
from coordinates import BOUNDS, EAST, LAT, LON, SOUTH, local  # noqa: E402

OUT = HERE.parent / "deck" / "water-routes.js"
WORLD = HERE.parent / "region" / "world.json.gz"

# jetties: openstreetmap amenity=ferry_terminal features. "bn" overrides are
# editorial bengali spellings for terminals that only carry an english name.
JETTIES = {
    "police-plaza": ("n5738472955", None),
    "rampura": ("n5738418237", None),
    "fdc": ("n9644758490", None),
    "gulshan-lake": ("n5738472973", None),
    "babu-bazar": ("n4784870979", "বাবুবাজার ঘাট"),
    "sadarghat": ("w332507445", None),
    "lalkuthi": ("n393369365", None),
    "zinzira": ("n4784870977", "জিনজিরা ফেরিঘাট"),
    "thoda-gudara": ("n3323428306", None),
    "keraniganj-north": ("n8424226796", None),
}

# each line chains route=ferry ways end to end. a way given as (id, first, last)
# keeps only nodes first..last (python slice bounds, before orientation).
LINES = [
    {
        "id": "hatirjheel-west",
        "kind": "taxi",
        "name": "Hatirjheel Water Taxi · FDC – Gulshan Lake",
        "bn": "হাতিরঝিল ওয়াটার ট্যাক্সি",
        "color": "#0f7c8c",
        "ways": ["w604886517", "w1260771418"],
        "stops": ["fdc", "police-plaza", "gulshan-lake"],
    },
    {
        "id": "hatirjheel-east",
        "kind": "taxi",
        "name": "Hatirjheel Water Taxi · Police Plaza – Rampura",
        "bn": "হাতিরঝিল ওয়াটার ট্যাক্সি",
        "color": "#d2672a",
        "ways": ["w604883278"],
        "stops": ["police-plaza", "rampura"],
    },
    {
        "id": "buriganga-launch",
        "kind": "launch",
        "name": "Buriganga Launch · Babu Bazar – Lalkuthi",
        "bn": "বুড়িগঙ্গা লঞ্চ",
        "color": "#b83a32",
        "ways": ["w661285938", ("w332502218", -3, None), "w991040943"],
        "stops": ["babu-bazar", "sadarghat", "lalkuthi"],
    },
    {
        "id": "zinzira-crossing",
        "kind": "crossing",
        "name": "Zinzira Crossing",
        "bn": "জিনজিরা খেয়া",
        "color": "#8a6a2f",
        "ways": ["w859921889", "w859921891"],
        "stops": ["zinzira", "thoda-gudara", "keraniganj-north"],
    },
]

# launches bound for the south leave sadarghat down the river; they are scenery,
# not boardable. the long chandpur way is clipped at the regional boundary.
SCENERY = [
    {
        "id": "chandpur-launch",
        "kind": "launch",
        "name": "Dhaka – Chandpur launch",
        "ways": [("w332502218", None, None)],
    },
]

# a stop may sit this far from the jetty it serves; the route may leave the
# water this close to a berth (pontoons are often mapped on the bank).
SNAP = 60
BERTH = 70
APPROACH = 25  # a route this close to a jetty already calls there
QUAY = 9  # the berth stands this far out from the mapped bank
MARGIN = 300  # water areas are clipped to each route's box plus this margin


def run(*args):
    subprocess.run(args, check=True)


def crop(pbf, cache):
    north, east, south, west = BOUNDS
    pad = 1000
    lat_min, lat_max = LAT - (south + pad) / SOUTH, LAT - (north - pad) / SOUTH
    lon_min, lon_max = LON - (west + pad) / EAST, LON - (east - pad) / EAST
    clip = cache / "water-crop.osm.pbf"
    if not clip.exists():
        run("osmium", "extract", "-s", "smart", "-b", f"{lon_min},{lat_min},{lon_max},{lat_max}", str(pbf), "-o", str(clip), "--overwrite")
    picked = cache / "water-picked.osm.pbf"
    run(
        "osmium", "tags-filter", str(clip),
        "nwr/route=ferry", "nwr/amenity=ferry_terminal",
        "nwr/natural=water", "nwr/water", "nwr/waterway=riverbank",
        "-o", str(picked), "--overwrite",
    )
    out = cache / "water-picked.geojson"
    run("osmium", "export", str(picked), "-o", str(out), "--overwrite", "-f", "geojson", "--add-unique-id=type_id")
    return json.loads(out.read_text())["features"]


def bengali(text):
    return bool(text) and any("ঀ" <= ch <= "৿" for ch in text)


def project(lon, lat):
    return list(local(lat, lon))


def centroid(ring):
    xs = [p[0] for p in ring]
    zs = [p[1] for p in ring]
    return [round(sum(xs) / len(xs), 1), round(sum(zs) / len(zs), 1)]


def inside(ring, x, z):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, zi = ring[i]
        xj, zj = ring[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            hit = not hit
        j = i
    return hit


def in_area(area, x, z):
    for poly in area:
        if inside(poly[0], x, z) and not any(inside(hole, x, z) for hole in poly[1:]):
            return True
    return False


def clip_ring(ring, box):
    """sutherland-hodgman against an axis box [x0, z0, x1, z1]."""
    x0, z0, x1, z1 = box
    edges = [
        (lambda p: p[0] >= x0, lambda a, b: cut(a, b, 0, x0)),
        (lambda p: p[0] <= x1, lambda a, b: cut(a, b, 0, x1)),
        (lambda p: p[1] >= z0, lambda a, b: cut(a, b, 1, z0)),
        (lambda p: p[1] <= z1, lambda a, b: cut(a, b, 1, z1)),
    ]
    out = ring
    for keep, meet in edges:
        if not out:
            break
        src, out = out, []
        for i, cur in enumerate(src):
            prev = src[i - 1]
            if keep(cur):
                if not keep(prev):
                    out.append(meet(prev, cur))
                out.append(cur)
            elif keep(prev):
                out.append(meet(prev, cur))
    return [[round(x, 1), round(z, 1)] for x, z in out]


def cut(a, b, axis, value):
    t = (value - a[axis]) / (b[axis] - a[axis])
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]


def chain(parts):
    points = []
    if len(parts) > 1:
        # face the first way toward the second.
        first, second = parts[0], parts[1]
        gap = lambda p: min(math.dist(p, second[0]), math.dist(p, second[-1]))
        if gap(first[0]) < gap(first[-1]):
            parts = [first[::-1], *parts[1:]]
    for nodes in parts:
        if points:
            end = points[-1]
            d0 = math.dist(end, nodes[0])
            d1 = math.dist(end, nodes[-1])
            if d1 < d0:
                nodes = nodes[::-1]
            if min(d0, d1) > 30:
                raise SystemExit(f"ways do not meet: gap {min(d0, d1):.0f} m")
            if math.dist(end, nodes[0]) < 0.5:
                nodes = nodes[1:]
        points.extend(nodes)
    return points


def measure(points):
    s = [0.0]
    for a, b in zip(points, points[1:]):
        s.append(s[-1] + math.dist(a, b))
    return s


def nearest_on(points, spans, p):
    best = (math.inf, 0.0)
    for i in range(len(points) - 1):
        (ax, az), (bx, bz) = points[i], points[i + 1]
        dx, dz = bx - ax, bz - az
        l2 = dx * dx + dz * dz or 1
        t = max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - az) * dz) / l2))
        d = math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t)
        if d < best[0]:
            best = (d, spans[i] + math.sqrt(l2) * t)
    return best


def at(points, spans, s):
    for i in range(len(points) - 1):
        if spans[i + 1] >= s or i == len(points) - 2:
            t = (s - spans[i]) / ((spans[i + 1] - spans[i]) or 1)
            t = max(0.0, min(1.0, t))
            return [points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t]
    return list(points[-1])


def edge_point(ring, p):
    best, point = math.inf, None
    for a, b in zip(ring, ring[1:] + ring[:1]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        l2 = dx * dx + dz * dz or 1
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2))
        q = (a[0] + dx * t, a[1] + dz * t)
        if math.dist(q, p) < best:
            best, point = math.dist(q, p), q
    return point


def landing(roads, berth, wet):
    """the kerb of the nearest dry surface street, as a walking arrival [x, z, heading].

    headings follow the regional roads (atan2(dx, -dz)). dhaka drives on the
    left, so the arrival faces along the street with the jetty on its left.
    streets over the water (bridges mapped at grade) are skipped."""
    bx, bz = berth
    found = []
    for name, width, layer, oneway, flat in roads:
        if layer:
            continue
        for k in range(0, len(flat) - 2, 2):
            ax, az, cx, cz = flat[k : k + 4]
            if abs(ax - bx) > 400 or abs(az - bz) > 400:
                continue
            dx, dz = cx - ax, cz - az
            l2 = dx * dx + dz * dz
            if not l2:
                continue
            t = max(0.0, min(1.0, ((bx - ax) * dx + (bz - az) * dz) / l2))
            px, pz = ax + dx * t, az + dz * t
            found.append((math.hypot(bx - px, bz - pz), px, pz, math.atan2(dx, -dz), width, oneway))
    for d, px, pz, h, width, oneway in sorted(found):
        nx, nz = math.cos(h), math.sin(h)
        side = 1 if (bx - px) * nx + (bz - pz) * nz > 0 and not oneway else -1
        offset = (width or 7) / 2 + 0.25
        x, z = px + nx * offset * side, pz + nz * offset * side
        # the street and the walk to the berth both stay on dry land.
        if wet(px, pz) or wet(x, z) or wet((x + bx) / 2, (z + bz) / 2):
            continue
        heading = h + math.pi if side > 0 else h
        heading = math.atan2(math.sin(heading), math.cos(heading))
        return [round(x, 1), round(z, 1), round(heading, 4)], round(d)
    raise SystemExit("no dry street near a jetty")


def clip_line(points):
    """keep the route inside the regional bounds."""
    north, east, south, west = BOUNDS
    kept = [p for p in points if north < p[0] < south and east < p[1] < west]
    return kept


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    pbf, cache = Path(sys.argv[1]), Path(sys.argv[2])
    cache.mkdir(parents=True, exist_ok=True)
    features = crop(pbf, cache)
    by_id = {f["id"]: f for f in features}

    def feature(fid):
        if fid not in by_id:
            raise SystemExit(f"{fid} is missing from the extract")
        return by_id[fid]

    jetties = []
    for key, (fid, bn_override) in JETTIES.items():
        f = feature(fid)
        tags = f["properties"]
        if tags.get("amenity") != "ferry_terminal":
            raise SystemExit(f"{fid} is not a ferry terminal")
        g = f["geometry"]
        outline = None
        if g["type"] == "Point":
            x, z = project(*g["coordinates"])
        else:
            ring = {"LineString": lambda c: c, "Polygon": lambda c: c[0], "MultiPolygon": lambda c: c[0][0]}[g["type"]](g["coordinates"])
            outline = [project(*c) for c in ring]
            x, z = centroid(outline)
        name = tags.get("name:en") or (tags.get("name") if not bengali(tags.get("name")) else None)
        bn = tags.get("name:bn") or (tags.get("name") if bengali(tags.get("name")) else None) or bn_override
        if not name:
            name = "Ghat"
        name = name.replace(", Ferry terminal", "")
        jetties.append({"id": key, "osm": fid, "name": name, "bn": bn, "x": x, "z": z, "outline": outline})
    jetty = {j["id"]: j for j in jetties}

    def way_points(spec):
        fid, first, last = (spec, None, None) if isinstance(spec, str) else spec
        f = feature(fid)
        if f["properties"].get("route") != "ferry" or f["geometry"]["type"] != "LineString":
            raise SystemExit(f"{fid} is not a route=ferry way")
        coords = f["geometry"]["coordinates"][first:last]
        return [project(*c) for c in coords]

    water_features = [f for f in features if f["geometry"]["type"] in ("Polygon", "MultiPolygon") and f["properties"].get("amenity") != "ferry_terminal"]

    def area_of(f):
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        return [[[project(*c) for c in ring] for ring in poly] for poly in polys]

    areas = [(f, area_of(f)) for f in water_features]
    boxed = []
    for f, area in areas:
        xs = [p[0] for poly in area for p in poly[0]]
        zs = [p[1] for poly in area for p in poly[0]]
        boxed.append((f, area, (min(xs), min(zs), max(xs), max(zs))))

    lines, used = [], {}
    report = []

    def water_at(x, z):
        for f, area, (x0, z0, x1, z1) in boxed:
            if x0 <= x <= x1 and z0 <= z <= z1 and in_area(area, x, z):
                return f, area
        return None, None

    def berth(key, points):
        """return the route with a berthing call at this jetty, and the stop's distance.

        a terminal mapped as a building berths at its outline's waterside corner.
        when the mapped route passes out in the stream, the boat turns in to the
        bank nearest the terminal and back out again."""
        spans = measure(points)
        j = jetty[key]
        if j["outline"]:
            corner = min(j["outline"], key=lambda p: nearest_on(points, spans, p)[0])
            j["x"], j["z"] = round(corner[0], 1), round(corner[1], 1)
        d, s = nearest_on(points, spans, (j["x"], j["z"]))
        if d <= APPROACH:
            j["berth"] = [round(c, 1) for c in at(points, spans, s)]
            return points, s
        rx, rz = at(points, spans, s)
        _, area = water_at(rx, rz)
        if area:
            # out in the stream: turn in to the bank nearest the terminal.
            ex, ez = min(
                (edge_point(poly[0], (j["x"], j["z"])) for poly in area),
                key=lambda e: math.dist(e, (j["x"], j["z"])),
            )
            reach = math.dist((ex, ez), (rx, rz)) or 1
            bx, bz = ex + (rx - ex) * QUAY / reach, ez + (rz - ez) * QUAY / reach
        else:
            # mapped from the bank: stand off the nearest shore, out over the water.
            near = [a for f, a, (x0, z0, x1, z1) in boxed if x0 - 200 < rx < x1 + 200 and z0 - 200 < rz < z1 + 200]
            edges = [edge_point(ring, (rx, rz)) for a in near for poly in a for ring in poly]
            # a terminal mapped on a pontoon is already afloat; else stand off the nearest shore.
            candidates = [(j["x"], j["z"])] if water_at(j["x"], j["z"])[0] else []
            for ex, ez in sorted(edges, key=lambda e: math.dist(e, (rx, rz))):
                reach = math.dist((ex, ez), (rx, rz)) or 1
                candidates.append((ex + (ex - rx) * QUAY / reach, ez + (ez - rz) * QUAY / reach))
            wet = [c for c in candidates if water_at(*c)[0]]
            if not wet:
                raise SystemExit(f"{key}: no water near the jetty")
            bx, bz = wet[0]
            reach = 0
        a = max(45.0, min(140.0, reach))
        before = [p for p, m in zip(points, spans) if m < s - a]
        after = [p for p, m in zip(points, spans) if m > s + a]
        lead = [at(points, spans, s - a)] if s - a > 0 else []
        tail = [at(points, spans, s + a)] if s + a < spans[-1] else []
        spliced = before + lead + [[bx, bz]] + tail + after
        j["berth"] = [round(bx, 1), round(bz, 1)]
        return spliced, nearest_on(spliced, measure(spliced), (bx, bz))[1]

    def place_water(points, label, berths):
        # every 5 m sample must be inside some water area or within a berth.
        spans = measure(points)
        outside = 0
        for k in range(int(spans[-1] // 5) + 1):
            s = k * 5
            i = max(0, min(len(points) - 2, next((j for j in range(len(spans) - 1) if spans[j + 1] >= s), len(points) - 2)))
            t = (s - spans[i]) / ((spans[i + 1] - spans[i]) or 1)
            x = points[i][0] + (points[i + 1][0] - points[i][0]) * t
            z = points[i][1] + (points[i + 1][1] - points[i][1]) * t
            hit, _ = water_at(x, z)
            if hit:
                used.setdefault(hit["id"], (hit, []))[1].append((x, z))
            elif not any(math.hypot(x - b["berth"][0], z - b["berth"][1]) < BERTH for b in berths if "berth" in b):
                outside += 1
        report.append(f"{label}: {spans[-1]:.0f} m, {outside} samples on land")
        return outside

    for spec in LINES:
        points = chain([way_points(w) for w in spec["ways"]])
        first, last = jetty[spec["stops"][0]], jetty[spec["stops"][-1]]
        if math.dist(points[0], (first["x"], first["z"])) > math.dist(points[-1], (first["x"], first["z"])):
            points = points[::-1]
        for key in spec["stops"]:
            points, _ = berth(key, points)
        spans = measure(points)
        stops = []
        for key in spec["stops"]:
            d, s = nearest_on(points, spans, jetty[key]["berth"])
            gap = math.dist(jetty[key]["berth"], (jetty[key]["x"], jetty[key]["z"]))
            if d > 1 or gap > SNAP:
                raise SystemExit(f"{spec['id']}: {key} berths {gap:.0f} m from its terminal")
            stops.append([round(s, 1), key])
        if [s for s, _ in stops] != sorted(s for s, _ in stops):
            raise SystemExit(f"{spec['id']}: stops are out of order")
        place_water(points, spec["id"], [jetty[k] for k in spec["stops"]])
        lines.append({
            "id": spec["id"],
            "kind": spec["kind"],
            "name": spec["name"],
            "bn": spec["bn"],
            "color": spec["color"],
            "osm": [w if isinstance(w, str) else w[0] for w in spec["ways"]],
            "points": [[round(x, 1), round(z, 1)] for x, z in points],
            "stops": stops,
        })

    scenery = []
    for spec in SCENERY:
        points = clip_line(chain([way_points(w) for w in spec["ways"]]))
        # start at sadarghat: the way is mapped from chandpur upstream.
        if points[0][0] > points[-1][0]:
            points = points[::-1]
        place_water(points, spec["id"], jetties)
        scenery.append({
            "id": spec["id"],
            "kind": spec["kind"],
            "name": spec["name"],
            "osm": [w if isinstance(w, str) else w[0] for w in spec["ways"]],
            "points": [[round(x, 1), round(z, 1)] for x, z in points],
        })

    water = []
    for fid, (f, samples) in sorted(used.items()):
        xs = [p[0] for p in samples]
        zs = [p[1] for p in samples]
        box = [min(xs) - MARGIN, min(zs) - MARGIN, max(xs) + MARGIN, max(zs) + MARGIN]
        polys = []
        for poly in area_of(f):
            rings = [clip_ring(r, box) for r in poly]
            if len(rings[0]) < 3:
                continue
            polys.append([rings[0]] + [r for r in rings[1:] if len(r) >= 3])
        tags = f["properties"]
        water.append({
            "osm": fid,
            "name": tags.get("name:en") or tags.get("name") or "Water",
            "bn": tags.get("name") if bengali(tags.get("name")) else None,
            "polygons": polys,
        })

    roads = json.loads(gzip.decompress(WORLD.read_bytes()))["roads"]
    for j in jetties:
        del j["outline"]
        if "berth" not in j:
            raise SystemExit(f"{j['id']} serves no line")
        j["landing"], walk = landing(roads, j["berth"], lambda x, z: water_at(x, z)[0] is not None)
        report.append(f"{j['id']}: street {walk} m from the berth")
    for line in report:
        print(line)
    body = [
        "// generated by scene/dhaka/water/collect.py from the geofabrik bangladesh extract.",
        "// do not edit. © OpenStreetMap contributors, Open Database License 1.0.",
        "// local metres: x south and z west of 23.7806 N, 90.4168 E (see region/coordinates.py).",
        'export const credit = "© OpenStreetMap contributors";',
        "export const jetties = " + json.dumps(jetties, ensure_ascii=False) + ";",
        "export const lines = " + json.dumps(lines, ensure_ascii=False) + ";",
        "export const scenery = " + json.dumps(scenery, ensure_ascii=False) + ";",
        "export const water = " + json.dumps(water, ensure_ascii=False, separators=(",", ":")) + ";",
        "",
    ]
    OUT.write_text("\n".join(body))
    print(f"wrote {OUT.relative_to(HERE.parents[2])}: {len(lines)} lines, {len(jetties)} jetties, {len(water)} water areas")


if __name__ == "__main__":
    main()
