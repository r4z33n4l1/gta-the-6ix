# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium==4.2.0", "shapely==2.2.0"]
# ///
"""build dhaka's metro, bus and expressway layers from openstreetmap.

uv run scene/dhaka/transit/collect.py /path/to/dhaka-clip.osm.pbf

the input is any extract that covers central dhaka, for instance the
geofabrik bangladesh file clipped with

  osmium extract -b 90.33,23.70,90.46,23.89 -s complete_ways \
    bangladesh.osm.pbf -o dhaka-clip.osm.pbf

it writes, in game metres (x south, z west of gulshan 1 circle):

  scene/dhaka/deck/metro-line.js     mrt line 6: alignment, stations, entrances
  scene/dhaka/deck/bus-routes.js     bus stops and the routes through them
  scene/dhaka/deck/expressway-decks.js  the drawn decks of the elevated expressway
  scene/dhaka/deck/expressway.bin    the drivable carriageways, read by rust too

the street routes between bus stops are found on the survey's own street graph
(scene/dhaka/dhaka.json), so they follow the streets the player drives.
"""

import heapq
import json
import math
import struct
import sys
from pathlib import Path

import osmium
from shapely import LineString, Point

ORIGIN = (23.7806, 90.4168)
SOUTH, EAST = 111100, 101900
ROOT = Path(__file__).resolve().parents[1]
DECK = ROOT / "deck"
CREDIT = "© OpenStreetMap contributors, ODbL 1.0"

# metres of rise per osm layer. the regional road renderer raises layered
# roads by the same 6.4 m a layer, so the two meet where the decks hand over.
LAYER_RISE = 6.4
# the steepest ramp, as a fraction. dhaka's expressway ramps are about 5 %.
GRADE = 0.055
LINE_6 = 15060935  # uttara north to motijheel; its pair runs the other way
RAIL_HEIGHT = 12.0
# osm spellings that differ from the operator's station names.
STATION_NAMES = {"Bijoy Sarawni": "Bijoy Sarani", "Shahbagh": "Shahbag"}


def game(lat, lon):
    """game metres: x south, z west."""
    return ((ORIGIN[0] - lat) * SOUTH, -(lon - ORIGIN[1]) * EAST)


def r1(v):
    return round(v, 1)


