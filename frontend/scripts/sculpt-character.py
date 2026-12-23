"""Sculpt the character of the Progress page: writes src/character/body.bin.

    python frontend/scripts/sculpt-character.py OUT [--preview PICTURE]

Needs numpy (and Pillow for a preview), so it is not part of the build: run it
by hand after changing a shape and commit the result. Everything is our own:
each muscle is a strand of round volumes, all melted into one skin, and every
point of the skin remembers which muscle it belongs to and how far it is from
that muscle's edge. The app swells each muscle by that amount as it levels up.

Units are centimetres: x to the character's left, y up, z forward. Only the
left half is written; the app mirrors it.
"""

import argparse
import gzip
import struct

import numpy as np

# The order of the ids in the file; the app has the same list
MUSCLES = [
    "chest_upper", "chest_mid", "chest_lower", "delt_front", "delt_side",
    "delt_rear", "biceps", "triceps", "forearms", "neck", "traps", "mid_back",
    "lats", "lower_back", "abs", "obliques", "glutes", "abductors",
    "adductors", "quads", "hamstrings", "calves",
]  # fmt: skip
BODY = 22
FACE, HAIR, BAND, EYE, WRAP, BOOT = range(23, 29)

# muscle, then its separate bellies: each a strand of (x, y, z, radius)
STRANDS = [
    ("chest_upper", [(3.2, 147, 7.2, 2.4), (10.5, 147.6, 7.4, 3.5), (18.5, 146.5, 4.2, 2.4)]),
    ("chest_mid", [(3.8, 140.5, 9, 3), (10.5, 141.2, 9.4, 4.3), (18.5, 143.6, 5, 2.4)]),
    ("chest_lower", [(4.4, 134.5, 9.6, 2.6), (10.5, 135, 9.4, 3.7), (17.8, 140, 5.2, 2.2)]),
    ("delt_front", [(13.5, 152.6, 3.2, 2), (22, 149.5, 4.4, 4), (26.2, 138, 1.4, 1.5)]),
    ("delt_side", [(18, 154, -1, 2.2), (25.6, 149.6, -0.8, 4.4), (28, 136, -1.4, 1.4)]),
    ("delt_rear", [(14, 151.6, -6.4, 2), (22.4, 148.6, -6, 4), (27, 137.4, -3.8, 1.4)]),
    ("biceps", [(24, 143, 1.4, 1.8), (27.6, 132, 2.4, 3.9), (31, 122.6, 1.4, 1.5)]),
    ("triceps", [(23, 143, -5, 2), (27.4, 133, -6.6, 3.7), (30.4, 123.6, -5.4, 1.6)]),
    ("triceps", [(27.4, 141, -3.6, 1.4), (31.2, 131.6, -3.4, 2.7), (32.4, 124, -3.8, 1.2)]),
    ("forearms", [(32.4, 126.5, -0.4, 1.7), (36.6, 115.5, 1.4, 3.2), (39, 101, 4, 1.6)]),
    ("forearms", [(30, 120, -0.6, 1.9), (33.8, 111, 2, 3.1), (37.4, 99, 4.4, 1.5)]),
    ("forearms", [(32.8, 121, -4.4, 1.7), (37.4, 111, -2, 2.7), (39.6, 100, 1.6, 1.4)]),
    ("neck", [(1.8, 151.6, 3.4, 1.3), (4.2, 158, 1.4, 1.8), (6, 165, -2, 1.6)]),
    ("traps", [(2.4, 163, -4.6, 2), (7.4, 156.4, -4.6, 3.5), (17, 153.8, -3.4, 1.9)]),
    ("traps", [(2.2, 125, -9.8, 1), (4, 138, -10.6, 2.3), (7, 149, -9, 3), (14, 151.4, -7, 1.8)]),
    ("mid_back", [(8.4, 142, -10.6, 2.3), (14, 144.4, -10, 2.9), (20, 145, -6, 1.8)]),
    ("mid_back", [(9, 136.4, -11, 2.2), (15, 139.4, -9.6, 2.9), (20.6, 142, -5.4, 1.8)]),
    ("lats", [(20.6, 141, -3.4, 1.6), (18.6, 131.6, -4.6, 4.2), (13, 119, -6.6, 3.6), (5.6, 108, -7.6, 1.2)]),
    ("lats", [(13, 132, -9.4, 2.8), (9, 122, -9.6, 3), (5.6, 112, -8.4, 1.4)]),
    ("lower_back", [(2.8, 124, -9.4, 1.2), (3.2, 113, -8.2, 2.9), (3.2, 103, -9, 1.8)]),
    ("abs", [(2.9, 128.2, 8.8, 2.6), (5.6, 128.4, 7.8, 2.6)]),
    ("abs", [(2.9, 121.6, 8.3, 2.7), (5.7, 121.6, 7.2, 2.7)]),
    ("abs", [(2.9, 114.9, 7.8, 2.7), (5.5, 114.9, 6.8, 2.7)]),
    ("abs", [(3.4, 108.8, 7.2, 3), (2.6, 99, 7.2, 1.7)]),
    ("obliques", [(13.6, 124, 2.4, 1.8), (12.4, 115.4, 3.6, 3.5), (9.6, 105.6, 5.6, 1.9)]),
    ("obliques", [(17, 134.4, 1, 1.4), (13.4, 130.6, 6, 1.7)]),
    ("obliques", [(16.4, 129.6, 0.6, 1.4), (12.6, 125.6, 6, 1.7)]),
    ("glutes", [(6.2, 101, -7.6, 5.4), (9.8, 94, -7, 6.4)]),
    ("abductors", [(13.4, 107, -1.4, 1.8), (15.6, 99, -0.8, 3.7), (18, 87, -0.4, 1.6)]),
    ("adductors", [(4.4, 94, 1, 1.8), (7.4, 83, -0.4, 4.4), (9.6, 68, -0.4, 2)]),
    ("quads", [(10.4, 97, 4.6, 2.2), (12.8, 80, 6.6, 5), (13, 60, 4.6, 1.9)]),
    ("quads", [(16.8, 91, 1.4, 2.4), (18.6, 75, 2.2, 5), (16.4, 58.4, 2.6, 2.2)]),
    ("quads", [(8.4, 78, 4.4, 1.4), (8.8, 65, 4.4, 4.1), (10.4, 57, 3.8, 2)]),
    ("hamstrings", [(8, 88, -5.6, 2.8), (9.6, 73, -6.4, 4.5), (9.8, 54, -4.2, 1.6)]),
    ("hamstrings", [(13.8, 88, -5.4, 2.8), (15.6, 73, -5.8, 4.5), (16.2, 54, -4, 1.6)]),
    ("calves", [(10.6, 50.6, -4.4, 1.8), (10.8, 39, -5.4, 4.5), (14, 22, -4.6, 1.3)]),
    ("calves", [(16.2, 50.6, -4.4, 1.8), (17.6, 40, -4.8, 4), (15.8, 24, -4.6, 1.3)]),
    ("calves", [(14.8, 49, 2.2, 1.7), (16.4, 37, 1.8, 2.7), (15, 17, 1, 1.4)]),
]  # fmt: skip

