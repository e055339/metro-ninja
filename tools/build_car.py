"""Models the metro car and bakes its lighting. Usage: OUT=<dir> [SIZE=2048 SAMPLES=256] Blender -b -P build_car.py
Coordinates in this file follow the game: x across, y up, z along the car."""
import math
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

OUT = os.environ["OUT"]
SIZE = int(os.environ.get("SIZE", 2048))
SAMPLES = int(os.environ.get("SAMPLES", 256))

W, L, H = 1.45, 8.0, 2.2
DOORS = (-5.2, 0.0, 5.2)
DOOR_HALF, DOOR_H = 0.70, 1.92
WIN_LO, WIN_HI = 0.86, 1.72
BENCHES = ((-7.9, -6.08, 4), (-4.36, -0.84, 7), (0.84, 4.36, 7), (6.08, 7.9, 4))
SPANS = ((-L, -5.94), (-4.46, -0.74), (0.74, 4.46), (5.94, L))
POLES = [(0, z) for z in (-5.2, -1.95, 1.95, 5.2)] + [(s * 0.93, z) for s in (-1, 1) for z in (-6.0, -4.42, -0.78, 0.78, 4.42, 6.0)]
COVE = ((W, 1.80), (W, 1.865), (W - 0.010, 1.895), (W - 0.028, 1.925), (W - 0.168, 2.165), (W - 0.186, 2.188), (W - 0.215, H))

# name: (linear colour, roughness, metal, lit by the baked map)
MATERIALS = {
    "cream": ((0.74, 0.715, 0.63), 0.5, 0, True),
    "ceiling": ((0.80, 0.79, 0.74), 0.6, 0, True),
    "floor": ((0.50, 0.52, 0.48), 0.2, 0, True),
    "seat": ((0.045, 0.40, 0.42), 0.28, 0, True),
    "priority": ((0.012, 0.035, 0.17), 0.28, 0, True),
    "steel": ((0.52, 0.52, 0.51), 0.35, 0, True),
    "stripe": ((0.10, 0.22, 0.32), 0.5, 0, True),
    "dark": ((0.025, 0.027, 0.03), 0.6, 0, True),
    "red": ((0.55, 0.03, 0.025), 0.4, 0, True),
    "poster": ((0.5, 0.5, 0.5), 0.5, 0, True),
    "route": ((0.6, 0.62, 0.65), 0.5, 0, True),
    "sticker": ((0.6, 0.5, 0.4), 0.5, 0, True),
    "band": ((0.75, 0.52, 0.03), 0.5, 0, True),
    "reserved": ((0.1, 0.2, 0.5), 0.5, 0, True),
    "chrome": ((0.6, 0.6, 0.6), 0.2, 0, False),
    "glass": ((0.02, 0.025, 0.03), 0.05, 0, False),
    "lamp": ((1, 1, 1), 0.5, 0, False),
    "strap": ((0.25, 0.25, 0.25), 0.7, 0, False),
    "handle": ((0.8, 0.8, 0.78), 0.4, 0, False),
}


class Pile:
    """Everything made of one material, gathered into a single mesh."""

    def __init__(self):
        self.verts, self.faces, self.uvs = [], [], []

    def add(self, verts, faces, uv=None):
        base = len(self.verts)
        self.verts += [tuple(v) for v in verts]
        for f in faces:
            self.faces.append([base + i for i in f])
            self.uvs.append([uv[i] for i in f] if uv else None)


piles = {}


def put(material, verts, faces, uv=None, flip=False):
    if flip:
        faces = [list(reversed(f)) for f in faces]
    piles.setdefault(material, Pile()).add(verts, faces, uv)


def sealed(material, verts, faces):
    """Adds a sealed shape, turning it right side out."""
    volume = 0.0
    for f in faces:
        a = Vector(verts[f[0]])
        for i in range(1, len(f) - 1):
            volume += a.dot(Vector(verts[f[i]]).cross(Vector(verts[f[i + 1]])))
    put(material, verts, faces, flip=volume < 0)