class Reader(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.ways, self.nodes, self.relations = {}, {}, {}

    def node(self, n):
        t = n.tags
        if t.get("railway") in ("station", "subway_entrance") or t.get("highway") == "bus_stop":
            self.nodes[n.id] = (dict(t), game(n.location.lat, n.location.lon))

    def way(self, w):
        t = w.tags
        hw, rail = t.get("highway", ""), t.get("railway", "")
        if hw.startswith("motorway") or rail == "subway" or "Flyover" in t.get("name:en", t.get("name", "")):
            try:
                points = [(n.ref, game(n.lat, n.lon)) for n in w.nodes]
            except osmium.InvalidLocationError:
                return
            self.ways[w.id] = (dict(t), points)

    def relation(self, r):
        if r.id == LINE_6:
            self.relations[r.id] = (dict(r.tags), [(m.type, m.ref, m.role) for m in r.members])


def chain(lines):
    """join member ways end to end in relation order, flipping as needed."""
    path = list(lines[0])
    if len(lines) > 1 and min(math.dist(path[0], q) for q in (lines[1][0], lines[1][-1])) < min(
        math.dist(path[-1], q) for q in (lines[1][0], lines[1][-1])
    ):
        path.reverse()
    for line in lines[1:]:
        line = list(line)
        if math.dist(path[-1], line[-1]) < math.dist(path[-1], line[0]):
            line.reverse()
        if math.dist(path[-1], line[0]) > 60:
            raise SystemExit(f"line 6 has a gap of {math.dist(path[-1], line[0]):.0f} m")
        path += line[1:] if math.dist(path[-1], line[0]) < 0.5 else line
    return path


def metro(reader):
    tags, members = reader.relations[LINE_6]
    ways = [reader.ways[ref][1] for kind, ref, role in members if kind == "w" and ref in reader.ways and role == ""]
    path = chain([[p for _, p in w] for w in ways])
    line = LineString(path).simplify(0.6)
    stations = []
    for t, p in reader.nodes.values():
        if t.get("railway") != "station" or t.get("station") != "subway":
            continue
        if line.distance(Point(p)) > 60:
            continue
        en = STATION_NAMES.get(t.get("name:en"), t.get("name:en") or t.get("name"))
        bn = t.get("name:bn") or t.get("name")
        stations.append({"name": en, "bn": bn, "s": r1(line.project(Point(p)))})
    stations.sort(key=lambda s: s["s"])
    entrances = []
    for t, (x, z) in reader.nodes.values():
        if t.get("railway") != "subway_entrance" or line.distance(Point(x, z)) > 120:
            continue
        s = line.project(Point(x, z))
        near = min(stations, key=lambda st: abs(st["s"] - s))
        if abs(near["s"] - s) < 250:
            entrances.append([stations.index(near), r1(x), r1(z), t.get("ref", "")])
    print(f"line 6: {line.length / 1000:.1f} km, {len(stations)} stations, {len(entrances)} mapped entrances")
    return {
        "name": tags.get("name:en", "MRT Line 6"),
        "bn": tags.get("name", ""),
        "colour": tags.get("colour", "#006E34"),
        "railHeight": RAIL_HEIGHT,
        "path": [[r1(x), r1(z)] for x, z in line.coords],
        "stations": stations,
        "entrances": entrances,
    }


# ---------------------------------------------------------------- buses

# routes through the stops mapped in osm. osm has no bus route relations in the
# district, so each route is a named sequence of real stops; the streets between
# them are the shortest drivable path. coordinates are the stops' game metres.
BUS_ROUTES = [
    {
        "name": "Dhaka Chaka",
        "bn": "ঢাকা চাকা",
        "kind": "circular",
        "colour": "#2e9e48",
        "headway": 600,
        "stops": [(727, 82), (-47, 29), (-1439, 185), (-1530, 356)],
    },
    {
        "name": "Hatirjheel Circular",
        "bn": "হাতিরঝিল চক্রাকার",
        "kind": "line",
        "colour": "#1f74c4",
        "headway": 480,
        "stops": [(1500, 760), (1403, -502), (1135, -619)],
    },
    {
        "name": "Airport Road",
        "bn": "এয়ারপোর্ট রোড",
        "kind": "line",
        "colour": "#c8322b",
        "headway": 360,
        "stops": [(-2528, 1440), (-1626, 1620), (-1416, 1642), (-1227, 1641), (-1103, 1715), (-807, 1702)],
    },
    {
        "name": "Pragati Sarani",
        "bn": "প্রগতি সরণি",
        "kind": "line",
        "colour": "#e08a1e",
        "headway": 420,
        "stops": [(-2699, -513), (-1812, -708), (-1532, -741), (-1276, -785), (-567, -898), (-2, -810), (357, -922), (994, -875), (1409, -649)],
    },
    {
        "name": "Gulshan Link",
        "bn": "গুলশান লিংক",
        "kind": "line",
        "colour": "#7a4bb0",
        "headway": 540,
        "stops": [(-10, -904), (34, 51), (25, 395), (-21, 1158)],
    },
]


def street_graph():
    survey = json.loads((ROOT / "dhaka.json").read_text())
    out, pos = {}, {}
    key = lambda p: (round(p[0], 1), round(-p[1], 1))  # survey (south, east) to game
    for road in survey["roads"]:
        pts = [key(p) for p in road["points"]]
        for a, b in zip(pts, pts[1:]):
            d = math.dist(a, b)
            pos[a], pos[b] = a, b
            out.setdefault(a, []).append((b, d))
            if not road.get("one"):
                out.setdefault(b, []).append((a, d))
    return out, list(pos)


def shortest(out, a, b):
    best, prev, queue = {a: 0}, {}, [(0, a)]
    while queue:
        c, u = heapq.heappop(queue)
        if u == b:
            break
        if c > best[u]:
            continue
        for v, w in out.get(u, ()):
            if c + w < best.get(v, 1e18):
                best[v], prev[v] = c + w, u
                heapq.heappush(queue, (c + w, v))
    if b not in best:
        return None
    path = [b]
    while path[-1] != a:
        path.append(prev[path[-1]])
    return path[::-1]


def buses(reader):
    out, vertices = street_graph()
    stops = {}
    for t, p in reader.nodes.values():
        if t.get("highway") == "bus_stop":
            stops[(round(p[0]), round(p[1]))] = t
    routes = []
    for route in BUS_ROUTES:
        named, path, marks = [], [], []
        ring = route["stops"] + ([route["stops"][0]] if route["kind"] == "circular" else [])
        snapped = []
        for x, z in ring:
            t = min(stops.items(), key=lambda kv: math.dist(kv[0], (x, z)))
            assert math.dist(t[0], (x, z)) < 3, (route["name"], x, z)
            vertex = min(vertices, key=lambda v: math.dist(v, (x, z)))
            snapped.append((vertex, t[1], (x, z)))
        for i, (vertex, t, p) in enumerate(snapped):
            if i:
                leg = shortest(out, snapped[i - 1][0], vertex)
                if leg is None:
                    raise SystemExit(f"{route['name']}: no street path to {p}")
                path += leg[1:]
            else:
                path.append(vertex)
            if i < len(route["stops"]):
                marks.append(len(path) - 1)
                named.append({"name": t.get("name:en") or t.get("name", "Bus stop"), "bn": t.get("name:bn") or (t.get("name") if not t.get("name", "").isascii() else ""), "at": [p[0], p[1]]})
        # stops sit at their vertex's distance along the path; a route may pass
        # a stop twice, so this is never a projection.
        line = LineString(path)
        cumulative = [0.0]
        for a, b in zip(path, path[1:]):
            cumulative.append(cumulative[-1] + math.dist(a, b))
        coords = [[r1(x), r1(z)] for x, z in path]
        for stop, index in zip(named, marks):
            stop["s"] = r1(sum(math.dist(coords[k], coords[k + 1]) for k in range(index)))
        if route["kind"] == "circular":
            named.append({**named[0], "s": r1(sum(math.dist(coords[k], coords[k + 1]) for k in range(len(coords) - 1)))})
        routes.append({**{k: v for k, v in route.items() if k != "stops"}, "path": coords, "stops": named})
        print(f"bus {route['name']}: {line.length / 1000:.1f} km, {len(route['stops'])} stops")
    return routes


# ---------------------------------------------------------------- expressway

# carriageways the player can drive, each from a ramp that starts on a playable
# street. the points are the ends' game metres; the path follows the directed
# motorway graph between them.
LANES = [
    ("Banani to Mohakhali", "Southbound", (-1132, 1665), (730, 1761)),
    ("Kakoli to Kuril", "Northbound", (-1815, 1576), (-4552, -306)),
    ("Mohakhali to Tejgaon", "Southbound", (769, 1737), (3077, 1748)),
]
# the drawn decks around the district and along the drivable lanes.
SCENERY = (-5200, -1200, 3400, 3300)


def expressway(reader):
    edges, pos, incident = {}, {}, {}
    for wid, (t, nodes) in reader.ways.items():
        if not t.get("highway", "").startswith(("motorway", "trunk", "primary")):
            continue
        layer = int(t["layer"]) if t.get("layer", "").lstrip("-").isdigit() else (1 if t.get("bridge") not in (None, "no") else 0)
        target = max(0, layer) * LAYER_RISE
        lanes = int(t["lanes"]) if t.get("lanes", "").isdigit() else (2 if t["highway"] == "motorway" else 1)
        for ref, p in nodes:
            pos[ref] = p
            incident.setdefault(ref, []).append(target)
        for (a, p), (b, q) in zip(nodes, nodes[1:]):
            edges.setdefault(a, []).append((b, math.dist(p, q), wid, lanes))
    # each node rises to its ways' layer, held down by the steepest grade from
    # any node at grade: a multi-source shortest path on the undirected graph.
    height = {n: min(v) for n, v in incident.items()}
    undirected = {}
    for a, out in edges.items():
        for b, d, _, _ in out:
            undirected.setdefault(a, []).append((b, d))
            undirected.setdefault(b, []).append((a, d))
    queue = [(h, n) for n, h in height.items()]
    heapq.heapify(queue)
    while queue:
        h, u = heapq.heappop(queue)
        if h > height[u]:
            continue
        for v, d in undirected.get(u, ()):
            if h + GRADE * d < height[v]:
                height[v] = h + GRADE * d
                heapq.heappush(queue, (height[v], v))

    def route(a, b):
        start = min(pos, key=lambda n: math.dist(pos[n], a) if edges.get(n) else 1e9)
        end = min(pos, key=lambda n: math.dist(pos[n], b))
        best, prev, queue = {start: 0}, {}, [(0, start)]
        while queue:
            c, u = heapq.heappop(queue)
            if c > best[u]:
                continue
            for v, d, wid, lanes in edges.get(u, ()):
                if reader.ways[wid][0].get("highway", "").startswith("motorway") and c + d < best.get(v, 1e18):
                    best[v], prev[v] = c + d, (u, lanes)
                    heapq.heappush(queue, (c + d, v))
        assert end in best, (a, b)
        path, widths = [end], []
        while path[-1] != start:
            u, lanes = prev[path[-1]]
            path.append(u)
            widths.append(lanes)
        return path[::-1], widths[::-1]

    lanes, covered = [], []
    for name, direction, a, b in LANES:
        path, widths = route(a, b)
        rows = resample([pos[n] for n in path], [height[n] for n in path], widths)
        assert rows[0][2] < 0.05 and rows[-1][2] < 0.05, name
        lanes.append({"name": name, "direction": direction, "rows": rows})
        covered.append(LineString([r[:2] for r in rows]))
        peak = max(r[2] for r in rows)
        print(f"expressway {name}: {len(rows)} rows, {rows[-1][4] / 1000:.1f} km, peak {peak:.1f} m")

    # drawn decks: every raised motorway or flyover way in the scenery box,
    # less the stretches a drivable lane already draws.
    decks = []
    x0, z0, x1, z1 = SCENERY
    for wid, (t, nodes) in reader.ways.items():
        hw = t.get("highway", "")
        if not (hw.startswith("motorway") or "Flyover" in t.get("name:en", t.get("name", ""))):
            continue
        if any(r not in pos for r, _ in nodes):
            continue
        pts = [(pos[r], height[r]) for r, _ in nodes]
        if not any(x0 <= p[0] <= x1 and z0 <= p[1] <= z1 for p, _ in pts) or max(h for _, h in pts) < 1:
            continue
        run = []
        for p, h in pts + [(None, None)]:
            inside = p is not None and not any(c.distance(Point(p)) < 2.5 for c in covered)
            if inside:
                run.append([r1(p[0]), r1(p[1]), round(h, 2)])
            elif len(run) > 1:
                lanes_ = int(t["lanes"]) if t.get("lanes", "").isdigit() else (2 if hw == "motorway" else 1)
                decks.append({"w": round(lanes_ * 3.4 + 1.6, 1), "name": t.get("name:en") or t.get("name") or "", "points": run})
                run = []
            else:
                run = []
    print(f"expressway: {len(decks)} drawn decks")
    return lanes, decks


def resample(points, heights, widths, step=5.0):
    """smooth the centreline, then sample every step metres: x, z, rise, half width, distance."""
    spans = [0.0]
    for a, b in zip(points, points[1:]):
        spans.append(spans[-1] + math.dist(a, b))
    total = spans[-1]
    # chaikin corner cutting keeps the ends and rounds the joins between ways.
    line = list(points)
    for _ in range(3):
        cut = [line[0]]
        for a, b in zip(line, line[1:]):
            cut += [(0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]), (0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1])]
        cut.append(line[-1])
        line = cut
    smooth = LineString(line)
    count = max(2, round(total / step))

    def along(s, values):
        i = max(0, min(len(spans) - 2, next((k for k in range(len(spans) - 1) if spans[k + 1] >= s), len(spans) - 2)))
        t = (s - spans[i]) / ((spans[i + 1] - spans[i]) or 1)
        return values[i] + (values[i + 1] - values[i]) * max(0, min(1, t))

    rise = [along(total * k / count, heights) for k in range(count + 1)]
    # a 50 m moving average rounds the vertical curves; the ends stay at grade.
    window = 5
    rise = [sum(rise[max(0, k - window) : k + window + 1]) / len(rise[max(0, k - window) : k + window + 1]) for k in range(len(rise))]
    rise[0] = rise[-1] = 0.0
    lanes = widths + [widths[-1]]
    rows, length = [], smooth.length
    for k in range(count + 1):
        p = smooth.interpolate(length * k / count)
        n = along(total * k / count, lanes)
        half = 3.2 if n < 1.5 else 3.2 + (n - 1) * 1.7
        rows.append([round(p.x, 2), round(p.y, 2), round(max(0.0, rise[k]), 3), round(half, 2), round(length * k / count, 1)])
    return rows