# What the muscles sit on: strands, and balls (centre, radii)
BONES = [
    [(0, 148, -3, 5.6), (0, 166, -1.4, 5.2)],
    [(0, 151, -2, 4), (19, 150.6, -1.6, 4.4)],
    [(21, 149.6, -1.4, 4.6), (31.6, 122, -1.8, 3.3)],
    [(31.6, 122, -1.8, 3.4), (39, 98, 3.4, 2.5)],
    [(9.6, 96, -0.6, 7.4), (13.2, 55, 0, 5)],
    [(13.2, 54, 0.6, 5.2), (13.4, 52, 0.8, 5)],
    [(13.2, 52, -0.4, 4.6), (15, 12, -1.6, 3.1)],
]
BALLS = [
    ((0, 135, -0.8), (16, 19, 10)),
    ((0, 113, 0), (12.2, 15, 7.8)),
    ((0, 99, -0.6), (14, 9.5, 8.4)),
]
# Parts of one muscle group: the crease between them is a soft one
GROUPS = [
    {"chest_upper", "chest_mid", "chest_lower"},
    {"delt_front", "delt_side", "delt_rear"},
    {"lats", "mid_back"},
]
# Not muscles, on the body: what is worn, and the fists
WORN = [
    (WRAP, [(38.6, 101.4, 3.2, 3.2), (40.2, 95.4, 4.8, 3.3)]),
    (WRAP, [(40.4, 92, 5, 3.9), (41.2, 88, 5.8, 4.1)]),
    (WRAP, [(38.4, 88.4, 8.4, 1.9), (40.6, 85.4, 8.6, 1.9)]),
    (WRAP, [(0, 101.6, 8.4, 2), (9, 103, 6.4, 2), (13.8, 104.6, -0.4, 1.9), (9, 105.4, -7.6, 1.9), (0, 105, -8.8, 1.9)]),
    (WRAP, [(1.4, 100, 9.4, 1.9), (2.2, 88, 10.4, 2.3), (2.8, 73, 10, 2.6)]),
    (WRAP, [(2.6, 103, -10, 1.8), (3.4, 90, -14.2, 2.9), (3.6, 74, -12.4, 3)]),
    (BOOT, [(14.8, 18, -1.6, 4.6), (15, 7, -1.8, 4.7)]),
    (BOOT, [(15, 4.4, -4.4, 4.2), (16.4, 4, 6, 4.4), (17.6, 3, 14, 3)]),
]