def flat(material, pts, want):
    """Adds one flat outline, facing the way want points."""
    n = Vector((0, 0, 0))
    for i, p in enumerate(pts):
        n += Vector(p).cross(Vector(pts[(i + 1) % len(pts)]))
    k = max(range(3), key=lambda i: abs(n[i]))
    keep = [i for i in range(3) if i != k]
    poly = [Vector((p[keep[0]], p[keep[1]], 0)) for p in pts]
    faces = []
    for t in tessellate_polygon([poly]):
        a, b, c = (Vector(pts[i]) for i in t)
        faces.append(t if (b - a).cross(c - a).dot(Vector(want)) > 0 else tuple(reversed(t)))
    put(material, pts, faces)


def box(material, w, h, d, x, y, z, b=0.0):
    """A box centred on (x, y, z), its edges cut by b."""
    if b <= 0:
        v = [(x + sx * w / 2, y + sy * h / 2, z + sz * d / 2) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        sealed(material, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
        return
    # Stack of rounded outlines along the thinnest side reads as a moulded edge.
    axis = min(range(3), key=lambda i: (w, h, d)[i])
    dims = [w, h, d]
    t = dims.pop(axis)
    others = [i for i in range(3) if i != axis]
    loops = []
    for off, inset in ((-t / 2, b), (-t / 2 + b * 0.3, b * 0.3), (-t / 2 + b, 0), (t / 2 - b, 0), (t / 2 - b * 0.3, b * 0.3), (t / 2, b)):
        loop = []
        for u, v in rounded(0, 0, dims[0] / 2 - inset, dims[1] / 2 - inset, max(0.001, b * 2 - inset), 3):
            p = [0, 0, 0]
            p[axis] = off
            p[others[0]], p[others[1]] = u, v
            loop.append((p[0] + x, p[1] + y, p[2] + z))
        loops.append(loop)
    tube(material, loops, caps=True)


def rounded(cu, cv, hu, hv, r, n=7):
    """A rounded rectangle, anticlockwise."""
    r = min(r, hu, hv)
    out = []
    for q, (su, sv) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for i in range(n + 1):
            a = math.pi / 2 * (q + i / n)
            out.append((cu + su * (hu - r) + math.cos(a) * r, cv + sv * (hv - r) + math.sin(a) * r))
    return out


def tube(material, loops, caps=False, closed=True, flip=False):
    """Skins a run of equal-length loops."""
    n = len(loops[0])
    verts = [p for loop in loops for p in loop]
    faces = []
    for a in range(len(loops) - 1):
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            faces.append((a * n + i, a * n + j, (a + 1) * n + j, (a + 1) * n + i))
    if caps:
        faces.append(tuple(reversed(range(n))))
        faces.append(tuple(range((len(loops) - 1) * n, len(loops) * n)))
        sealed(material, verts, faces)
        return
    put(material, verts, faces, flip=flip)


def plate(material, place, outer, holes, depth, b=0.006, flip=False):
    """A flat panel with rounded openings whose lips curl back. place(u, v, w) sends w away from the viewer."""
    loops = [[Vector((u, v, 0)) for u, v in outer]]
    for h in holes:
        cu, cv, hu, hv, r = h
        loops.append([Vector((u, v, 0)) for u, v in reversed(rounded(cu, cv, hu + b, hv + b, r + b))])
    flat = [p for l in loops for p in l]
    tris = tessellate_polygon(loops)
    normal_up = []
    for t in tris:
        a, c, d = (flat[i] for i in t)
        normal_up.append(t if (c - a).cross(d - a).z > 0 else tuple(reversed(t)))
    put(material, [place(p.x, p.y, 0) for p in flat], normal_up, flip=flip)
    for cu, cv, hu, hv, r in holes:
        rings = []
        for k in range(4):
            a = math.pi / 2 * k / 3
            g = b * (1 - math.sin(a))
            rings.append([place(u, v, b * (1 - math.cos(a))) for u, v in rounded(cu, cv, hu + g, hv + g, r + g)])
        rings.append([place(u, v, depth) for u, v in rounded(cu, cv, hu, hv, r)])
        tube(material, rings, flip=flip)


def ring(material, place, hole, thick, w0, w1, flip=False):
    """A rubber seal lining an opening."""
    cu, cv, hu, hv, r = hole
    path = [(0, w1), (0, w0), (0.3 * thick, w0 - 0.004), (0.7 * thick, w0 - 0.004), (thick, w0), (thick, w1)]
    tube(material, [[place(u, v, w) for u, v in rounded(cu, cv, hu - g, hv - g, max(0.01, r - g))] for g, w in path], flip=flip)


def pane(material, place, hole, w, flip=False):
    cu, cv, hu, hv, r = hole
    pts = rounded(cu, cv, hu, hv, r)
    put(material, [place(u, v, w) for u, v in pts], [tuple(range(len(pts)))], flip=flip)


def decal(material, corners, tile=(0, 0, 1, 1)):
    """corners run from the lower left, anticlockwise as read; tile is its share of the picture."""
    u0, v0, u1, v1 = tile
    put(material, corners, [(0, 1, 2, 3)], uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


def rod(material, path, r, sides=12):
    """A round bar through points."""
    pts = [Vector(p) for p in path]
    loops = []
    side = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if side is None:
            side = t.cross(Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))).normalized()
        side = (side - t * side.dot(t)).normalized()
        up = t.cross(side)
        rad = r[i] if isinstance(r, (list, tuple)) else r
        loops.append([p + (side * math.cos(a) + up * math.sin(a)) * rad for a in (2 * math.pi * k / sides for k in range(sides))])
    tube(material, loops, caps=True)


def flange(x, y, z, down):
    """The flared foot where a pole meets floor or ceiling."""
    s = -1 if down else 1
    rod("chrome", [(x, y + s * d, z) for d in (0, 0.012, 0.03, 0.055, 0.075)], [0.043, 0.042, 0.034, 0.026, 0.0215], 16)


def side_wall(side):
    """place() for the wall on this side: u runs along the car so text reads left to right."""
    return lambda u, v, w: (side * (W + w), v, side * u)


def build_side(side):
    at = side_wall(side)
    for a, b in SPANS:
        lo, hi = sorted((a * side, b * side))
        mid, length = (lo + hi) / 2, hi - lo
        panes = 2 if length > 3 else 1
        post = 0.17
        half = (length - post * (panes + 1)) / panes / 2
        holes = [(lo + post + half + i * (2 * half + post), (WIN_LO + WIN_HI) / 2, half, (WIN_HI - WIN_LO) / 2, 0.11) for i in range(panes)]
        plate("cream", at, [(lo, 0), (hi, 0), (hi, 1.80), (lo, 1.80)], holes, 0.05, 0.012)
        for h in holes:
            ring("dark", at, h, 0.022, 0.012, 0.05)
            pane("glass", at, (h[0], h[1], h[2] - 0.02, h[3] - 0.02, 0.09), 0.03)
            # Sill line of the hopper window.
            box("dark", 0.014, 0.012, h[2] * 2 - 0.05, side * (W + 0.028), WIN_HI - 0.20, side * h[0])
        # Seams where one moulding meets the next.
        for i in range(1, panes):
            box("dark", 0.002, 1.80, 0.003, side * W, 0.90, side * (lo + post / 2 + i * (2 * half + post)))
        sweep = [[(side * x, y, side * (lo + (hi - lo) * k / 6)) for k in range(7)] for x, y in COVE]
        tube("cream", sweep, closed=False)
    n = 0
    slope = math.atan2(COVE[3][0] - COVE[4][0], COVE[4][1] - COVE[3][1])
    for z in (-7.0, -3.5, -1.7, 1.7, 3.5, 7.0):
        cx, cy = (COVE[3][0] + COVE[4][0]) / 2 - 0.004, (COVE[3][1] + COVE[4][1]) / 2
        hw, hh = 0.41, 0.125
        c = [(side * (cx - math.sin(slope) * v), cy + math.cos(slope) * v, z + side * u) for u, v in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh))]
        k = (n + (3 if side > 0 else 0)) % 6
        decal("poster", c, ((k % 2) / 2, (k // 2) / 3, (k % 2 + 1) / 2, (k // 2 + 1) / 3))
        n += 1

    for dz in DOORS:
        d = dz * side
        # Header with room for the destination sign.
        z0, z1 = dz - 0.76, dz + 0.76
        prof = [(W, 1.90), (W - 0.13, 1.90), (W - 0.145, 1.908), (W - 0.15, 1.922), (W - 0.215, 2.185), (W - 0.225, H)]
        tube("cream", [[(side * x, y, side * (d - 0.76 + 1.52 * k / 4)) for k in range(5)] for x, y in prof], closed=False)
        for z, turn in ((z0, 1), (z1, -1)):
            pts = [(side * x, y, z) for x, y in prof] + [(side * W, H, z)]
            flat("cream", pts, (0, 0, -turn))
        lean = math.atan2(0.065, 0.263)
        def on_header(u, v, lift=0.003):
            return (side * (W - 0.15 - math.tan(lean) * (v - 1.922) - lift), v, side * (d + u))
        decal("route", [on_header(-0.62, 1.935), on_header(0.62, 1.935), on_header(0.62, 2.055), on_header(-0.62, 2.055)])
        rim = [(u, v) for u, v in ((-0.53, 2.066), (0.53, 2.066), (0.53, 2.178), (-0.53, 2.178))]
        put("dark", [on_header(u, v, 0.0025) for u, v in rim], [(0, 1, 2, 3)])
        for s in (-1, 1):
            box("steel", 0.12, 1.90, 0.045, side * (W + 0.045), 0.95, dz + s * 0.7225, 0.006)
            leaf = lambda u, v, w, c=d + s * 0.349: (side * (W + 0.055 + w), v, side * (c + u))
            hole = (0, 1.255, 0.212, 0.425, 0.075)
            plate("steel", leaf, [(-0.345, 0.012), (0.345, 0.012), (0.345, 1.90), (-0.345, 1.90)], [hole], 0.03, 0.008)
            ring("dark", leaf, hole, 0.02, 0.008, 0.03)
            pane("glass", leaf, (0, 1.255, 0.194, 0.407, 0.06), 0.022)
            box("dark", 0.03, 1.89, 0.010, side * (W + 0.066), 0.95, dz + s * 0.0055)
            c = [leaf(u, v, -0.002) for u, v in ((-0.30, 1.735), (0.30, 1.735), (0.30, 1.835), (-0.30, 1.835))]
            decal("band", c, (0, 0, 1, 0.5) if s > 0 else (0, 0.5, 1, 1))
            c = [leaf(-s * side * 0.0 + u, v, -0.002) for u, v in ((-0.07, 0.62), (0.07, 0.62), (0.07, 0.76), (-0.07, 0.76))]
            decal("sticker", c)
            # Recessed finger pull.
            box("dark", 0.004, 0.16, 0.035, side * (W + 0.0545), 1.02, dz + s * 0.045, 0)
        box("steel", 0.13, 0.008, 1.40, side * (W + 0.0), 0.004, dz)
        for k in range(5):
            box("dark", 0.006, 0.0095, 1.38, side * (W - 0.045 + k * 0.022), 0.0048, dz)
        # Emergency intercom beside the door.
        iz = dz + side * 0.80
        box("steel", 0.022, 0.30, 0.085, side * (W - 0.010), 1.38, iz, 0.004)
        for r in range(5):
            for q in range(3):
                box("dark", 0.002, 0.006, 0.006, side * (W - 0.0215), 1.47 - r * 0.012, iz + (q - 1) * 0.014)
        box("red", 0.014, 0.034, 0.034, side * (W - 0.025), 1.30, iz, 0.004)

    for z in (-7.0, 7.0):
        y0, hw, hh = 1.76, 0.26, 0.032
        decal("reserved", [at(side * z + u, y0 + v, -0.002) for u, v in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh))])

    for a, b, seats in BENCHES:
        bench(side, a, b, seats)

    # Overhead rail on drop brackets.
    rod("chrome", [(side * 0.72, 1.94, -7.85), (side * 0.72, 1.94, 7.85)], 0.0165)
    for z in (-7.7, -6.2, -4.7, -3.2, -1.7, -0.2, 1.3, 2.8, 4.3, 5.8, 7.3):
        rod("chrome", [(side * 0.72, 1.92, z), (side * 0.72, H, z)], 0.0135)
        flange(side * 0.72, H, z, True)
        rod("chrome", [(side * 0.72, 1.94, z - 0.035), (side * 0.72, 1.94, z + 0.035)], 0.023)


SEAT = ((0.012, 0.86), (0.022, 0.895), (0.045, 0.912), (0.072, 0.905), (0.090, 0.875), (0.104, 0.80), (0.122, 0.70), (0.143, 0.60),
        (0.165, 0.53), (0.195, 0.482), (0.235, 0.457), (0.29, 0.446), (0.35, 0.445), (0.41, 0.451), (0.455, 0.457), (0.487, 0.450),
        (0.504, 0.430), (0.507, 0.405), (0.495, 0.385), (0.45, 0.378), (0.32, 0.375))


def bench(side, a, b, seats):
    material = "priority" if seats == 4 else "seat"
    pitch = (b - a) / seats
    across = (-1, -0.965, -0.9, -0.78, -0.55, -0.28, 0, 0.28, 0.55, 0.78, 0.9, 0.965, 1)
    deep = lambda i: max(0.0, math.sin(math.pi * min(1, max(0, (i - 3) / 12))))
    for s in range(seats):
        cz = a + pitch * (s + 0.5)
        rows = []
        for i, (d, y) in enumerate(SEAT):
            p, q = SEAT[max(i - 1, 0)], SEAT[min(i + 1, len(SEAT) - 1)]
            tx, ty = q[0] - p[0], q[1] - p[1]
            n = math.hypot(tx, ty)
            nx, ny = -ty / n, tx / n
            row = []
            for t in across:
                groove = -0.010 if abs(t) > 0.99 else -0.004 if abs(t) > 0.95 else 0
                bowl = -0.020 * deep(i) * (1 - (t / 0.9) ** 2) ** 2 if abs(t) < 0.9 else 0
                k = groove + bowl
                row.append((side * (W - (d + nx * k)), y + ny * k, side * (side * cz + t * pitch / 2)))
            rows.append(row)
        tube(material, rows, closed=False, flip=True)
    for z, turn in ((a, 1), (b, -1)):
        pts = [(side * (W - d), y, z) for d, y in SEAT] + [(side * W, 0.375, z)]
        flat(material, pts, (0, 0, -turn))
    mid, length = (a + b) / 2, b - a
    box("steel", 0.36, 0.33, length - 0.06, side * (W - 0.18), 0.215, mid, 0.004)
    box("dark", 0.34, 0.05, length - 0.08, side * (W - 0.17), 0.025, mid)
    for k in range(1, seats):
        box("dark", 0.002, 0.30, 0.003, side * (W - 0.361), 0.215, a + pitch * k)
    for end in (a, b):
        if abs(end) > 7.5:
            continue
        away = 1 if end == b else -1
        z = end + away * 0.03
        hole = (0, 0, 0.20, 0.31, 0.05)
        face = lambda u, v, w: (side * (W - 0.255) + u, 0.92 + v, z + w)
        pts = rounded(0, 0, 0.225, 0.40, 0.06)
        for w, f in ((-0.006, True), (0.006, False)):
            put("glass", [face(u, v, w) for u, v in pts], [tuple(range(len(pts)))], flip=f)
        rod("chrome", [face(u, v, 0) for u, v in pts] + [face(*pts[0], 0)], 0.011, 8)
        for y in (0.62, 1.24):
            rod("chrome", [(side * 0.99, y, z), (side * 0.93, y, end + away * 0.06)], 0.010, 8)


def build_ceiling():
    y = H
    strips = [(-W, -0.665, "ceiling"), (-0.375, -0.345, "ceiling"), (-0.345, -0.305, "stripe"), (0.305, 0.345, "stripe"), (0.345, 0.375, "ceiling"), (0.665, W, "ceiling")]
    for x0, x1, m in strips:
        v = [(x, y, z) for z in np.linspace(-L, L, 21) for x in (x0, x1)]
        put(m, v, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(20)])
    # Lowered middle panel carrying the air grilles.
    prof = [(-0.305, H), (-0.300, H - 0.012), (-0.285, H - 0.02), (0.285, H - 0.02), (0.300, H - 0.012), (0.305, H)]
    tube("ceiling", [[(x, yy, z) for x, yy in prof] for z in np.linspace(-L, L, 21)], closed=False)
    for z in np.arange(-7.2, 7.3, 1.8):
        box("dark", 0.44, 0.003, 0.30, 0, H - 0.0205, z)
        for k in range(9):
            box("ceiling", 0.44, 0.012, 0.012, 0, H - 0.024, z - 0.132 + k * 0.033)
        for s in (-1, 1):
            box("ceiling", 0.018, 0.016, 0.32, s * 0.226, H - 0.025, z, 0)
            box("ceiling", 0.46, 0.016, 0.018, 0, H - 0.025, z + s * 0.158, 0)
        box("dark", 0.60, 0.002, 0.003, 0, H - 0.0205, z + 0.9)
        for s in (-1, 1):
            box("dark", 0.52, 0.002, 0.003, s * 0.93, H - 0.0005, z + 0.9)
    for s in (-1, 1):
        for z in np.arange(-7.2, 7.3, 1.2):
            hole = (0, 0, 0.125, 0.565, 0.02)
            at = lambda u, v, w: (s * 0.52 + u, H + w, z + v)
            plate("ceiling", at, [(-0.145, -0.60), (0.145, -0.60), (0.145, 0.60), (-0.145, 0.60)], [hole], 0.03, 0.006, flip=False)
            pane("lamp", at, (0, 0, 0.13, 0.57, 0.02), 0.012)
        # The strip behind the lamp housings.
        for z0, z1 in ((-L, -7.8), (7.8, L)):
            flat("ceiling", [(s * 0.375, H, z0), (s * 0.665, H, z0), (s * 0.665, H, z1), (s * 0.375, H, z1)], (0, -1, 0))


