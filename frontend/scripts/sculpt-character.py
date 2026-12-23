"""Sculpt the character of the Progress page: writes src/character/body.bin.

    python frontend/scripts/sculpt-character.py OUT

Needs numpy, so it is not part of the build: run it by hand after changing a
shape and commit the result. Everything is our own: each muscle is a few
strands of round volumes, all melted into one skin. Every point of the skin
remembers which muscle it belongs to, how far it is from that muscle's edge,
which of its fibres it lies on and how far the nearest vein is. The app swells
each muscle as it levels up, and draws fibres and veins from those numbers.

Units are centimetres: x to the character's left, y up, z forward. Only the
left half is written; the app mirrors it.
"""

import argparse
import functools
import gzip
import itertools
import struct
from multiprocessing import Pool

import numpy as np

# The order of the ids in the file; the app has the same list
MUSCLES = [
    "chest_upper", "chest_mid", "chest_lower", "delt_front", "delt_side",
    "delt_rear", "biceps", "triceps", "forearms", "neck", "traps", "mid_back",
    "lats", "lower_back", "abs", "obliques", "glutes", "abductors",
    "adductors", "quads", "hamstrings", "calves",
]  # fmt: skip
BODY = 22

# muscle, then its separate bellies: each a strand of (x, y, z, radius)
STRANDS = [
    ("chest_upper", [(2.6, 149, 6, 1.8), (11, 149.2, 6.8, 3.5), (21, 147.4, 3.6, 2.4)]),
    ("chest_mid", [(2.7, 144, 7.8, 2.4), (11, 143.6, 9, 4.4), (21.4, 145.8, 3.8, 2.3)]),
    ("chest_lower", [(3, 138, 8.6, 2.4), (10.8, 137.6, 9.4, 4.3), (20.6, 143.4, 4, 2.2)]),
    ("chest_mid", [(3, 149, 6, 2.2), (3.2, 143.4, 7.8, 2.9), (3.4, 137.2, 8.8, 2.6)]),
    ("delt_front", [(12.6, 152.8, 3.8, 1.8), (22.8, 150, 4.8, 4.5), (27.6, 137, 1.8, 1.5)]),
    ("delt_side", [(18.6, 154.8, -0.6, 2.4), (27.4, 150.4, -0.6, 5), (29.2, 135.6, -1, 1.4)]),
    ("delt_rear", [(13.6, 151.8, -6.2, 1.9), (23.4, 149.4, -6, 4.1), (28.2, 136.6, -3.4, 1.4)]),
    ("biceps", [(23.6, 144, 2.6, 1.7), (28, 133.4, 3.8, 3.7), (31.4, 123, 2, 1.3)]),
    ("biceps", [(25.4, 144, 2.4, 1.6), (30.2, 134, 2.6, 3.3), (32.2, 123.4, 1.5, 1.2)]),
    ("biceps", [(30.8, 135, -1, 1.4), (32.6, 127.4, -0.3, 2.1), (32.8, 120.4, 0, 1.1)]),
    ("triceps", [(22, 143, -4.6, 1.9), (26.4, 133.8, -6.4, 4), (30.2, 124, -5.2, 1.4)]),
    ("triceps", [(28.6, 142, -3.8, 1.5), (32, 133.8, -4, 3), (32.8, 125.4, -4, 1.1)]),
    ("forearms", [(32.8, 128, -0.2, 1.5), (37.2, 117.6, 2, 3.5), (39.6, 101, 4.8, 1.2)]),
    ("forearms", [(30.4, 121, 0.6, 1.8), (33.6, 113.8, 3, 3.6), (37.8, 100, 5.2, 1.2)]),
    ("forearms", [(33, 121.6, -3.8, 1.6), (38, 113.4, -1.4, 3.2), (40.2, 101, 2.8, 1.2)]),
    ("forearms", [(31.8, 120, -3.4, 1.5), (34.2, 110.5, -1, 2.6), (38.2, 99.6, 3.2, 1.2)]),
    ("neck", [(1.2, 150.6, 4.8, 1), (4, 158, 3.4, 1.5), (6.4, 167, -1.6, 1.5)]),
    ("traps", [(3.2, 168, -4.4, 2.3), (8.4, 159.6, -3.2, 4.4), (19.6, 155.4, -2, 2.3)]),
    ("traps", [(2.2, 125, -9.6, 1), (4, 138, -10.6, 2.3), (7, 149, -9, 3.2), (14, 152, -6.8, 1.9)]),
    ("mid_back", [(8, 144.4, -9.8, 2.4), (14.4, 146, -9, 3.4), (21, 147.6, -6, 1.8)]),
    ("mid_back", [(9, 138, -9.8, 2.6), (15.4, 141, -8.8, 3.5), (22, 144.6, -4.6, 1.7)]),
    ("lats", [(21.6, 143, -4, 1.8), (20.6, 133, -4.4, 4.9), (14.6, 120, -6.2, 3.7), (5.6, 108.5, -7.6, 1.2)]),
    ("lats", [(14, 134, -9.2, 3), (9.6, 122.6, -9.4, 3), (5.2, 111, -8.2, 1.3)]),
    ("mid_back", [(11, 133.6, -10.4, 1.4), (17, 137, -8.6, 2.7), (22.4, 143, -4.6, 1.4)]),
    ("lats", [(20.8, 136, -1.6, 1.4), (18.6, 126, -2.6, 3.4), (13.4, 113, -4.6, 1.4)]),
    ("lower_back", [(2.7, 126, -9.2, 1.2), (3.2, 114, -8.4, 2.8), (3.2, 103, -8.8, 1.8)]),
    ("abs", [(2.8, 129.6, 8.3, 2.7), (6.2, 129.4, 7.4, 2.5)]),
    ("abs", [(2.8, 123, 8, 2.8), (6.2, 123, 7, 2.6)]),
    ("abs", [(2.8, 116.4, 7.6, 2.8), (6, 116.4, 6.6, 2.6)]),
    ("abs", [(3.6, 109.8, 7, 3), (2.6, 98, 7.4, 1.8)]),
    ("obliques", [(14, 126, 2.4, 2), (12, 116.4, 3.4, 4), (9.8, 106.4, 4.6, 2.6)]),
    ("obliques", [(18.4, 138, 1, 1.3), (15.4, 134.8, 4.8, 1.6), (11.8, 133, 6.8, 0.9)]),
    ("obliques", [(18, 133.4, 0.8, 1.3), (14.9, 130.2, 4.6, 1.6), (11.4, 128.4, 6.4, 0.9)]),
    ("obliques", [(16.8, 128.6, 0.6, 1.3), (14.3, 125.6, 4.2, 1.5), (11.2, 124, 5.8, 0.9)]),
    ("obliques", [(11.4, 108, 4.2, 1.1), (7.8, 102.6, 6.4, 1.4), (3.6, 97, 7.4, 1.1)]),
    ("glutes", [(5.8, 102, -7, 4.6), (9, 94.6, -7, 6.2)]),
    ("abductors", [(13.4, 107, -1.4, 1.7), (15.6, 99, -0.8, 3.6), (18.2, 86, -0.2, 1.5)]),
    ("adductors", [(4.4, 94, 1, 1.7), (7.4, 83, 0, 4.2), (9.6, 68, -0.4, 1.9)]),
    ("adductors", [(13, 104, 3.6, 1.1), (8, 86, 6.4, 1.7), (6, 70, 3, 1.8), (9.4, 54, 0.6, 1)]),
    ("quads", [(10.4, 98, 5, 2.1), (12.6, 81, 7, 4.6), (13.2, 60.6, 5.2, 1.6)]),
    ("quads", [(16.6, 93, 1.6, 2.5), (18.7, 77, 2.8, 5.1), (16.8, 59.6, 3.6, 1.8)]),
    ("quads", [(8.6, 80, 4.4, 1.5), (8.9, 66.4, 5, 3.9), (11, 57.2, 4.6, 1.5)]),
    ("hamstrings", [(8, 89, -5.4, 2.7), (9.6, 74, -6.2, 4.4), (10, 54, -3.8, 1.4)]),
    ("hamstrings", [(13.8, 89, -5.2, 2.7), (15.6, 74, -5.6, 4.4), (16.4, 54, -3.6, 1.4)]),
    ("calves", [(10.6, 51, -3.8, 1.6), (10.9, 40.6, -5.2, 4.3), (13.8, 22, -4.4, 1.2)]),
    ("calves", [(16, 51, -3.8, 1.6), (17.6, 41.6, -4.6, 3.9), (15.6, 24, -4.4, 1.2)]),
    ("calves", [(15.2, 49, 2.4, 1.4), (17, 38, 2.2, 2.6), (15, 15, 1.4, 1)]),
    ("calves", [(18, 38, -1, 1.4), (18, 30, -1.8, 2.2), (16, 16, -3, 1)]),
    ("calves", [(11, 34, -1, 1.3), (11.6, 28, -2.2, 2.1), (13.9, 15, -3, 1)]),
]  # fmt: skip