SKULL = [((0, 175.4, -0.6), (7.9, 9.2, 9.2)), ((0, 168.4, 2.8), (5.6, 6.2, 6)), ((0, 164.6, 5), (2.8, 2.4, 3))]
FACE_STRANDS = [
    [(0, 173.6, 7.8, 0.7), (0, 170.4, 9.4, 1)],  # nose
    [(7.2, 173.6, -0.6, 1), (7.6, 170, 0, 0.8)],  # ear
    [(2, 173.9, 8.4, 0.9), (6, 175.6, 6, 0.9)],  # brow
]
# The hair: root, tip, the root's radius
SPIKES = [
    ((0, 181, 6), (0, 187, 15.5), 3.2), ((4, 180.6, 5.4), (6.8, 185, 13.4), 3),
    ((6.4, 179, 2), (15, 187, 8), 3.4), ((0, 183, 0), (0, 200, 3), 4.6),
    ((4, 182.4, -0.6), (10.5, 197.5, 0), 4.2), ((6.6, 179, -3), (18, 189, -5), 4),
    ((3, 181, -6), (7, 196, -11), 4.6), ((6.6, 175.4, -5), (16.6, 179.6, -12), 3.8),
    ((3.4, 176, -8), (9, 183, -20), 4.6), ((0, 180, -7), (0, 190, -18), 4.4),
    ((3.4, 170, -7), (7.6, 169, -16.4), 3.8), ((0, 171, -8), (0, 173, -19), 4),
    ((7, 176, 2.4), (8.4, 168.6, 4), 1.5),
]  # fmt: skip


def smin(a, b, k):
    """The smaller of two distances, the corner between them rounded by k."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def curve(points, steps=10):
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
                0.5
                * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t)
                + 0.5 * (3 * b - a - 3 * c + d) * t**3
            )
    return np.array([*out, p[-1]])


def strand(P, points):
    """The distance to a chain of round cones."""
    c = curve(points)
    best = np.full(len(P), 1e3)
    for a, b in zip(c, c[1:]):
        ab = b[:3] - a[:3]
        t = np.clip((P - a[:3]) @ ab / (ab @ ab), 0, 1)
        d = np.linalg.norm(P - a[:3] - t[:, None] * ab, axis=1)
        best = np.minimum(best, d - (a[3] + t * (b[3] - a[3])))
    return best


def ball(P, centre, radii):
    q = (P - np.array(centre)) / np.array(radii)
    k0 = np.linalg.norm(q, axis=1)
    k1 = np.linalg.norm(q / np.array(radii), axis=1)
    return np.where(k1 > 0, k0 * (k0 - 1) / np.maximum(k1, 1e-6), -min(radii))


def body(P):
    """The skin's distance, and each belly's and the bones' own."""
    cells = np.stack(
        [strand(P, s) for _, s in STRANDS] + [strand(P, s) for _, s in WORN]
    )
    bones = np.full(len(P), 1e3)
    for item in BONES:
        bones = smin(bones, strand(P, item), 4)
    for item in BALLS:
        bones = smin(bones, ball(P, *item), 5)
    skin = np.full(len(P), 1e3)
    for group in range(-1, len(GROUPS)):
        part = np.full(len(P), 1e3)
        for cell, of in zip(cells, CELL_GROUPS):
            if of == group:
                part = smin(part, cell, 1.1 if group < 0 else 3.2)
        skin = smin(skin, part, 1.1)
    return smin(skin, bones, 2.2), cells, bones


CELL_GROUPS = [
    next((i for i, g in enumerate(GROUPS) if m in g), -1) for m, _ in STRANDS
] + [-1 for _ in WORN]
BODY_IDS = [MUSCLES.index(m) for m, _ in STRANDS] + [w for w, _ in WORN]