def build_floor():
    xs, zs = np.linspace(-W, W, 7), np.linspace(-L, L, 33)
    v = [(x, 0, z) for z in zs for x in xs]
    f = [(j * 7 + i, (j + 1) * 7 + i, (j + 1) * 7 + i + 1, j * 7 + i + 1) for j in range(32) for i in range(6)]
    put("floor", v, f)


def build_ends():
    for e in (-1, 1):
        at = lambda u, v, w: (-e * u, v, e * (L + w))
        for s in (-1, 1):
            lo, hi = sorted((s * 0.46, s * W))
            plate("cream", at, [(lo, 0), (hi, 0), (hi, H), (lo, H)], [], 0.05)
            box("steel", 0.04, 1.96, 0.09, s * 0.44, 0.98, e * (L + 0.0), 0.006)
        plate("cream", at, [(-0.46, 1.96), (0.46, 1.96), (0.46, H), (-0.46, H)], [], 0.05)
        door = lambda u, v, w: (-e * u, v, e * (L + 0.03 + w))
        hole = (0, 1.30, 0.24, 0.45, 0.07)
        plate("steel", door, [(-0.42, 0.01), (0.42, 0.01), (0.42, 1.96), (-0.42, 1.96)], [hole], 0.03, 0.008)
        ring("dark", door, hole, 0.02, 0.008, 0.03)
        pane("glass", door, (0, 1.30, 0.222, 0.432, 0.055), 0.02)
        box("chrome", 0.02, 0.22, 0.03, -e * 0.34, 1.0, e * (L + 0.012), 0.004)
        box("dark", 0.40, 0.10, 0.004, 0, 2.08, e * (L - 0.002))
        for k in range(6):
            box("steel", 0.40, 0.006, 0.010, 0, 2.038 + k * 0.017, e * (L - 0.006))
        # Fire extinguisher locker.
        box("red", 0.22, 0.52, 0.05, -e * 0.95, 0.75, e * (L - 0.02), 0.012)
        box("steel", 0.05, 0.09, 0.012, -e * 0.875, 0.76, e * (L - 0.050), 0.003)
        plate("cream", lambda u, v, w: (-e * u, v, e * (L - 0.012 + w)), [(-1.30, 1.05), (-0.62, 1.05), (-0.62, 1.95), (-1.30, 1.95)], [], 0.01)


