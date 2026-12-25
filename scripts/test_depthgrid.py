#!/usr/bin/env python3
"""Unit tests for scripts/depthgrid.py (BlueTopo tile reader, 8 m grid, UTM, slope). Needs numpy and scipy."""
import os
import struct
import sys
import tempfile
import unittest
import zlib

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import depthgrid as dg  # noqa: E402

PAD = bytes([0])


def write_tile(path, arr, x0, y0, px=4, nodata="110", tile=256, compression=8, epsg=26910):
    """A BlueTopo-shaped GeoTIFF: little-endian, deflate, chunky float32 x 3 bands, tiled, UTM 10N.
    Layout: header | one directory | tile data | the values too long for a directory entry."""
    h, w, _ = arr.shape
    blocks = []
    for tr in range(-(-h // tile)):  # every tile is full size, as in a real TIFF: what lies past the image is zero-filled
        for tc in range(-(-w // tile)):
            full = np.zeros((tile, tile, 3), "float32")
            part = arr[tr * tile:(tr + 1) * tile, tc * tile:(tc + 1) * tile]
            full[:part.shape[0], :part.shape[1]] = part
            blocks.append(zlib.compress(full.astype("<f4").tobytes()))
    # tag -> (type, count, value); a value of at most four bytes sits in its entry, longer ones follow the tiles
    tags = {
        256: (3, 1, struct.pack("<H", w)), 257: (3, 1, struct.pack("<H", h)), 258: (3, 3, struct.pack("<3H", 32, 32, 32)),
        259: (3, 1, struct.pack("<H", compression)), 262: (3, 1, struct.pack("<H", 1)), 277: (3, 1, struct.pack("<H", 3)),
        284: (3, 1, struct.pack("<H", 1)), 317: (3, 1, struct.pack("<H", 1)), 322: (3, 1, struct.pack("<H", tile)),
        323: (3, 1, struct.pack("<H", tile)), 324: (4, len(blocks), b""), 325: (4, len(blocks), b""),
        338: (3, 2, struct.pack("<2H", 0, 0)), 339: (3, 3, struct.pack("<3H", 3, 3, 3)),
        33550: (12, 3, struct.pack("<3d", px, px, 0)), 33922: (12, 6, struct.pack("<6d", 0, 0, 0, x0, y0, 0)),
        34735: (3, 24, struct.pack("<24H", 1, 1, 0, 5, 1024, 0, 1, 1, 1025, 0, 1, 1, 1026, 0, 1, 4326, 3072, 0, 1, epsg, 4096, 0, 1, 5703)),
        42113: (2, len(nodata) + 1, (nodata + chr(0)).encode()),
    }
    base = 8 + 2 + len(tags) * 12 + 4  # header, entry count, the entries, next-directory pointer
    start = base + sum(len(b) for b in blocks)
    offs = [(base + sum(len(b) for b in blocks[:i]), len(b)) for i, b in enumerate(blocks)]
    tags[324] = (4, len(blocks), struct.pack("<%dI" % len(blocks), *[o for o, _ in offs]))
    tags[325] = (4, len(blocks), struct.pack("<%dI" % len(blocks), *[n for _, n in offs]))
    at, long_tags = {}, [t for t in sorted(tags) if len(tags[t][2]) > 4]
    for i, tag in enumerate(long_tags):
        at[tag] = start + sum(len(tags[t][2]) for t in long_tags[:i])
    entries = b"".join(struct.pack("<HHI", tag, typ, cnt) + (v.ljust(4, PAD) if len(v) <= 4 else struct.pack("<I", at[tag]))
                       for tag, (typ, cnt, v) in sorted(tags.items()))
    with open(path, "wb") as fh:
        fh.write(b"II" + struct.pack("<HI", 42, 8) + struct.pack("<H", len(tags)) + entries + struct.pack("<I", 0)
                 + b"".join(blocks) + b"".join(tags[t][2] for t in long_tags))


def fixture(path, **kw):
    """300 x 600 px (two tile rows, three tile columns); elevation = -row - col / 100; uncertainty 1, nodata 110."""
    r, c = np.mgrid[0:300, 0:600]
    z = (-r - c / 100).astype("float32")
    u = np.full(z.shape, 1, "float32")
    z[::37, ::53] = u[::37, ::53] = 110  # nodata is written into every band, as BlueTopo does
    write_tile(path, np.stack([z, u, u], -1), 516702.0, 5333050.0, **kw)
    return z, u


class TestDepthGrid(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "BlueTopo_TEST_20260101.tiff")
        self.z, self.u = fixture(self.path)

    def test_read_tile_gives_the_cells_of_the_window_with_nodata_out(self):
        x0, y0 = 516702 + 4 * 106, 5333050 - 4 * 259  # 106 cells in from the west, 259 down from the north: a nodata cell
        z, u, ox, oy = dg.read_tile(self.path, x0, y0 - 4 * 10, x0 + 4 * 40, y0)
        self.assertEqual(z.shape, (10, 40))
        self.assertEqual((ox, oy), (x0, y0))
        np.testing.assert_allclose(z[3, 4], self.z[262, 110])
        self.assertTrue(np.isnan(u[0, 0]) and np.isnan(z[0, 0]))  # a nodata cell is NaN in both bands
        self.assertIsNone(dg.read_tile(self.path, 0, 0, 1000, 1000))  # a window that misses the tile

    def test_other_layouts_are_refused(self):
        for kw in ({"compression": 5}, {"epsg": 26918}):
            p = os.path.join(self.tmp.name, "other_%s_%s.tiff" % (kw.get("compression"), kw.get("epsg")))
            fixture(p, **kw)
            with self.assertRaisesRegex(ValueError, "not a plain deflate"):
                dg.read_tile(p, 516702, 5330000, 517000, 5333050)

    def test_assemble_means_the_four_metre_cells_and_converts_to_feet_below_mllw(self):
        old, dg.sep_m = dg.sep_m, lambda lon, lat: 0.1
        try:
            z4 = np.full((4, 4), -30.0, "float32")
            z4[1, 1] = np.nan          # one missing 4 m cell: its 8 m cell is the mean of the other three
            u4 = np.full((4, 4), 1.0, "float32")
            u4[2:4, 2:4] = 11.0        # one 8 m cell is too uncertain to use
            g = dg.assemble(z4, u4, 0, 0, 8)
            d = -(-30.0 + 0.1) * dg.M2FT  # 30 m below NAVD88, MLLW 0.1 m lower: 29.9 m of water
            np.testing.assert_allclose(g.depth, [[d, d], [d, np.nan]], rtol=1e-6)
            self.assertEqual((g.x0, g.y0, g.res), (0, 0, 8))
        finally:
            dg.sep_m = old

    def test_utm_matches_a_reference_point_and_round_trips(self):
        self.assertAlmostEqual(float(dg.ll2utm(-123.0, 48.0)[0]), 500000.0, delta=0.01)  # the central meridian
        x, y = dg.ll2utm(-122.5, 48.0)                                               # half a degree east of it
        self.assertAlmostEqual(float(x), 537297.7, delta=5)
        self.assertAlmostEqual(float(y), 5316421.2, delta=5)                        # meridian arc 5,318,427 m, times k0
        lon, lat = dg.utm2ll(*dg.ll2utm([-122.411, -122.7], [47.9, 48.2]))
        np.testing.assert_allclose(lon, [-122.411, -122.7], atol=1e-8)
        np.testing.assert_allclose(lat, [47.9, 48.2], atol=1e-8)

    def test_grid_cell_lonlat_and_slope(self):
        g = dg.Grid(np.full((5, 5), 100, "float32"), 0, 0, 8)
        r, c = g.cell(*dg.utm2ll(12.0, -20.0))  # 12 m east and 20 m south of the north-west corner: the centre of cell (2, 1)
        self.assertAlmostEqual(r, 2.5, delta=1e-3)
        self.assertAlmostEqual(c, 1.5, delta=1e-3)
        self.assertAlmostEqual(float(dg.ll2utm(*g.lonlat(2, 1))[0]), 12.0, delta=0.001)
        a = (np.arange(12)[None, :] * 1.0 + np.zeros((12, 1))).astype("float32")  # 1 ft deeper per 8 m cell, eastward
        self.assertAlmostEqual(float(dg.Grid(a, 0, 0).slope()[6, 6]), dg.NMM / 8, delta=0.5)  # feet per nautical mile, well inside the grid
        self.assertAlmostEqual(float(dg.box_mean(np.array([[1, np.nan, 5]], "float32"), 3)[0, 1]), 3.0, places=5)

    def test_window_keeps_a_value_where_the_later_tile_is_empty(self):
        # two tiles overlapping by twenty cells, each with an empty two-cell border as BlueTopo's tiles have
        def tile(z):
            a = np.full((300, 600, 3), z, "float32")
            a[..., 1:] = 1.0
            for edge in (a[:2], a[-2:], a[:, :2], a[:, -2:]):  # nodata, in every band
                edge[...] = 110
            return a

        def box(x0, y0):  # W, S, E, N of a 600 x 300 px tile, rounded to 0.001 degree like the real index
            return tuple(round(float(v), 3) for v in (*dg.utm2ll(x0, y0 - 1200)[:1], dg.utm2ll(x0, y0 - 1200)[1], dg.utm2ll(x0 + 2400, y0)[0], dg.utm2ll(x0, y0)[1]))

        old_work, old_sep, dg.WORK, dg.sep_m = dg.WORK, dg.sep_m, self.tmp.name, (lambda lon, lat: 0.1)
        try:
            idx, folder = {}, os.path.join(self.tmp.name, "bluetopo")  # where window() caches its tiles
            os.makedirs(folder)
            for name, x0, z in (("L", 536000.0, -20.0), ("R", 538320.0, -40.0)):
                write_tile(os.path.join(folder, f"BlueTopo_TEST{name}_20260101.tiff"), tile(z), x0, 5316104.0)
                idx[name] = ("https://example.invalid/BlueTopo_TEST%s_20260101.tiff" % name,) + box(x0, 5316104.0)
            g = dg.window(*dg.utm2ll(538360.0, 5315500.0), 0.08, idx=idx)
        finally:
            dg.WORK, dg.sep_m = old_work, old_sep
        at = lambda x: float(g.depth[int(g.cell(*dg.utm2ll(x, 5315500.0))[0]), int(g.cell(*dg.utm2ll(x, 5315500.0))[1])])
        self.assertTrue(np.isfinite(g.depth).all())
        self.assertAlmostEqual(at(538324), 19.9 * dg.M2FT, places=3)  # the later tile is empty here: the first tile's value stays
        self.assertAlmostEqual(at(538396), 39.9 * dg.M2FT, places=3)  # the first tile is empty here: the later tile fills it in


if __name__ == "__main__":
    unittest.main()
