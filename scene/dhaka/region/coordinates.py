"""local metres south and west of gulshan 1, shared with the detailed dhaka mesh."""

LAT, LON = 23.7806, 90.4168
SOUTH, EAST = 111100, 101900
# north, east, south, west. uttara and the airport to the north, the buriganga
# and keraniganj to the south, the balu river east and the turag west.
BOUNDS = (-12500, -9500, 11500, 10500)
# the detailed district mesh. regional buildings stay outside it.
CORE = (-2900, -1950, 1550, 1750)


def local(lat, lon):
    return round((LAT - lat) * SOUTH, 1), round((LON - lon) * EAST, 1)


def degrees(x, z):
    return LAT - x / SOUTH, LON - z / EAST
