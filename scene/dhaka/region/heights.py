# /// script
# requires-python = ">=3.12"
# dependencies = ["rasterio==1.4.3", "pyproj==3.7.1", "numpy>=2,<3", "shapely==2.2.0"]
# ///
"""fetch measured building heights for the dhaka pack into a local grid.

usage: uv run scene/dhaka/region/heights.py CACHE

reads the google open buildings 2.5d temporal dataset (2023 epoch, cc by 4.0
or odbl 1.0) straight from its public cloud-optimised geotiffs, at the 2 m
overview, and writes CACHE/heights-2023.npz: a 2 m grid over the region in
local metres south (rows) and west (columns) of gulshan 1. no account or key
is needed. the grid stays in the cache; only per-building heights joined to
openstreetmap footprints are committed (see heightgrid.py).
"""

import json
import os
import sys
import time
import urllib.request
from pathlib import Path

import numpy as np
from coordinates import BOUNDS, degrees
from heightgrid import CELL, GRID

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("GDAL_HTTP_MULTIRANGE", "YES")
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "6")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "2")
os.environ.setdefault("VSI_CACHE", "TRUE")

import rasterio  # noqa: E402
from pyproj import Transformer  # noqa: E402
from rasterio.windows import Window  # noqa: E402

BUCKET = "https://storage.googleapis.com/open-buildings-temporal-data/v1"
# the s2 level-2 cell over dhaka, in utm 46n, for the 2023 inference.
MANIFEST = BUCKET + "/manifests/37_EPSG_32646_2023_06_30.json"
# read the 2 m overview of the 0.5 m rasters; the effective resolution is 4 m.
SCALE = 2.0


def overview(url, width):
    """the overview level whose width matches; these files list them smallest first."""
    with rasterio.open(url) as src:
        factors = src.overviews(1)
    for level, factor in enumerate(factors):
        if src.width // factor == width:
            return level
    raise ValueError(f"no {width} px overview in {url}: {factors}")


def manifest():
    with urllib.request.urlopen(MANIFEST, timeout=60) as response:
        data = json.load(response)
    prefix = data["uriPrefix"].replace("gs://open-buildings-temporal-data/v1", BUCKET)
    for tileset in data["tilesets"]:
        assert tileset["crs"] == "EPSG:32646", tileset["crs"]
        for source in tileset["sources"]:
            a, d = source["affineTransform"], source["dimensions"]
            yield (
                prefix + source["uris"][0],
                a["translateX"],
                a["translateY"],
                a["translateX"] + a["scaleX"] * d["width"],
                a["translateY"] + a["scaleY"] * d["height"],
            )


def fetch(cache):
    north, east, south, west = BOUNDS
    rows, cols = GRID
    xs = north + (np.arange(rows) + 0.5) * CELL
    zs = east + (np.arange(cols) + 0.5) * CELL
    utm = Transformer.from_crs(4326, 32646, always_xy=True)
    # the grid's utm extent, from its edges.
    edge_x = np.concatenate([xs, xs, np.full(cols, xs[0]), np.full(cols, xs[-1])])
    edge_z = np.concatenate([np.full(rows, zs[0]), np.full(rows, zs[-1]), zs, zs])
    lat, lon = degrees(edge_x, edge_z)
    ex, ny = utm.transform(lon, lat)
    box = (ex.min() - 20, ny.min() - 20, ex.max() + 20, ny.max() + 20)
    tiles = []
    for url, x0, y0, x1, y1 in manifest():
        if x1 < box[0] or x0 > box[2] or y0 < box[1] or y1 > box[3]:
            continue
        # clip the tile to the grid's extent in overview pixels.
        c0 = max(0, int((box[0] - x0) / SCALE))
        c1 = min(int((x1 - x0) / SCALE), int(np.ceil((box[2] - x0) / SCALE)))
        r0 = max(0, int((y0 - box[3]) / SCALE))
        r1 = min(int((y0 - y1) / SCALE), int(np.ceil((y0 - box[1]) / SCALE)))
        if c1 <= c0 or r1 <= r0:
            continue
        start = time.time()
        level = overview("/vsicurl/" + url, round((x1 - x0) / SCALE))
        with rasterio.open("/vsicurl/" + url, overview_level=level) as src:
            # rasterio keeps the base transform for an overview; check the size.
            assert abs((x1 - x0) / src.width - SCALE) < 1e-6, src.width
            window = Window(c0, r0, c1 - c0, r1 - r0)
            height = src.read(2, window=window)
            presence = src.read(3, window=window)
        # 0.5 m steps and percent confidence; 255 marks missing data.
        h = np.where(height < 0, 255, np.clip(np.rint(height * 2), 0, 254)).astype(np.uint8)
        p = np.where(presence < 0, 255, np.clip(np.rint(presence * 100), 0, 100)).astype(np.uint8)
        tiles.append((x0 + c0 * SCALE, y0 - r0 * SCALE, h, p))
        print(f"{url.rsplit('/', 1)[1]}: {h.shape} in {time.time() - start:.0f} s", flush=True)
    heights = np.full(GRID, 255, np.uint8)
    presence = np.full(GRID, 255, np.uint8)
    for i in range(0, rows, 400):
        gx, gz = np.meshgrid(xs[i : i + 400], zs, indexing="ij")
        lat, lon = degrees(gx, gz)
        e, n = utm.transform(lon, lat)
        for left, top, h, p in tiles:
            c = np.floor((e - left) / SCALE).astype(np.int64)
            r = np.floor((top - n) / SCALE).astype(np.int64)
            ok = (c >= 0) & (r >= 0) & (c < h.shape[1]) & (r < h.shape[0])
            heights[i : i + 400][ok] = h[r[ok], c[ok]]
            presence[i : i + 400][ok] = p[r[ok], c[ok]]
    out = Path(cache) / "heights-2023.npz"
    np.savez_compressed(out, heights=heights, presence=presence, bounds=np.array(BOUNDS), cell=CELL)
    built = (presence != 255) & (presence >= 50)
    print(f"{out}: {heights.shape}, {built.mean():.1%} of cells built", flush=True)


if __name__ == "__main__":
    fetch(sys.argv[1])