def head(P):
    skull = np.full(len(P), 1e3)
    for item in SKULL:
        skull = smin(skull, ball(P, *item), 4)
    for item in FACE_STRANDS:
        skull = smin(skull, strand(P, item), 1.6)
    skull = smin(skull, strand(P, [(0, 158, -1.6, 4.6), (0, 168, -1.4, 5)]), 3)
    # The sockets, then the eyes in them
    eye = [(1.9, 172.2, 8.1, 0.45), (3.6, 172.6, 7.7, 0.9), (5.6, 173.7, 6.1, 0.4)]
    socket = [(1.6, 172.3, 9.2, 0.7), (3.6, 172.7, 8.9, 1.1), (6, 173.8, 7, 0.7)]
    skull = -smin(-skull, strand(P, socket), 0.8)
    hair = np.maximum(ball(P, (0, 176.4, -1.8), (8.9, 9.4, 9.8)), (P[:, 2] - 3.4) - (P[:, 1] - 176) * 0.7)
    hair = np.maximum(hair, 168 - P[:, 1] + (P[:, 2] + 4) * 0.4)
    for root, tip, r in SPIKES:
        mid = [(a + b) / 2 for a, b in zip(root, tip)]
        mid[1] += 0.8
        hair = smin(hair, strand(P, [(*root, r), (*mid, r * 0.62), (*tip, 0.12)]), 0.9)
    ring = ball(P, (0, 178, -0.7), (8.7, 17, 9.8))
    band = np.maximum(ring, np.abs(P[:, 1] - 178.2 - P[:, 2] * 0.12) - 1.3)
    tails = [
        [(0.6, 176, -10.4, 1.4), (4, 172, -15, 1.2), (6, 162, -18, 1.3), (12, 154, -21, 0.4)],
    ]
    for item in tails:
        band = smin(band, strand(P, item), 1)
    cells = np.stack([skull, hair, band, strand(P, eye)])
    skin = np.full(len(P), 1e3)
    for cell in cells:
        skin = smin(skin, cell, 0.25)
    return skin, cells, np.full(len(P), 1e3)


HEAD_IDS = [FACE, HAIR, BAND, EYE]


def surface(field, low, high, h):
    """Naive surface nets over the half x >= 0: points and triangles."""
    xs = np.arange(-h / 2, high[0] + h, h)
    ys = np.arange(low[1], high[1] + h, h)
    zs = np.arange(low[2], high[2] + h, h)
    grid = np.stack(np.meshgrid(xs, ys, zs, indexing="ij"), -1)
    shape = grid.shape[:3]
    points = np.abs(grid.reshape(-1, 3) * [1, 0, 0]) + grid.reshape(-1, 3) * [0, 1, 1]
    D = np.concatenate([field(p)[0] for p in np.array_split(points, 40)]).reshape(shape)

    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    n = tuple(s - 1 for s in shape)
    total, count = np.zeros((*n, 3)), np.zeros(n)
    at = lambda c: D[tuple(slice(o, o + m) for o, m in zip(c, n))]  # noqa: E731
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


def smooth_step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def softness(V, N, who):
    """Where fat shows, 0 to 1: the belly first, then hips, thighs, chest."""
    x, y, z = V.T
    front = 0.62 + 0.38 * N[:, 2]
    trunk = 1 - smooth_step(17, 22, x)
    bell = lambda at, wide: np.exp(-(((y - at) / wide) ** 2))  # noqa: E731
    soft = trunk * front * bell(110, 12)
    soft += trunk * 0.4 * bell(135, 8) * np.clip(N[:, 2], 0, 1)
    soft += 0.42 * bell(84, 15) * (1 - smooth_step(24, 28, x))
    soft += (1 - trunk) * 0.32 * bell(134, 12) + 0.14 * bell(40, 12)
    soft += 0.24 * bell(166, 5) * np.clip(N[:, 2] + 0.4, 0, 1)
    soft[(who == HAIR) | (who == BAND) | (who == EYE)] = 0
    hands = (who == WRAP) & (x > 30)
    return np.where(hands | (who == BOOT), 0, np.clip(soft, 0, 1))


def describe(field, ids, V, edge):
    """For each point: whose it is, how far inside, and how open to light."""
    _, cells, bones = field(V)
    # Across the middle the other half's twin counts as a neighbour
    twin = field(V * [-1, 1, 1])[1]
    own = cells.argmin(0)
    d1 = cells.min(0)
    others = cells.copy()
    others[own, np.arange(len(V))] = 1e3
    if len(cells) == len(CELL_GROUPS):
        mine = np.array(CELL_GROUPS)[own]
        near = (np.array(CELL_GROUPS)[:, None] == mine) & (mine >= 0)
        others = np.where(near, d1 + (others - d1) * 2.6, others)
        others = np.minimum(others, twin)
    d2 = others.min(0)
    weight = smooth_step(0.15, edge, d2 - d1) * smooth_step(-0.6, 1.2, bones - d1)
    who = np.array(ids)[own]
    who[bones < d1 - 0.6] = BODY
    e = 0.3
    N = np.stack(
        [field(V + e * a)[0] - field(V - e * a)[0] for a in np.eye(3)], axis=1
    )
    N /= np.linalg.norm(N, axis=1)[:, None] + 1e-9
    light = np.ones(len(V))
    for far, part in ((1.5, 0.35), (4, 0.35), (8, 0.3)):
        light -= part * (1 - np.clip(field(V + N * far)[0] / far, 0, 1))
    return who, weight, light, softness(V, N, who), N


