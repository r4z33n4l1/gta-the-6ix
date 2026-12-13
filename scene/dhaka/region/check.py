# /// script
# requires-python = ">=3.12"
# dependencies = ["shapely==2.2.0", "pillow>=11,<13"]
# ///
"""check the packaged dhaka graph, airport, transit and rasters without a game build."""

import gzip
import json
import struct
from collections import defaultdict
from itertools import pairwise
from math import dist
from pathlib import Path

from coordinates import BOUNDS, CORE
from PIL import Image
from shapely import LineString, Point

root = Path(__file__).parent
world = json.loads(gzip.decompress((root / "world.json.gz").read_bytes()))
assert tuple(world["bounds"]) == BOUNDS
north, east, south, west = BOUNDS
assert (
    sum(
        (root / name).stat().st_size
        for name in ("world.json.gz", "world.bin", "world.webp")
    )
    < 25_000_000
)


def points(flat):
    assert len(flat) >= 4 and len(flat) % 2 == 0
    coords = list(zip(flat[::2], flat[1::2]))
    assert all(north <= x <= south and east <= z <= west for x, z in coords)
    assert all(q == round(q, 1) for q in flat)
    return coords


def traverse(graph, start):
    todo = [start]
    reached = {start}
    while todo:
        current = todo.pop()
        for node in graph[current]:
            if node not in reached:
                reached.add(node)
                todo.append(node)
    return reached


outgoing = defaultdict(list)
incoming = defaultdict(list)
for name, width, layer, one, flat in world["roads"]:
    assert name and 4.5 <= width <= 31 and layer in (-1, 0, 1) and one in (0, 1)
    for a, b in pairwise(points(flat)):
        assert a != b
        outgoing[a].append(b)
        incoming[b].append(a)
        if not one:
            outgoing[b].append(a)
            incoming[a].append(b)
places = {name: (x, z) for name, x, z in world["places"]}
start = places["Gulshan 1 Circle"]
reachable = traverse(outgoing, start) & traverse(incoming, start)
assert len(reachable) > 50000, len(reachable)
for name, (x, z) in places.items():
    assert (x, z) in reachable, name
required = {
    "Gulshan 1 Circle",
    "Banani Road 11",
    "Hatirjheel",
    "Tejgaon",
    "Dhanmondi",
    "Old Dhaka",
    "Jatiya Sangsad Bhaban",
    "Shaheed Minar",
    "Bashundhara City",
    "Shahjalal International Airport",
}
assert required <= set(places), required - set(places)
bridges = {"Modhubag Bridge", "Hatirjheel Gulshan link bridge", "Hatirjheel west bridge", "Hatirjheel Rampura bridge"}
assert bridges <= set(places), bridges - set(places)
# the core district is entered and left on the same graph as the region.
n, e, s, w = CORE
inner = {p for p in reachable if n <= p[0] <= s and e <= p[1] <= w}
assert len(inner) > 2000 and len(reachable - inner) > 20000
# no buildings inside the detailed district mesh.
for x, z, width, depth, height, angle in world["buildings"]:
    assert not (n <= x <= s and e <= z <= w)
    assert north <= x <= south and east <= z <= west
    assert 3 <= height <= 220 and width > 3 and depth > 3
assert len(world["buildings"]) > 20000
[airport] = world["airports"]
assert airport["id"] == "DAC"
assert tuple(airport["access"]) in reachable
for end, opposite, x1, z1, x2, z2, width in airport["runways"]:
    assert 2800 < dist((x1, z1), (x2, z2)) < 3600
    assert abs(int(opposite[:2]) - int(end[:2])) == 18
    assert 30 <= width <= 80
    # 14 faces south-east: x grows southward and z shrinks eastward.
    if end.startswith("14"):
        assert x2 > x1 and z2 < z1
assert dist(airport["access"], places["Shahjalal International Airport"]) < 1
tracks = [LineString(points(path)) for name, colour, path in world["transit"]]
assert tracks and len(world["stations"]) >= 10
for label, x, z in world["stations"]:
    assert any(track.dwithin(Point(x, z), 115) for track in tracks), label
for flat in world["elevated"]:
    points(flat)
dem = struct.unpack("<263169h", (root / "world.bin").read_bytes())
assert min(dem) == 0 and max(dem) == 0
with Image.open(root / "world.webp") as img:
    assert img.height == 4096
    assert abs(img.width / img.height - (west - east) / (south - north)) < 0.001
print(
    len(reachable),
    "round-trip nodes,",
    len(places),
    "connected destinations,",
    len(airport["runways"]),
    "DAC runway(s),",
    len(tracks),
    "transit lines and",
    len(world["buildings"]),
    "buildings passed",
)