def build_poles():
    for x, z in POLES:
        rod("chrome", [(x, 0, z), (x, H, z)], 0.0175, 14)
        flange(x, 0, z, False)
        flange(x, H - (0.02 if x == 0 else 0), z, True)
    for z in (-6.0, -4.42, -0.78, 0.78, 4.42, 6.0):
        for s in (-1, 1):
            rod("chrome", [(s * 0.72, 1.94, z), (s * 0.93, 1.94, z)], 0.013)
            rod("chrome", [(s * 0.93, 1.905, z), (s * 0.93, 1.975, z)], 0.023)


def build_strap():
    """One hanging strap at the origin, swung and repeated by the game."""
    box("strap", 0.004, 0.17, 0.026, 0, -0.082, 0)
    box("strap", 0.040, 0.008, 0.028, 0, 0.018, 0)
    for s in (-1, 1):
        box("strap", 0.004, 0.05, 0.026, s * 0.019, 0.0, 0)
    box("handle", 0.012, 0.055, 0.020, 0, -0.10, 0, 0.003)
    corners = [(0, -0.155), (-0.062, -0.275), (0.062, -0.275)]
    path = []
    for i, c in enumerate(corners):
        p, n = Vector(corners[i - 1]), Vector(corners[(i + 1) % 3])
        c = Vector(c)
        r = 0.028
        a, b = c + (p - c).normalized() * r, c + (n - c).normalized() * r
        for k in range(6):
            t = k / 5
            q = a * (1 - t) ** 2 + c * 2 * t * (1 - t) + b * t * t
            path.append((0, q.y, q.x))
    path += path[:2]
    rod("handle", path, 0.0088, 8)


