"""join measured heights from the cached open buildings grid to footprints.

the grid comes from heights.py: 2 m cells over the region in local metres south
(rows) and west (columns) of gulshan 1, heights in 0.5 m steps and building
presence in percent, 255 where the dataset has no value. it needs only numpy
and shapely, so the collectors can use it without the raster libraries.
"""

import os
from pathlib import Path

import numpy as np
import shapely as geo
from coordinates import BOUNDS

CELL = 2.0
GRID = (
    int((BOUNDS[2] - BOUNDS[0]) / CELL),
    int((BOUNDS[3] - BOUNDS[1]) / CELL),
)
# a footprint counts as measured when at least this share of its cells is
# confidently built and the dataset puts them above one storey.
PRESENT = 50
COVER = 0.3
LOWEST = 3.0
ATTRIBUTION = (
    "Building heights: Google Open Buildings 2.5D Temporal (2023), "
    "CC BY 4.0, https://sites.research.google/gr/open-buildings/temporal/"
)


class Heights:
    def __init__(self, path):
        data = np.load(path)
        self.heights = data["heights"]
        self.presence = data["presence"]
        assert tuple(data["bounds"]) == tuple(BOUNDS) and float(data["cell"]) == CELL
        self.north, self.east = BOUNDS[0], BOUNDS[1]

    def measure(self, shape):
        """the height of a footprint in local (south, west) metres, or None."""
        x0, z0, x1, z1 = shape.bounds
        r0 = max(0, int((x0 - self.north) / CELL))
        r1 = min(GRID[0], int(np.ceil((x1 - self.north) / CELL)))
        c0 = max(0, int((z0 - self.east) / CELL))
        c1 = min(GRID[1], int(np.ceil((z1 - self.east) / CELL)))
        if r1 <= r0 or c1 <= c0:
            return None
        rx = self.north + (np.arange(r0, r1) + 0.5) * CELL
        cz = self.east + (np.arange(c0, c1) + 0.5) * CELL
        gx, gz = np.meshgrid(rx, cz, indexing="ij")
        inside = geo.contains_xy(shape, gx, gz)
        if inside.sum() < 3:
            # small or thin outlines: the cells within a metre of the outline.
            inside = geo.dwithin(shape, geo.points(gx, gz), 1.0)
        h = self.heights[r0:r1, c0:c1][inside]
        p = self.presence[r0:r1, c0:c1][inside]
        if not h.size:
            return None
        ok = (h != 255) & (p != 255) & (p >= PRESENT)
        if ok.sum() < max(2, COVER * h.size):
            return None
        # the upper quartile of the 4 m-effective model, which blurs edges down.
        value = float(np.percentile(h[ok], 75)) / 2
        return round(value, 1) if value >= LOWEST else None


def load():
    """the cached grid named by DHAKA_HEIGHTS, or None when it is not set."""
    path = os.environ.get("DHAKA_HEIGHTS")
    if not path:
        return None
    if not Path(path).exists():
        raise FileNotFoundError(f"DHAKA_HEIGHTS={path} does not exist; run heights.py")
    return Heights(path)
