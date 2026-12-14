"""Derive the OSM facts the facade kit reads, for the whole district.

    osmium extract -b 90.398,23.765,90.438,23.808 bangladesh.osm.pbf -o district.osm.pbf
    osmium export district.osm.pbf -f geojsonseq -o district.geojsonseq
    python3 -I scene/dhaka/facade_tags.py scene/dhaka/dhaka.json district.geojsonseq scene/dhaka/facade-tags.json

Writes, for the district (the survey's bounds):
- buildings: survey id -> [building, levels, colour, use], matched by centroid to
  the survey outline (the extract carries no ids). Only outlines with something
  more than building=yes are kept.
- shops: [x, z] survey points (south, east) of every shop, amenity, office and
  craft node, which give the shop density of a street front.

Everything here is OpenStreetMap data (ODbL), credited with the survey.
"""

import json
import math
import sys

# the district survey: (south, east) min x, min z, max x, max z, read from its bounds.
AREA = [-2900, -1750, 1550, 1950]


def survey(lon, lat):
    return (23.7806 - lat) * 111100, (lon - 90.4168) * 101900


def inside(x, z, pad=0):
    return AREA[0] - pad <= x <= AREA[2] + pad and AREA[1] - pad <= z <= AREA[3] + pad


def centroid(ring):
    a = cx = cz = 0.0
    for (x0, z0), (x1, z1) in zip(ring, ring[1:] + ring[:1]):
        k = x0 * z1 - x1 * z0
        a += k
        cx += (x0 + x1) * k
        cz += (z0 + z1) * k
    if abs(a) < 1e-9:
        return sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    return cx / (3 * a), cz / (3 * a)


USE = {"amenity", "shop", "office", "religion", "tourism"}


def main(survey_path, extract_path, out_path):
    data = json.load(open(survey_path))
    AREA[:] = data["bounds"]
    cells = {}
    for b in data["buildings"]:
        if len(b["points"]) < 3:
            continue
        x, z = centroid(b["points"])
        if inside(x, z, 20):
            cells.setdefault((int(x // 20), int(z // 20)), []).append((x, z, b["id"]))

    tags, shops = {}, []
    for line in open(extract_path):
        line = line.strip().lstrip("\x1e")
        if not line:
            continue
        f = json.loads(line)
        p, g = f["properties"], f["geometry"]
        if g["type"] == "Point" and any(k in p for k in ("shop", "amenity", "office", "craft")):
            x, z = survey(*g["coordinates"])
            if inside(x, z):
                shops.append([round(x, 1), round(z, 1)])
            continue
        if "building" not in p or g["type"] != "MultiPolygon":
            continue
        kind = p["building"]
        levels = p.get("building:levels")
        colour = p.get("building:colour")
        use = next((f"{k}={p[k]}" for k in ("amenity", "shop", "office", "religion", "tourism") if k in p), None)
        if kind == "yes" and not (levels or colour or use):
            continue
        ring = [survey(lon, lat) for lon, lat in g["coordinates"][0][0][:-1]]
        x, z = centroid(ring)
        if not inside(x, z):
            continue
        best, gap = None, 4.0
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for u, v, key in cells.get((int(x // 20) + i, int(z // 20) + j), []):
                    d = math.hypot(u - x, v - z)
                    if d < gap:
                        best, gap = key, d
        if best is None:
            continue
        try:
            levels = float(str(levels).split(";")[0]) if levels else None
        except ValueError:
            levels = None
        tags[str(best)] = [kind, levels, colour, use]
    shops.sort()
    out = {
        "about": "OpenStreetMap building tags and shop, amenity, office and craft points in the Dhaka district survey (ODbL). Survey metres, (south, east).",
        "buildings": tags,
        "shops": shops,
    }
    with open(out_path, "w") as fh:
        json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
    print(f"{len(tags)} tagged outlines, {len(shops)} shop points")


if __name__ == "__main__":
    main(*sys.argv[1:4])