def to_mesh(name, materials):
    """Joins piles into one object; faces keep their material."""
    verts, faces, slots, uvs = [], [], [], []
    for slot, m in enumerate(materials):
        p = piles[m]
        base = len(verts)
        verts += [(x, -z, y) for x, y, z in p.verts]
        for f, uv in zip(p.faces, p.uvs):
            faces.append([base + i for i in f])
            slots.append(slot)
            uvs.append(uv)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set("material_index", slots)
    layer = mesh.uv_layers.new(name="UVMap")
    for poly, uv in zip(mesh.polygons, uvs):
        n = poly.normal
        for k, li in enumerate(poly.loop_indices):
            if uv:
                layer.data[li].uv = uv[k]
                continue
            x, y, z = mesh.vertices[mesh.loops[li].vertex_index].co
            layer.data[li].uv = (x, y) if abs(n.z) > 0.7 else (y, z) if abs(n.x) > abs(n.y) else (x, z)
    for m in materials:
        mesh.materials.append(material(m))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
    bm.to_mesh(mesh)
    bm.free()
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=math.radians(32))
    return obj


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    color, rough, metal, _ = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if name == "lamp":
        b.inputs["Emission Color"].default_value = (1.0, 0.97, 0.90, 1)
        b.inputs["Emission Strength"].default_value = 9.0
    return m