# What the muscles sit on: strands with how softly they join, and balls
BONES = [
    ([(0, 148, -2.6, 6), (0, 168, -1.2, 5.6)], 4),
    ([(0, 151, -2, 4), (19, 150.6, -1.6, 4.4)], 4),
    ([(21, 149.6, -1.4, 4.6), (31.8, 122, -1.6, 3.4)], 4),
    ([(31.8, 122, -1.6, 3.4), (39.2, 98, 3.8, 2.5)], 4),
    ([(9.6, 96, -0.6, 7.6), (13.2, 55, 0.2, 5)], 4),
    ([(13.2, 55, 0.4, 5), (15, 12, -1.4, 3.1)], 4),
    ([(1.2, 151, 5.4, 1), (10, 153, 4.6, 0.9), (19, 154.4, 1.4, 1)], 1.6),  # collarbone
    ([(31.8, 122.6, -4.6, 1.3), (32.6, 119.6, -4, 1.3)], 2),  # elbow
    ([(13.3, 55.4, 5, 2.3), (13.4, 53, 5, 2.2)], 1.8),  # kneecap
    ([(13.4, 51, 4.8, 1.1), (14, 46, 3.8, 1.3), (15, 12, 0.8, 1.3)], 1.8),  # shin
    ([(14.8, 24, -4.8, 1.1), (15, 6, -4.8, 1.5)], 1.6),
    ([(15.1, 10, -0.4, 3), (16.2, 6, 5.6, 3), (17.2, 3.4, 12, 2.2)], 3),
    ([(14.8, 2.6, 12.6, 2.2), (20.2, 2.2, 10.4, 1.9)], 2.4),
    ([(18, 3, 8, 2.2), (16, 3, -3, 2.6)], 3),
    ([(14.7, 2.2, 14, 1.7), (14.9, 1.7, 18, 1.45)], 0.7),
    ([(17.4, 2.2, 13.6, 1.1), (17.7, 1.2, 17.8, 1)], 0.6),
    ([(19.1, 2.1, 12.8, 1.05), (19.6, 1.1, 16.7, 0.95)], 0.6),
    ([(20.5, 2, 11.8, 1), (21.1, 1.05, 15.3, 0.9)], 0.6),
    ([(21.6, 1.8, 10.6, 0.95), (22.3, 1, 13.6, 0.85)], 0.6),
]
BALLS = [
    ((0, 136, -0.8), (16.4, 18, 10), 5),
    ((0, 114, -0.2), (12.8, 17, 8.1), 5),
    ((0, 99, -0.4), (14, 9.5, 8.2), 5),
    ((0, 92, 2.6), (4.6, 5.4, 4.2), 4),
    ((15, 3.6, -3.4), (3.1, 3.7, 3.6), 3),
    ((12.8, 9.8, -1.4), (1.4, 1.5, 1.5), 1.4),
    ((17.5, 8.9, -2), (1.4, 1.5, 1.5), 1.4),
]  # fmt: skip
# The fist, knuckles down: one finger beside the other
for z, drop, r in ((9.6, 0.2, 1.25), (7.3, 0, 1.3), (5, 0.2, 1.22), (3, 0.7, 1.08)):
    BONES.append(
        (
            [(41.4, 91.6 + drop, z - 0.6, r), (42.8, 88.4 + drop, z, r * 1.08),
             (41, 85.8 + drop, z, r), (38.6, 86 + drop, z, r), (38, 88.6 + drop, z, r)],
            0.5,
        )
    )  # fmt: skip
