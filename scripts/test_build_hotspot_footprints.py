#!/usr/bin/env python3
"""Unit tests for the outline geometry in scripts/build_hotspot_footprints.py on small masks. Needs numpy and scipy."""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hotspot_footprints as b  # noqa: E402
import depthgrid as dg  # noqa: E402

R = b.RES  # metres; one cell is R x R


def signed(ring):
    """Twice the signed area of a lattice ring, in cells: positive counter-clockwise in (x, y)."""
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def grid(mask):
    """A mask on a grid whose north-west corner sits in Puget Sound."""
    return dg.Grid(np.full(mask.shape, 60, "float32"), 537000.0, 5316000.0, R), mask


class Rings(unittest.TestCase):
    def test_cell_pair_and_l(self):
        one = np.zeros((5, 5), bool)
        one[2, 2] = True
        self.assertEqual([len(r) for r in b.rings(one)], [4])
        self.assertEqual(signed(b.rings(one)[0]), 1)
        pair = one.copy()
        pair[2, 3] = True
        self.assertEqual(signed(b.rings(pair)[0]), 2)
        ell = np.zeros((5, 5), bool)
        ell[1:3, 1:3] = True
        ell[1, 2] = False
        self.assertEqual(signed(b.rings(ell)[0]), 3)

    def test_pieces_touching_at_a_corner_stay_apart(self):
        diag = np.zeros((5, 5), bool)
        diag[1, 1] = diag[2, 2] = True
        self.assertEqual([signed(r) for r in b.rings(diag)], [1, 1])

    def test_bulls_eye_of_five_rings(self):
        bull = np.zeros((30, 30), bool)
        bull[5:25, 5:25] = True
        bull[7:23, 7:23] = False
        bull[9:21, 9:21] = True
        bull[11:19, 11:19] = False
        bull[13:17, 13:17] = True
        self.assertEqual(sorted(signed(r) for r in b.rings(bull)), [-256, -64, 16, 144, 400])


class Simplify(unittest.TestCase):
    def test_a_square_keeps_its_corners_and_closes(self):
        square = [(0.0, 0.0), (8.0, 0.0), (8.0, 8.0), (0.0, 8.0)]
        self.assertEqual(b.simplify(square, 5.0), [list(p) for p in square] + [[0.0, 0.0]])

    def test_a_staircase_becomes_one_straight_edge(self):
        stair = [(0.0, 0.0)]
        for i in range(100):
            stair += [(8.0 * i + 8, 8.0 * i), (8.0 * i + 8, 8.0 * i + 8)]
        stair += [(0.0, 800.0)]
        flat = b.simplify(stair, 8.0)
        self.assertEqual(len(flat), 4)
        self.assertEqual(flat[0], flat[-1])
        self.assertIn([800.0, 800.0], flat)


class OnePiece(unittest.TestCase):
    def setUp(self):
        self.bank = np.zeros((40, 40), bool)
        self.bank[10:30, 10:30] = True
        self.bank[12:14, 12:14] = False  # a small pocket

    def test_a_pocket_is_filled_and_the_piece_kept_whole(self):
        self.assertTrue(b.fill_pockets(self.bank)[12:14, 12:14].all())
        piece, dropped = b.one_piece(self.bank, (15, 15))
        self.assertEqual((int(piece.sum()), dropped), (396, 0))

    def test_another_patch_is_dropped_and_counted(self):
        two = self.bank.copy()
        two[1:9, 12:32] = True
        piece, dropped = b.one_piece(two, (15, 15))
        self.assertEqual((int(piece.sum()), dropped), (396, 1))

    def test_a_neck_is_cut_only_when_asked(self):
        neck = np.zeros((40, 40), bool)
        neck[5:20, 5:20] = True
        neck[5:6, 20:30] = True  # an 8 m bridge
        neck[5:20, 30:36] = True
        self.assertEqual(int(b.one_piece(neck, (10, 10))[0].sum()), int(neck.sum()))
        cut = int(b.one_piece(neck, (10, 10), 20.0)[0].sum())
        self.assertTrue(60 < cut < 225, cut)  # the far blob is gone, the near one stands, eroded by the cut

    def test_a_point_off_the_ground_fails(self):
        with self.assertRaises(ValueError):
            b.one_piece(self.bank, (2, 2))


class Polygon(unittest.TestCase):
    def test_a_bank_with_a_pocket_and_its_guide_point(self):
        bank = np.zeros((40, 40), bool)
        bank[10:30, 10:30] = True
        bank[12:14, 12:14] = False
        g, bank = grid(bank)
        lon, lat = (float(v) for v in dg.utm2ll(537132.0, 5316000.0 - 132.0))  # the centre of cell (16, 16)
        gj = b.polygon(bank, g, [(lon, lat)])
        self.assertEqual((gj["type"], len(gj["coordinates"]), len(gj["coordinates"][0])), ("Polygon", 2, 5))
        self.assertTrue(b.inside(gj["coordinates"], lon, lat))
        far = dg.utm2ll(537000.0, 5316000.0 - 316.0)
        self.assertFalse(b.inside(gj["coordinates"], float(far[0]), float(far[1])))

    def test_a_guide_point_the_line_cuts_off_gets_its_cells_back(self):
        g, bank = grid(np.zeros((20, 20), bool))
        bank[5:15, 5:15] = True
        edge = dg.utm2ll(537000.0 + 10.5 * R, 5316000.0 - 15.5 * R)  # the centre of cell (15, 10): one cell off the bank
        gj = b.polygon(bank, g, [(float(edge[0]), float(edge[1]))])
        self.assertTrue(b.inside(gj["coordinates"], float(edge[0]), float(edge[1])))
        self.assertTrue(bank[15, 10])
        self.assertEqual(gj["type"], "Polygon")
        self.assertTrue(0.0064 < b.area_km2([gj["coordinates"]]) < 0.0068, b.area_km2([gj["coordinates"]]))  # 100 cells, and the three that came back

    def test_a_point_far_off_the_ground_is_refused(self):
        g, bank = grid(np.zeros((20, 20), bool))
        bank[5:15, 5:15] = True
        far = dg.utm2ll(537000.0 + 19.5 * R, 5316000.0 - 0.5 * R)  # the centre of cell (0, 19)
        with self.assertRaises(ValueError):
            b.polygon(bank, g, [(float(far[0]), float(far[1]))])


if __name__ == "__main__":
    unittest.main()
