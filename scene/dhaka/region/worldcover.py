# /// script
# requires-python = ">=3.12"
# dependencies = ["rasterio==1.4.3", "numpy>=2,<3"]
# ///
"""crop esa worldcover 2021 (10 m, cc by 4.0) to the dhaka district.

usage: uv run scene/dhaka/region/worldcover.py CACHE

reads the public cloud-optimised tile N21E090 by window (no account or key)
and writes CACHE/worldcover.npz: land cover classes on a 10 m grid in survey
metres (rows south, columns east of gulshan 1) over collect.py's extent. the
collector embeds the tree-cover class as the survey's `treeCover` mask.
"""

import os
import sys
from pathlib import Path

import numpy as np

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
import rasterio  # noqa: E402
from rasterio.windows import from_bounds  # noqa: E402

URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N21E090_Map.tif"
ORIGIN = (23.7806, 90.4168)
SOUTH, EAST = 111100, 101900
# collect.py's EXTENT in survey metres (south, east): north, west, south, east.
EXTENT = (-3300, -2150, 1950, 2350)
CELL = 10


def fetch(cache):
    north, west, south, east = EXTENT
    rows, cols = (south - north) // CELL, (east - west) // CELL
    xs = north + (np.arange(rows) + 0.5) * CELL
    ys = west + (np.arange(cols) + 0.5) * CELL
    lat = ORIGIN[0] - xs / SOUTH
    lon = ORIGIN[1] + ys / EAST
    with rasterio.open("/vsicurl/" + URL) as src:
        window = from_bounds(lon.min() - 0.001, lat.min() - 0.001, lon.max() + 0.001, lat.max() + 0.001, src.transform)
        window = window.round_offsets().round_lengths()
        data = src.read(1, window=window)
        transform = src.window_transform(window)
    inv = ~transform
    c, r = inv * (lon[None, :].repeat(rows, 0), lat[:, None].repeat(cols, 1))
    grid = data[np.floor(r).astype(int).clip(0, data.shape[0] - 1), np.floor(c).astype(int).clip(0, data.shape[1] - 1)]
    out = Path(cache) / "worldcover.npz"
    np.savez_compressed(out, classes=grid.astype(np.uint8), extent=np.array(EXTENT), cell=CELL)
    values, counts = np.unique(grid, return_counts=True)
    print(out, grid.shape, dict(zip(values.tolist(), (counts / grid.size).round(3).tolist())), flush=True)


if __name__ == "__main__":
    fetch(sys.argv[1])