BONES.append(
    (
        [
            (39.4, 96, 8, 1.5),
            (38, 91.8, 11, 1.4),
            (37, 88.2, 10, 1.2),
            (37, 87, 7.6, 1.05),
        ],
        0.7,
    )
)
BALLS.append(((40.6, 92.6, 6), (2.5, 5, 4.2), 1.5))
BALLS.append(((40.2, 88.4, 6.2), (2.2, 2.6, 4.6), 0.6))

SKULL_BALLS = [
    ((0, 176, -1), (7.7, 8.9, 9.3), 3),
    ((0, 170.6, 2), (6.3, 8.2, 6.5), 3),
    ((0, 163.6, 6.8), (2.3, 1.9, 1.9), 2),
    ((3.15, 172.4, 6.55), (1.75, 1.35, 1.45), 0.8),
]
SKULL_STRANDS = [
    ([(6.4, 170, -0.8, 1.5), (5.7, 165.6, 1.6, 1.7), (1.4, 163.2, 6.6, 1.7)], 2.4),  # jaw
    ([(6.7, 171.6, 2, 1), (4.7, 170.3, 6, 1.2), (3.2, 168.8, 7, 0.7)], 1.8),  # cheek
    ([(0.8, 174.4, 8.2, 0.9), (3.3, 175.1, 7.9, 1.05), (6.2, 174.6, 4.8, 0.9)], 1.4),
    ([(0, 174.4, 8.3, 0.75), (0, 171.6, 9.6, 0.8), (0, 169.8, 10.5, 0.98)], 1.1),  # nose
    ([(1.15, 169.5, 9, 0.7), (1.2, 169.5, 8.4, 0.7)], 0.7),
    ([(0, 167, 8.75, 0.55), (1.3, 167, 8.4, 0.5), (2.5, 166.5, 7.5, 0.3)], 0.7),
    ([(0, 165.8, 8.5, 0.68), (1.3, 165.9, 8.2, 0.58), (2.4, 166.3, 7.4, 0.3)], 0.7),
    ([(7.4, 173.8, -0.8, 0.8), (8.4, 174.2, -1.6, 0.7), (8.3, 171.4, -1.4, 0.7), (7.4, 169.6, -0.4, 0.6)], 0.6),
]  # fmt: skip