def build():
    parts = []
    start = 0
    for field, ids, low, high, h, edge in (
        (body, BODY_IDS, (0, -2, -18), (48, 163, 20), 0.95, 3.2),
        (head, HEAD_IDS, (0, 157, -24), (21, 203, 19), 0.55, 0.9),
    ):
        V, F = surface(field, low, high, h)
        parts.append((V, F + start, *describe(field, ids, V, edge)))
        start += len(V)
    return [np.concatenate(p) for p in zip(*parts)]


def save(path, V, F, *points):
    """Counts, places in 1/128 cm, triangles, then a byte per point for each
    of `points`. Numbers are kept as steps from the one before and split in
    low and high bytes, which gzip packs to about half."""
    out = [struct.pack("<II", len(V), len(F))]
    for values in (np.round(V * 128).T.ravel(), F.T.ravel()):
        steps = np.diff(values.astype("i8"), prepend=0).astype("<u2")
        out += [(steps & 255).astype("u1").tobytes(), (steps >> 8).astype("u1").tobytes()]
    out += [np.round(values).astype("u1").tobytes() for values in points]
    with open(path, "wb") as file:
        file.write(gzip.compress(b"".join(out), 9, mtime=0))


def preview(path, V, F, who, weight, light, soft, N, grow=0.0, fat=0.0, views=(0, 40, 90, 180)):
    from PIL import Image

    palette = np.full((29, 3), 150.0)
    palette[:22] = [205, 200, 188]
    palette[BODY:] = [[70, 72, 82], [225, 218, 204], [52, 54, 64], [205, 20, 45], [255, 60, 80], [205, 20, 45], [60, 62, 72]]
    V = V + N * (weight * grow * (who < 22) + soft * fat * (6 - weight))[:, None]
    V = np.concatenate([V, V * [-1, 1, 1]])
    N = np.concatenate([N, N * [-1, 1, 1]])
    F = np.concatenate([F, F[:, ::-1] + len(who)])
    who, weight, light = (np.tile(a, 2) for a in (who, weight, light))
    base = palette[who] * (0.3 + 0.7 * weight[:, None])
    s, W, H = 4.6, 480, 960
    sheet = []
    r = np.random.default_rng(1)
    for view in views:
        a = np.radians(view)
        R = np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])
        v, n = V @ R.T, N @ R.T
        front = F[(n[F].mean(1)[:, 2] > 0)]
        img, z = np.full((H, W, 3), 18.0), np.full((H, W), -1e3)
        b = r.dirichlet((1, 1, 1), (24, len(front)))
        for mix in b:
            p = (v[front] * mix[..., None]).sum(1)
            m = (n[front] * mix[..., None]).sum(1)
            m /= np.linalg.norm(m, axis=1)[:, None]
            shade = np.clip(m @ [-0.45, 0.6, 0.66], 0, 1) * 0.85 + 0.15
            c = (base[front] * mix[..., None]).sum(1)
            c = c * (shade * (light[front] * mix).sum(1))[:, None] * 1.25
            x = (p[:, 0] * s + W / 2).astype(int)
            y = (H - 14 - p[:, 1] * s).astype(int)
            ok = (x >= 0) & (x < W) & (y >= 0) & (y < H)
            order = np.argsort(p[ok, 2])
            x, y, q, c = x[ok][order], y[ok][order], p[ok, 2][order], c[ok][order]
            near = q >= z[y, x]
            z[y[near], x[near]], img[y[near], x[near]] = q[near], c[near]
        sheet.append(img)
    Image.fromarray(np.clip(np.hstack(sheet), 0, 255).astype("u1")).save(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out")
    parser.add_argument("--preview")
    parser.add_argument("--grow", type=float, default=0.0)
    parser.add_argument("--fat", type=float, default=0.0)
    args = parser.parse_args()
    V, F, who, weight, light, soft, N = build()
    save(args.out, V, F, who, weight * 255, light * 255, soft * 255)
    print(len(V), "points", len(F), "triangles")
    if args.preview:
        preview(args.preview, V, F, who, weight, light, soft, N, args.grow, args.fat)