# the hatirjheel road bridges that the water taxi passes under. their decks
# hump to ROAD_CREST over the mapped line, as landmarks.js draws them (deckRise);
# each direction is a carriageway on its own half, joined from the street; a
# one-way bridge is a single carriageway the full width of its deck.
RAISED_BRIDGES = ("modhubag", "gulshan-link", "link-road", "plaza-road")
ROAD_CREST = 4.6
APPROACH = 30.0


def bridges():
    import re

    text = (DECK / "landmarks.js").read_text()
    out = []
    for bid in RAISED_BRIDGES:
        m = re.search(r'id: "' + bid + r'".*?width: ([\d.]+).*?line: (\[\[.*?\]\])', text)
        width = float(m.group(1))
        line = [game(lat, lon) for lat, lon in json.loads(m.group(2))]
        name = re.search(r'id: "' + bid + r'", name: "([^"]+)"', text).group(1)
        oneway = "oneway: true" in text[m.start() : text.index("\n", m.start())]
        centre = LineString(line)
        length = centre.length
        for direction in (1,) if oneway else (1, -1):
            pts = line if direction > 0 else line[::-1]
            (ax, az), (bx, bz) = pts[0], pts[1]
            (cx, cz), (dx, dz) = pts[-2], pts[-1]
            u = math.dist((ax, az), (bx, bz))
            v = math.dist((cx, cz), (dx, dz))
            head = (ax - (bx - ax) / u * APPROACH, az - (bz - az) / u * APPROACH)
            tail = (dx + (dx - cx) / v * APPROACH, dz + (dz - cz) / v * APPROACH)
            run = LineString([head, *pts, tail])
            # left-hand traffic keeps to the left half of the deck. x is south and
            # z west, so shapely's left (a positive offset) is the driver's right.
            lane = run if oneway else run.offset_curve(-width / 4)
            half = width / 2 - 0.35 if oneway else width / 4 + 0.35
            rows, total = [], lane.length
            count = max(2, round(total / 2.5))
            for k in range(count + 1):
                p = lane.interpolate(total * k / count)
                inside = 0 < total * k / count - APPROACH < length
                rise = ROAD_CREST * math.sin(math.pi * centre.project(p) / length) if inside else 0.0
                rows.append([round(p.x, 2), round(p.y, 2), round(max(0.0, rise), 3), round(half, 2), round(total * k / count, 1)])
            rows[0][2] = rows[-1][2] = 0.0
            out.append({"name": name, "direction": "Eastbound" if pts[-1][1] < pts[0][1] else "Westbound", "kind": "bridge", "rows": rows})
        print(f"bridge {name}: {length:.0f} m, crest {ROAD_CREST} m")
    return out