# Where veins run; each point is moved onto the skin
VEINS = [
    ([(24, 146, 8), (27, 139, 8), (29.6, 132, 8), (31.8, 125, 6)], 0.2),
    ([(31.8, 125, 6), (34.4, 118, 7), (36, 110, 8), (39, 101, 8)], 0.21),
    ([(33.6, 121, 6), (37.6, 116, 6), (39.8, 109, 5), (41, 101, 6)], 0.2),
    ([(36, 111.6, 8), (38.4, 107, 7), (40, 104, 7)], 0.16),
    ([(13, 151, 10), (17.4, 148.6, 10), (22, 146.4, 10)], 0.15),
    ([(23, 154, 3), (26.6, 149, 6), (28, 142, 6)], 0.15),
    ([(6, 111, 12), (7.4, 106, 12), (5, 101, 12)], 0.17),
    ([(9.6, 108, 11), (8.6, 104, 11), (8.4, 100, 11)], 0.14),
    ([(15, 82, 14), (15.6, 74, 14), (13.4, 67, 14), (11.8, 60, 12)], 0.18),
    ([(20, 78, 10), (18.8, 70, 10), (15.4, 65, 12)], 0.15),
    ([(8, 46, -4), (8.6, 36, -2), (11.6, 24, 0), (13, 12, 2)], 0.18),
    ([(19, 44, -8), (19, 34, -7), (17, 24, -7)], 0.15),
    ([(15, 9.6, 6), (16.6, 7.6, 9), (17.6, 5, 13)], 0.15),
    ([(5, 163, 6), (4.6, 157, 8), (4, 152, 8)], 0.15),
]


def locks():
    """The hair: long thick locks, thrown up and back, some over the brow."""
    r = np.random.default_rng(5)
    made = []
    for up, count in ((0.05, 7), (0.4, 7), (0.75, 6), (1.1, 4), (1.4, 2)):
        for i in range(count):
            round_ = np.pi * (i + 0.5 + r.uniform(-0.2, 0.2)) / count
            # From the forehead (0) round the side to the nape (pi)
            x, z = np.sin(round_) * np.cos(up), np.cos(round_) * np.cos(up)
            root = np.array([0, 176.6, -1.4]) + np.array(
                [x * 6.6, np.sin(up) * 7.6, z * 7.8]
            )
            if root[1] < (180 if z > 0.4 else 176 if z > -0.15 else 170):
                continue
            out = np.array([x * 0.95, 0.35 + 0.75 * np.sin(up), z * 0.7 - 0.25])
            out += r.normal(0, 0.12, 3)
            long = r.uniform(7, 10.5)
            thick = r.uniform(2.1, 2.7)
            mid = root + out * long * 0.55 + [0, 0.8, 0]
            tip = root + out * long + [x * 0.8, -1.4 + r.uniform(-1, 0.4), -0.6]
            mid[0], tip[0] = max(mid[0], 0), max(tip[0], 0)
            made.append([(*root, thick), (*mid, thick * 0.66), (*tip, 0.08)])
    made += [
        [(0.4, 183.4, 4.4, 2), (1, 183.6, 9.6, 1.3), (1.6, 175.6, 10.6, 0.08)],
        [(3, 183, 4, 2), (4.6, 182, 8.6, 1.3), (4.4, 175.4, 9.2, 0.08)],
        [(5.6, 181.4, 2, 1.9), (8, 180, 5, 1.2), (8, 172.6, 5.4, 0.08)],
        [(6.6, 178, -1.6, 1.7), (9.2, 176, -0.4, 1.1), (8.6, 168.6, 0.8, 0.08)],
        [(5.4, 172, -6.4, 2.4), (7.4, 167, -7.6, 1.8), (8.6, 161, -8, 0.08)],
        [(2, 171.6, -8, 2.6), (2.4, 166, -9, 2), (3.6, 159, -9.4, 0.08)],
    ]
    return made


HAIR_STRANDS = locks()
CUFF = [(38.2, 104, 3.6, 3), (39.8, 96.4, 5, 3.1)]
ANKLE = [(15, 19, -1.4, 4.1), (15.1, 10, -1, 4.3)]
# Every finger and toe has its own outline, and so has every lock
DIGITS = [points for points, _ in BONES[14:]]
FAR = 7.0


# Every belly by itself: whose it is, what it melts into, its strand
def spindle(points, by):
    a, *mid, b = points
    return [(*a[:3], a[3] * by), *mid, (*b[:3], b[3] * by)]


CELLS = [
    (MUSCLES.index(m), spindle(s, 1 if m == "abs" or "chest" in m else 0.62))
    for m, s in STRANDS
]
GROUPS = [
    ({"chest_upper", "chest_mid", "chest_lower"}, 4.4),
    ({"delt_front", "delt_side", "delt_rear"}, 0.9),
    ({"lats"}, 0.8),
    ({"mid_back"}, 0.8),
    ({"biceps"}, 0.7),
    ({"triceps"}, 0.7),
    ({"glutes"}, 5),
]
GROUP_OF = [
    next((i for i, (g, _) in enumerate(GROUPS) if m in g), -1) for m, _ in STRANDS
]


def smin(a, b, k):
    """The smaller of two distances, the corner between them rounded by k."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def curve(points, steps=8):
    """The strand's points joined by a smooth line (Catmull-Rom)."""
    p = np.array(points, float)
    if len(p) == 2:
        return p
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(len(p) - 1):
        a, b, c, d = q[i : i + 4]
        for t in np.arange(steps) / steps:
            out.append(
                0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t)
                + 0.5 * (3 * b - a - 3 * c + d) * t**3
            )
    return np.array([*out, p[-1]])


