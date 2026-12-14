"""Typology report for the facade kit without a district build.

    uv run --no-project --with shapely==2.2.0 python -I scene/dhaka/facade_report.py [out.json]

Builds a stand-in city from dhaka.json (raw outlines, roads buffered to their
widths) and runs facades.plan() over the district: counts per typology and
special facades, faces and sign bands. With an
output path it also writes the deck records, as the build does.
"""

import json
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import facades  # noqa: E402
from shapely import LineString, Point, Polygon, box, prepare, union_all  # noqa: E402


class City:
    pass


def stand_in():
    data = json.loads((HERE / "dhaka.json").read_text())
    city = City()
    city.data = data
    city.area = box(*data["bounds"])
    window = city.area.buffer(150)
    city.roads = []
    for r in data["roads"]:
        line = LineString(r["points"])
        if line.length > 1 and window.intersects(line):
            city.roads.append((r["name"], r["width"], r["one"], line))
    city.roadway = union_all([line.buffer(w / 2, quad_segs=2) for _, w, _, line in city.roads])
    clearance = city.roadway.buffer(1.2)
    prepare(clearance)
    city.buildings = []
    for b in data["buildings"]:
        if len(b["points"]) < 3:
            continue
        shape = Polygon(b["points"]).buffer(0)
        if shape.is_empty or not window.intersects(shape) or shape.area < 15:
            continue
        if clearance.intersects(shape):
            shape = shape.difference(clearance)
        for piece in getattr(shape, "geoms", [shape]):
            if isinstance(piece, Polygon) and piece.area > 14:
                city.buildings.append((piece.simplify(0.28), b["height"], b["id"]))
    structures = union_all([s for s, _, _ in city.buildings])
    for shape in (city.roadway, structures):
        prepare(shape)

    def clear(p, radius):
        probe = Point(p)
        return city.area.contains(probe) and not any(s.dwithin(probe, radius) for s in (city.roadway, structures))

    city.clear = clear
    city.local = lambda p: [round(p[0], 2), round(-p[1], 2)]
    return city


def main(out=None):
    city = stand_in()
    kit = facades.plan(city)
    counts = Counter(f.typology for f in kit)
    sources = Counter(f.source for f in kit)
    print(f"{len(kit)} buildings in the district; {dict(sources)}")
    for t in facades.TYPES:
        print(f"  {t:22s} {counts[t]:6d}")
    special = Counter(bit for f in kit for bit in range(7) if f.special & (1 << bit))
    print("special:", {name: special[i] for i, name in enumerate(("led", "fins", "bronze", "clad", "frame", "canopy", "screen"))})
    faces = sum(len(f.faces) for f in kit)
    street = sum(1 for f in kit for face in f.faces if face[5])
    bands = sum(len(facades.sign_bands(f)) for f in kit)
    print(f"{faces} faces, {street} on a street, {bands} sign bands")
    if out:
        print(facades.write(out, kit, city.local))


if __name__ == "__main__":
    main(*sys.argv[1:])