def write_bin(lanes):
    data = struct.pack("<4sI", b"DXE1", len(lanes))
    for lane in lanes:
        data += struct.pack("<I", len(lane["rows"]))
        for x, z, h, half, _ in lane["rows"]:
            data += struct.pack("<4f", x, z, h, half)
    (DECK / "expressway.bin").write_bytes(data)


def module(name, value):
    return f"// generated by scene/dhaka/transit/collect.py from {CREDIT}\nexport const {name} = {json.dumps(value, ensure_ascii=False, separators=(',', ':'))};\n"


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    reader = Reader()
    reader.apply_file(sys.argv[1], locations=True)
    line6 = metro(reader)
    routes = buses(reader)
    lanes, decks = expressway(reader)
    lanes += bridges()
    (DECK / "metro-line.js").write_text(module("line6", line6))
    (DECK / "bus-routes.js").write_text(module("busRoutes", routes))
    meta = [{"name": l["name"], "direction": l["direction"], "kind": l.get("kind", "expressway"), "length": l["rows"][-1][4], "line": [[r1(r[0]), r1(r[1])] for r in l["rows"][::6] + l["rows"][-1:]]} for l in lanes]
    (DECK / "expressway-decks.js").write_text(module("decks", decks) + f"export const lanes = {json.dumps(meta)};\n")
    write_bin(lanes)


if __name__ == "__main__":
    main()