def nearest(P, c):
    """For a chain of points: the distance to it, the place and the way on."""
    best = np.full(len(P), 1e3)
    place, way = np.zeros((len(P), 3)), np.zeros((len(P), 3))
    for a, b in itertools.pairwise(c):
        ab = b - a
        t = np.clip((P - a[:3]) @ ab[:3] / (ab[:3] @ ab[:3]), 0, 1)
        at = a[:3] + t[:, None] * ab[:3]
        d = np.linalg.norm(P - at, axis=1) - (a[3] + t * ab[3])
        less = d < best
        best = np.where(less, d, best)
        place[less] = at[less]
        way[less] = ab[:3] / np.linalg.norm(ab[:3])
    return best, place, way


def strand(P, points):
    """The distance to a chain of round cones; far away, a lower bound."""
    c = curve(points)
    low, high = (c[:, :3] - c[:, 3:]).min(0), (c[:, :3] + c[:, 3:]).max(0)
    out = np.linalg.norm(np.maximum(np.maximum(low - P, P - high), 0), axis=1)
    near = out < FAR
    if near.any():
        out[near] = nearest(P[near], c)[0]
    return np.maximum(out, np.where(near, -1e3, FAR))


def ball(P, centre, radii):
    q = (P - np.array(centre)) / np.array(radii)
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / np.array(radii), axis=1)
    return np.where(k1 > 0, k0 * (k0 - 1) / np.maximum(k1, 1e-6), -min(radii))


def field(P):
    """The skin's distance; each belly's; the frame's; the hair's; the cuff's."""
    P = np.abs(P * [1, 0, 0]) + P * [0, 1, 1]
    cells = np.stack([strand(P, s) for _, s in CELLS])
    bones = np.full(len(P), 1e3)
    for points, k in BONES[:6]:
        bones = smin(bones, strand(P, points), k)
    for centre, radii, k in BALLS:
        bones = smin(bones, ball(P, centre, radii), k)
    for points, k in BONES[6:]:
        bones = smin(bones, strand(P, points), k)
    muscles = np.full(len(P), 1e3)
    for group, (_, soft) in enumerate(GROUPS):
        part = np.full(len(P), 1e3)
        for cell, of in zip(cells, GROUP_OF):
            if of == group:
                part = smin(part, cell, soft)
        muscles = smin(muscles, part, 0.6)
    for cell, of in zip(cells, GROUP_OF):
        if of < 0:
            muscles = smin(muscles, cell, 0.6)
    skin = smin(muscles, bones, 1.4)

    up = P[:, 1] > 155
    hair, cuff = np.full(len(P), FAR), np.full(len(P), FAR)
    if up.any():
        Q = P[up]
        skull = np.full(len(Q), 1e3)
        for centre, radii, k in SKULL_BALLS[:3]:
            skull = smin(skull, ball(Q, centre, radii), k)
        # The eyes sit back in the face
        skull = -smin(-skull, ball(Q, (3.2, 172.5, 9.2), (2.1, 1.25, 1.7)), 1.2)
        for points, k in SKULL_STRANDS:
            skull = smin(skull, strand(Q, points), k)
        skull = smin(skull, ball(Q, *SKULL_BALLS[3][:2]), 0.8)
        skin[up] = smin(skin[up], skull, 1.6)
        cap = ball(Q, (0, 176.5, -1.5), (8.4, 9.5, 9.6))
        line = (
            180.4
            - np.clip(5.4 - Q[:, 2], 0, 4) * 1.5
            - np.clip(1 - Q[:, 2], 0, 8) * 1.0
        )
        cap = np.maximum(cap, (line - Q[:, 1]) * 0.7)
        for points in HAIR_STRANDS:
            cap = smin(cap, strand(Q, points), 0.5)
        hair[up] = cap
    low = (P[:, 0] > 30) & (P[:, 1] < 112)
    cuff[low] = strand(P[low], CUFF)
    cuff[low] = np.maximum(cuff[low], np.maximum(P[low, 1] - 105, 93.4 - P[low, 1]))
    low = P[:, 1] < 26
    cuff[low] = np.maximum(
        strand(P[low], ANKLE), np.maximum(P[low, 1] - 17.6, 7.8 - P[low, 1])
    )
    cloth = np.full(len(P), FAR)
    low = (P[:, 1] > 74) & (P[:, 1] < 114) & (P[:, 0] < 31)
    if low.any():
        Q = P[low]
        hip = ball(Q * [1, 0, 1], (0, 0, -0.8), (15.6, 40, 10.6))
        leg = strand(Q, [(7.6, 101, -0.6, 8.6), (12.6, 88, 0.6, 11.2), (14, 78, 1, 12)])
        # Folds: they hang from the band and gather between the legs
        round_ = np.arctan2(Q[:, 2], Q[:, 0] - 10)
        drop = np.clip((104 - Q[:, 1]) / 18, 0, 1)
        fold = np.sin(round_ * 9 + Q[:, 1] * 0.16) + 0.6 * np.sin(
            round_ * 16 - Q[:, 1] * 0.25
        )
        body_ = np.maximum(
            smin(np.maximum(hip * 0.8, 87.4 - Q[:, 1] + Q[:, 0] * 0.3), leg, 5)
            + fold * drop * 0.42,
            np.maximum(Q[:, 1] - 104.6, 82.6 + Q[:, 0] * 0.1 - Q[:, 1]),
        )
        near_skin = skin[low] - 0.5 + 9 * (Q[:, 0] < 4)
        body_ = np.maximum(
            np.minimum(body_, near_skin),
            np.maximum(Q[:, 1] - 104.6, 82.6 + Q[:, 0] * 0.1 - Q[:, 1]),
        )
        band = np.maximum(
            ball(Q * [1, 0, 1], (0, 0, -0.8), (15.2, 40, 10.4)),
            np.abs(Q[:, 1] - 104.8) - 2.1,
        )
        band = np.maximum(
            np.minimum(band, skin[low] - 0.75), np.abs(Q[:, 1] - 104.8) - 2.1
        )
        cloth[low] = np.minimum(body_, band)
    all_ = np.minimum(np.minimum(skin, hair), np.minimum(cuff, cloth))
    # The sole is flat
    all_ = np.maximum(all_, -P[:, 1])
    return all_, cells, bones, skin, hair, cuff, cloth