def bake(obj):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    try:
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "METAL"
        scene.cycles.device = "GPU"
    except TypeError:
        scene.cycles.device = "CPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 6
    scene.cycles.sample_clamp_indirect = 4
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.0
    scene.world = world

    mesh = obj.data
    layer = mesh.uv_layers.new(name="light")
    mesh.uv_layers.active = layer
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0012, area_weight=0.2, correct_aspect=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    image = bpy.data.images.new("light", SIZE, SIZE, float_buffer=True)
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = image
        nt.nodes.active = node
    scene.render.bake.margin = 8
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True)
    a = np.empty(SIZE * SIZE * 4, np.float32)
    image.pixels.foreach_get(a)
    a = a.reshape(SIZE, SIZE, 4)
    np.save(OUT + "/light.npy", a[..., :3])
    lit = a[..., :3].max(2)
    print("LIGHT mean %.3f p50 %.3f p99 %.3f max %.3f covered %.2f" % (
        lit[lit > 0].mean(), np.median(lit[lit > 0]), np.percentile(lit, 99), lit.max(), (lit > 0).mean()))
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        for n in [n for n in nt.nodes if n.type == "TEX_IMAGE"]:
            nt.nodes.remove(n)


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    build_floor()
    build_ceiling()
    for side in (-1, 1):
        build_side(side)
    build_ends()
    build_poles()
    lit = [m for m in MATERIALS if m in piles and MATERIALS[m][3]]
    shell = to_mesh("shell", lit)
    bare = to_mesh("bare", ["chrome"])
    lamp = to_mesh("lamps", ["lamp"])
    build_strap()
    strap = to_mesh("strap", ["strap", "handle"])
    strap.hide_render = True
    glass = to_mesh("panes", ["glass"])
    glass.hide_render = True
    print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (shell, bare, lamp, strap, glass)})
    if os.environ.get("CHECK"):
        inside_out(shell)
        return
    if os.environ.get("PREVIEW"):
        preview()
        return
    inside_out(shell)
    bake(shell)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=OUT + "/car.glb", export_format="GLB", export_yup=True, export_materials="EXPORT",
                              export_animations=False, export_cameras=False, export_lights=False)
    print("GLB", round(os.path.getsize(OUT + "/car.glb") / 1e6, 2), "MB")


