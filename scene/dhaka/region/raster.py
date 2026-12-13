# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=11,<13", "numpy>=2,<3", "scipy>=1.15"]
# ///
"""paint an original top-down map texture for dhaka and a flat elevation grid.

no imagery is sampled. the texture is drawn from the cached openstreetmap land
use, water, building and road geometry with a procedural ground pattern.

usage: uv run scene/dhaka/region/raster.py CACHE
"""

import gzip
import json
import sys
import zlib
from pathlib import Path

import numpy as np
from coordinates import BOUNDS
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

OUTPUT = Path(__file__).parent
NORTH, EAST, SOUTH, WEST = BOUNDS
HEIGHT = 4096
WIDTH = round(HEIGHT * (WEST - EAST) / (SOUTH - NORTH))
PX = (SOUTH - NORTH) / HEIGHT

GROUND = (128, 136, 98)
WATER = (52, 92, 104)
FILLS = {
    "residential": (150, 142, 124),
    "commercial": (152, 138, 122),
    "retail": (156, 138, 120),
    "industrial": (138, 132, 126),
    "railway": (128, 120, 112),
    "military": (122, 128, 104),
    "construction": (168, 152, 120),
    "brownfield": (164, 150, 118),
    "farmland": (118, 140, 84),
    "meadow": (112, 142, 86),
    "grass": (106, 140, 82),
    "village_green": (106, 140, 82),
    "orchard": (90, 122, 70),
    "forest": (72, 104, 62),
    "wood": (72, 104, 62),
    "scrub": (98, 120, 76),
    "wetland": (92, 118, 96),
    "sand": (186, 172, 136),
    "cemetery": (104, 124, 90),
    "park": (88, 128, 74),
    "garden": (94, 130, 78),
    "pitch": (96, 140, 82),
    "stadium": (128, 128, 118),
    "golf_course": (98, 140, 84),
    "aerodrome": (146, 150, 132),
    "apron": (132, 132, 128),
    "university": (146, 136, 120),
    "school": (146, 136, 120),
    "hospital": (150, 140, 128),
}
ROADS = {
    "motorway": (8, (206, 170, 92)),
    "trunk": (7, (200, 176, 112)),
    "primary": (6, (196, 188, 160)),
    "secondary": (5, (186, 180, 160)),
}


def project(points):
    # north-up: x (south) maps to rows, z (west) maps right to left.
    pts = np.asarray(points, dtype=float)
    return list(zip((WEST - pts[:, 1]) / PX, (pts[:, 0] - NORTH) / PX))


def ground():
    # low frequency mottling, like river plain soil between built blocks.
    rng = np.random.default_rng(23780)
    noise = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    for size, weight in ((256, 0.55), (64, 0.3), (12, 0.15)):
        small = rng.random((HEIGHT // size + 2, WIDTH // size + 2)).astype(np.float32)
        noise += weight * ndimage.zoom(small, size, order=3)[:HEIGHT, :WIDTH]
    base = np.array(GROUND, dtype=np.float32)
    shade = (noise - 0.5) * np.array([26, 30, 18], dtype=np.float32)[:, None, None]
    return np.clip(base[:, None, None] + shade, 0, 255).astype(np.uint8).transpose(1, 2, 0)


def fill_kind(tags):
    for key in ("aeroway", "leisure", "landuse", "natural", "amenity"):
        if tags.get(key) in FILLS:
            return tags[key]
    return None


def is_water(tags):
    return (
        tags.get("natural") == "water"
        or tags.get("waterway") in ("riverbank", "dock", "canal")
        or tags.get("landuse") in ("reservoir", "basin")
        or tags.get("water") is not None
    )


def tint(colour, seed, spread):
    shift = (zlib.crc32(seed.encode()) % (2 * spread + 1)) - spread
    return tuple(max(0, min(255, c + shift)) for c in colour)


def paint(cache):
    image = Image.fromarray(ground())
    draw = ImageDraw.Draw(image)
    water, fills, roofs, rivers, rails, strips = [], [], [], [], [], []
    for line in (cache / "features.jsonl").open():
        kind, oid, tags, data = json.loads(line)
        if kind == "a":
            if is_water(tags):
                water.append(data)
            elif "building" in tags:
                if oid in ("w24448328", "w24448713"):
                    continue  # drawn by the landmark models
                roofs.append((str(oid), data))
            elif (f := fill_kind(tags)) is not None:
                fills.append((f, str(oid), data))
        elif kind == "w":
            if tags.get("waterway") in ("river", "canal", "stream", "drain"):
                default = {"river": 40, "canal": 10}.get(tags["waterway"], 4)
                rivers.append((default, data))
            elif tags.get("railway") in ("rail", "subway", "light_rail"):
                rails.append(data)
            elif tags.get("aeroway") in ("runway", "taxiway"):
                strips.append((60 if tags["aeroway"] == "runway" else 22, data))
    # big parcels first so smaller parks and plazas sit on top.
    fills.sort(key=lambda f: -len(f[2][0][0]))
    for name, oid, polys in fills:
        colour = tint(FILLS[name], oid, 5)
        for rings in polys:
            draw.polygon(project(rings[0]), fill=colour)
            for hole in rings[1:]:
                draw.polygon(project(hole), fill=GROUND)
    for polys in water:
        for rings in polys:
            if len(rings[0]) > 2:
                draw.polygon(project(rings[0]), fill=WATER)
    for width, pts in rivers:
        draw.line(project(pts), fill=WATER, width=max(1, round(width / PX)))
    # islands and holes inside rivers, drawn after the water itself.
    for polys in water:
        for rings in polys:
            for hole in rings[1:]:
                draw.polygon(project(hole), fill=FILLS["meadow"])
    for width, pts in strips:
        draw.line(project(pts), fill=(84, 86, 88), width=max(2, round(width / PX)))
    roads = json.loads(gzip.decompress((OUTPUT / "world.json.gz").read_bytes()))
    minor = (112, 108, 102)
    for name, width, layer, one, path in roads["roads"]:
        pts = list(zip(path[::2], path[1::2]))
        draw.line(project(pts), fill=minor, width=max(1, round(width / PX)))
    for oid, polys in roofs:
        colour = tint((174, 164, 150), oid, 18)
        for rings in polys:
            if len(rings[0]) > 3:
                draw.polygon(project(rings[0]), fill=colour)
    for name, width, layer, one, path in roads["roads"]:
        if width < 10:
            continue
        pts = list(zip(path[::2], path[1::2]))
        colour = (206, 176, 108) if layer == 1 else (192, 186, 166)
        draw.line(project(pts), fill=colour, width=max(2, round(width / PX)))
    for pts in rails:
        draw.line(project(pts), fill=(92, 84, 80), width=2)
    for _, _, path in roads["transit"]:
        pts = list(zip(path[::2], path[1::2]))
        draw.line(project(pts), fill=(40, 120, 84), width=3)
    for site in roads["airports"]:
        for _, _, x, z, u, v, width in site["runways"]:
            draw.line(project([(x, z), (u, v)]), fill=(70, 72, 76), width=round(width / PX))
    return image.filter(ImageFilter.SMOOTH)


def build(cache):
    assert WIDTH <= 4096
    paint(cache).save(OUTPUT / "world.webp", quality=82, method=6)
    # the river plain varies by a few metres. keep the grid flat so the
    # district, bridges and airfield share one datum.
    np.zeros((513, 513), dtype="<i2").tofile(OUTPUT / "world.bin")
    print("texture", WIDTH, "x", HEIGHT, "at", round(PX, 2), "m per pixel")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