def distance(P):
    return field(P)[0]


def surface(low, high, h):
    """Naive surface nets over the half x >= 0: points and triangles."""
    xs = np.arange(low[0] - h / 2, high[0] + h, h)
    ys = np.arange(low[1], high[1] + h, h)
    zs = np.arange(low[2], high[2] + h, h)
    shape = (len(xs), len(ys), len(zs))
    grid = np.stack(np.meshgrid(xs, ys, zs, indexing="ij"), -1)
    # A coarse look first: only near the skin is every place measured
    rough = grid[::4, ::4, ::4]
    D = field(rough.reshape(-1, 3))[0].reshape(rough.shape[:3])
    D = (
        D.repeat(4, 0)
        .repeat(4, 1)
        .repeat(4, 2)[: shape[0], : shape[1], : shape[2]]
        .copy()
    )
    near = np.abs(D) < 7 * h
    points = grid[near]
    D[near] = np.concatenate(
        POOL.map(distance, np.array_split(points, 1 + len(points) // 12000))
    )

    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    n = tuple(s - 1 for s in shape)
    total, count = np.zeros((*n, 3)), np.zeros(n)
    at = lambda c: D[tuple(slice(o, o + m) for o, m in zip(c, n))]
    for a in corners:
        for axis in range(3):
            if a[axis]:
                continue
            b = tuple(v + (i == axis) for i, v in enumerate(a))
            da, db = at(a), at(b)
            cross = (da < 0) != (db < 0)
            t = np.where(cross, da / np.where(cross, da - db, 1), 0)
            place = np.array(a, float) + t[..., None] * np.eye(3)[axis]
            total += np.where(cross[..., None], place, 0)
            count += cross
    used = count > 0
    index = np.full(n, -1)
    index[used] = np.arange(used.sum())
    V = (np.argwhere(used) + total[used] / count[used][:, None]) * h
    V += [xs[0], ys[0], zs[0]]
    if low[0] == 0:
        V[np.argwhere(used)[:, 0] == 0, 0] = 0

    F = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        lo = [slice(1, -1)] * 3
        lo[axis] = slice(0, -1)
        hi = list(lo)
        hi[axis] = slice(1, None)
        a, b = D[tuple(lo)] < 0, D[tuple(hi)] < 0
        for flip, mask in ((False, a & ~b), (True, ~a & b)):
            cell = np.argwhere(mask) + [0 if i == axis else 1 for i in range(3)]
            quad = []
            for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                c = cell.copy()
                c[:, u] -= 1 - du
                c[:, v] -= 1 - dv
                quad.append(index[tuple(c.T)])
            q = np.stack(quad[::-1] if flip else quad, 1)
            F += [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    return V, np.concatenate(F)


def outline(P):
    """How far each place is from the nearest line an artist would ink: half
    the difference between the two nearest shapes."""
    _, cells, bones, skin, hair, cuff, cloth = field(P)
    twin = field_twin(P)
    groups = np.array(GROUP_OF)
    own = cells.argmin(0)
    d1 = cells.min(0)
    others = cells.copy()
    others[own, np.arange(len(P))] = 1e3
    chest = (groups[:, None] == 0) & (groups[own] == 0)
    others = np.where(chest, others + 3, others)
    others = np.minimum(np.minimum(others.min(0), twin.min(0)), 1e3)
    gap = np.abs(np.minimum(others, bones) - d1)
    bare = bones < d1
    gap = np.where(bare, np.abs(d1 - bones), gap)
    face = P[:, 1] > 167
    gap[face] = 3
    ends = ((P[:, 0] > 33) & (P[:, 1] < 97)) | (P[:, 1] < 8)
    if ends.any():
        d = np.sort(np.stack([strand(P[ends], s) for s in DIGITS]), 0)
        gap[ends] = np.where(d[0] < 0.6, d[1] - d[0], 3)
    kinds = np.sort(np.stack([skin, hair, cuff, cloth]), 0)
    is_hair = hair <= kinds[0]
    if is_hair.any():
        d = np.sort(np.stack([strand(P[is_hair], s) for s in HAIR_STRANDS]), 0)
        gap[is_hair] = d[1] - d[0]
    gap[(cuff <= kinds[0]) | (cloth <= kinds[0])] = 3
    return np.minimum(gap, kinds[1] - kinds[0]) / 2


def settle(V):
    """Move points exactly onto the skin, and the nearest onto the lines."""
    flat = V[:, 0] == 0
    for _ in range(3):
        V = V - np.clip(field(V)[0], -0.4, 0.4)[:, None] * slope(V)
        V[flat, 0] = 0
    e = 0.12
    for _ in range(2):
        gap = outline(V)
        way = np.stack(
            [outline(V + e * a) - outline(V - e * a) for a in np.eye(3)], 1
        ) / (2 * e)
        N = slope(V)
        way -= (way * N).sum(1)[:, None] * N
        steep = (way * way).sum(1)
        step = (gap / np.maximum(steep, 1e-3))[:, None] * way
        go = (steep > 0.2) & (np.linalg.norm(step, axis=1) < STEP * 0.5) & ~flat
        V = np.where(go[:, None], V - step, V)
        V = V - np.clip(field(V)[0], -0.2, 0.2)[:, None] * slope(V, 0.1)
        V[flat, 0] = 0
    return V


STEP = 0.62


def smooth_step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def slope(P, e=0.25):
    N = np.stack([field(P + e * a)[0] - field(P - e * a)[0] for a in np.eye(3)], axis=1)
    return N / (np.linalg.norm(N, axis=1)[:, None] + 1e-9)


def softness(V, N):
    """Where fat shows, 0 to 1: the belly first, then hips, thighs, chest."""
    x, y, _ = V.T
    front = 0.62 + 0.38 * N[:, 2]
    trunk = 1 - smooth_step(17, 22, x)
    bell = lambda at, wide: np.exp(-(((y - at) / wide) ** 2))
    soft = trunk * front * bell(110, 12)
    soft += trunk * 0.4 * bell(135, 8) * np.clip(N[:, 2], 0, 1)
    soft += 0.42 * bell(84, 15) * (1 - smooth_step(24, 28, x))
    soft += (1 - trunk) * 0.32 * bell(134, 12) + 0.14 * bell(40, 12)
    soft += 0.2 * bell(163, 3) * np.clip(N[:, 2] + 0.4, 0, 1)
    soft *= smooth_step(12, 20, y) * (1 - smooth_step(166, 170, y))
    return np.where((x > 30) & (y < 105), 0, np.clip(soft, 0, 1))


def fibres(V, own, hair):
    """On which fibre of its belly each point lies: centimetres round it."""
    out = np.zeros(len(V))
    strands = [s for _, s in CELLS]
    if hair.any():
        d = np.stack([strand(V[hair], s) for s in HAIR_STRANDS])
        own = own.copy()
        own[hair] = len(CELLS) + d.argmin(0)
        strands = strands + HAIR_STRANDS
    for i, points in enumerate(strands):
        mine = own == i
        if not mine.any():
            continue
        c = curve(points)
        _, place, way = nearest(V[mine], c)
        off = V[mine] - place
        off -= (off * way).sum(1)[:, None] * way
        # Counted from the side that looks out, so the seam is inside
        out_ = off.mean(0)
        out_ = out_ - (out_ * way).sum(1)[:, None] * way
        side = np.cross(way, out_)
        size = np.linalg.norm(out_, axis=1) + 1e-6
        angle = np.arctan2((off * side).sum(1) / size, (off * out_).sum(1) / size)
        out[mine] = angle * c[:, 3].max()
    return np.clip(out * 10 + 128, 0, 255)


@functools.cache
def vein_lines():
    made = []
    for points, r in VEINS:
        c = curve([(*p, 0) for p in points], 12)[:, :3]
        # A vein is never straight
        s = np.linspace(0, 1, len(c))[:, None]
        c = c + np.sin(s * 23 + r * 90) * 0.45 * np.array([1, 0.3, 0])
        for _ in range(14):
            c = c - 0.8 * np.minimum(field(c)[0], 3)[:, None] * slope(c)
        made.append((np.hstack([c, np.zeros((len(c), 1))]), r))
    return made


def veins(V, N):
    """The way to the nearest vein, with and without its side."""
    best, side = np.full(len(V), 9.0), np.zeros(len(V))
    for c, r in vein_lines():
        d, place, way = nearest(V, c)
        # Thinner ones count as further away
        d = d * 0.21 / r
        less = d < best
        best[less] = d[less]
        side[less] = np.sign((np.cross(way, N) * (V - place)).sum(1))[less]
    best = np.minimum(best, 2)
    return 128 + best * side * 63, best * 127


def describe(V, edge=2.6):
    """For each point: whose it is, how far inside, and how open to light."""
    _, cells, bones, skin, hair, cuff, cloth = field(V)
    twin = field_twin(V)
    own = cells.argmin(0)
    d1 = cells.min(0)
    others = cells.copy()
    others[own, np.arange(len(V))] = 1e3
    groups = np.array(GROUP_OF)
    mine = groups[own]
    near = (groups[:, None] == mine) & (mine >= 0)
    others = np.where(near, d1 + (others - d1) * 3, others)
    # The chest is one plate; the app blends its three parts
    chest = (groups[:, None] == 0) & (mine == 0)
    others = np.where(chest, 1e3, others)
    d2 = np.minimum(others.min(0), twin.min(0))
    weight = smooth_step(0.1, edge, d2 - d1) * smooth_step(-0.8, 1.4, bones - d1)
    who = np.array([i for i, _ in CELLS])[own]
    bare = (
        (bones < d1 - 0.6)
        | (V[:, 1] > 166.5)
        | (V[:, 1] < 12)
        | ((V[:, 0] > 30) & (V[:, 1] < 98))
    )
    who[bare], weight[bare] = BODY, 0
    kinds = np.stack([skin, hair, cuff, cloth])
    first, second = np.sort(kinds, 0)[:2]
    # On the very edge a point is half of each: the edge is then a clean line
    flags = [
        np.where(second - first < 0.12, 0.5, 1) * (kind - first < 0.12)
        for kind in (hair, cuff, cloth)
    ]
    is_hair = hair <= first
    who[is_hair | (cuff <= first)] = BODY
    dressed = cloth <= first
    weight[dressed] = 0.4 * (who[dressed] < BODY)
    weight[is_hair | (cuff <= first)] = 0
    N = slope(V)
    light = np.ones(len(V))
    for far, part in ((1.2, 0.3), (3.4, 0.4), (6.4, 0.3)):
        light -= part * (1 - np.clip(field(V + N * far)[0] / far, 0, 1))
    # How deep the valley is here: the weight of the line in it
    deep = 1 - np.clip(field(V + N * 0.8)[0] / 0.8, 0, 1)
    side, away = veins(V, N)
    soft = np.where(is_hair | (cuff <= first), 0, softness(V, N))
    line = np.minimum(outline(V), 2.5) * 100
    return (
        who,
        weight * 255,
        light * 255,
        soft * 255,
        line,
        deep * 255,
        own,
        is_hair,
        side,
        away,
        *(f * 255 for f in flags),
    )


def field_twin(V):
    """The other half's bellies, which are neighbours across the middle."""
    P = V * [-1, 1, 1]
    return np.stack([strand(P, s) for _, s in CELLS])


# The body, and in finer steps the head, the hand and the foot
WHOLE = ((0, -1.6, -18), (48, 163, 20), 0.74)
FINE = [
    ((0, 157, -24), (22, 200, 18), 0.5),
    ((33, 82, -3), (48, 105, 16), 0.5),
    ((9, -1.5, -9), (26, 13, 22), 0.56),
]


def build():
    parts = []
    start = 0
    for low, high, h in (WHOLE, *FINE):
        V, F = surface(low, high, h)
        if h == WHOLE[2]:
            for a, b, _ in FINE:
                a, b = np.array(a) + 1.6, np.array(b) - 1.6
                a[0] = a[0] if a[0] > 2 else -1
                inside = ((V > a) & (V < b)).all(1)
                F = F[~inside[F].all(1)]
        used = np.unique(F)
        index = np.zeros(len(V), int)
        index[used] = np.arange(len(used))
        V, F = V[used], index[F]
        V = np.concatenate(POOL.map(settle, np.array_split(V, 1 + len(V) // 2000)))
        pieces = POOL.map(describe, np.array_split(V, 1 + len(V) // 2500))
        *points, own, is_hair, side, away, hairy, cuffs, cloths = (
            np.concatenate(p) for p in zip(*pieces)
        )
        parts.append(
            (
                V,
                F + start,
                *points,
                fibres(V, own, is_hair),
                side,
                away,
                hairy,
                cuffs,
                cloths,
            )
        )
        start += len(V)
    return [np.concatenate(p) for p in zip(*parts)]


def save(path, V, F, *points):
    """Counts, places in 1/128 cm, triangles, then a byte per point for each
    of `points`. Numbers are kept as steps from the one before and split in
    low and high bytes, which gzip packs to about half."""
    out = [struct.pack("<II", len(V), len(F))]
    for values in (np.round(V * 128).T.ravel(), F.T.ravel()):
        steps = np.diff(values.astype("i8"), prepend=0).astype("<u2")
        out += [
            (steps & 255).astype("u1").tobytes(),
            (steps >> 8).astype("u1").tobytes(),
        ]
    out += [np.round(values).astype("u1").tobytes() for values in points]
    with open(path, "wb") as file:
        file.write(gzip.compress(b"".join(out), 9, mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out")
    args = parser.parse_args()
    with Pool(14) as POOL:
        V, F, *points = build()
    assert len(V) < 65536, "the file keeps corners in two bytes"
    save(args.out, V, F, *points)
    print(len(V), "points", len(F), "triangles")