def inside_out(obj):
    """Counts faces that a passenger could only ever see from behind, per material."""
    from mathutils.bvhtree import BVHTree
    mesh = obj.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons])
    eyes = [Vector((x, z, y)) for x in (-0.6, 0.0, 0.6) for y in (0.35, 1.2, 1.9) for z in np.arange(-7.5, 7.6, 1.0)]
    bad = {}
    for p in mesh.polygons:
        c = p.center
        front = back = 0
        for e in sorted(eyes, key=lambda e: (e - c).length)[:14]:
            d = (c - e)
            hit = tree.ray_cast(e, d.normalized(), d.length + 0.01)
            if hit[2] == p.index:
                if d.dot(p.normal) < 0:
                    front += 1
                else:
                    back += 1
        if back > front:
            m = mesh.materials[p.material_index].name
            n, area, _ = bad.get(m, (0, 0, None))
            bad[m] = (n + 1, round(area + p.area, 3), tuple(round(v, 2) for v in c))
    print("INSIDE OUT", bad)


def preview():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1100, 720
    scene.view_settings.view_transform = "AgX"
    for i, (eye, look, lens) in enumerate((((0.25, 1.5, -2.6), (-0.15, 1.0, 3.0), 19), ((-0.9, 1.5, 1.2), (1.3, 1.2, 0.2), 20))):
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        cam.data.lens = lens
        cam.location = (eye[0], -eye[2], eye[1])
        d = Vector((look[0] - eye[0], -(look[2] - eye[2]), look[1] - eye[1]))
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(cam)
        scene.camera = cam
        scene.render.filepath = f"{OUT}/car-{i}.png"
        bpy.ops.render.render(write_still=True)


main()
