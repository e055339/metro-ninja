"""Models the station platform outside the doors and bakes its lighting.
Usage: OUT=<dir> [SIZE=1024 SAMPLES=256] Blender -b -P build_platform.py
Placed as the car sees it once stopped: the middle door opens at z = 0, the platform lies toward +x."""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import MATERIALS, bake, box, decal, inside_out, piles, put, rod, to_mesh

OUT = os.environ["OUT"]
SIZE = int(os.environ.get("SIZE", 1024))
SAMPLES = int(os.environ.get("SAMPLES", 256))

EDGE, BACK, TOP = 1.62, 6.2, 2.95
FROM, TO = -11.0, 19.0
MID, LONG = (FROM + TO) / 2, TO - FROM
COLUMNS = (-9.4, -3.4, 3.4, 9.4, 15.4)
NAMES = (-6.6, 0.0, 6.4, 12.4)
POSTERS = (-8.9, -3.15, 3.15, 9.4, 15.6)
EYES = [(x, y, z) for x in (1.8, 3.2, 5.4) for y in (0.3, 1.5, 2.4) for z in np.arange(FROM + 0.5, TO, 1.5)]

MATERIALS.update({
    "wall": ((0.70, 0.71, 0.68), 0.4, 0, True),
    "ceiling": ((0.62, 0.63, 0.62), 0.7, 0, True),
    "tiles": ((0.40, 0.40, 0.38), 0.3, 0, True),
    "nosing": ((0.55, 0.55, 0.52), 0.6, 0, True),
    "tactile": ((0.75, 0.50, 0.03), 0.6, 0, True),
    "blue": ((0.012, 0.10, 0.40), 0.4, 0, True),
    "steel": ((0.52, 0.52, 0.51), 0.35, 0, True),
    "dark": ((0.025, 0.027, 0.03), 0.6, 0, True),
    "red": ((0.55, 0.03, 0.025), 0.4, 0, True),
    "poster": ((0.5, 0.45, 0.4), 0.4, 0, True),
    "name": ((0.65, 0.68, 0.72), 0.4, 0, True),
    "lamp": ((1, 1, 1), 0.5, 0, False),
})


def strip(material, x0, x1, y, down=False, step=1.0):
    """A flat run along the whole platform."""
    zs = np.linspace(FROM, TO, int(LONG / step) + 1)
    v = [(x, y, z) for z in zs for x in (x0, x1)]
    put(material, v, [(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1) for i in range(len(zs) - 1)], flip=down)


def on_wall(lift):
    """Flat against the back wall, u to the right as seen from the train."""
    return lambda u, v: (BACK - lift, v, u)


def panel(material, z, y, w, h, lift, tile=(0, 0, 1, 1)):
    at = on_wall(lift)
    decal(material, [at(z - w / 2, y - h / 2), at(z + w / 2, y - h / 2), at(z + w / 2, y + h / 2), at(z - w / 2, y + h / 2)], tile)


def build_floor():
    box("nosing", 0.20, 0.10, LONG, EDGE + 0.10, -0.05, MID)
    strip("tiles", EDGE + 0.20, 2.30, 0)
    strip("tactile", 2.30, 2.60, 0)
    strip("tiles", 2.60, BACK, 0)
    box("dark", 0.004, 0.10, LONG, BACK - 0.004, 0.05, MID)


def build_wall():
    zs = np.linspace(FROM, TO, 31)
    v = [(BACK, y, z) for z in zs for y in (0, 1.2, 2.4, TOP)]
    put("wall", v, [(i * 4 + j, i * 4 + j + 1, i * 4 + j + 5, i * 4 + j + 4) for i in range(30) for j in range(3)], flip=True)
    # Enamel panels, one joint every metre and a half.
    for z in np.arange(FROM + 1.5, TO, 1.5):
        box("dark", 0.003, 2.36, 0.007, BACK - 0.001, 1.2, z)
    box("dark", 0.003, 0.007, LONG, BACK - 0.001, 2.38, MID)
    box("blue", 0.012, 0.13, LONG, BACK - 0.006, 2.48, MID, 0)
    for i, z in enumerate(POSTERS):
        box("steel", 0.05, 1.02, 2.86, BACK - 0.025, 1.46, z, 0.008)
        k = (i * 2 + 1) % 6
        panel("poster", z, 1.46, 2.73, 0.91, 0.053, ((k % 2) / 2, (k // 2) / 3, (k % 2 + 1) / 2, (k // 2 + 1) / 3))
        bench(z)
    for z in NAMES:
        box("steel", 0.04, 0.74, 2.24, BACK - 0.02, 1.83, z, 0.008)
        panel("name", z, 1.83, 2.16, 0.675, 0.043)
    for z in (-5.05, 4.95, 11.0):
        box("red", 0.09, 0.62, 0.42, BACK - 0.045, 1.0, z, 0.012)
        box("steel", 0.012, 0.12, 0.10, BACK - 0.093, 1.12, z, 0.003)


def bench(z):
    """Perforated steel seats on two feet."""
    for s in (-1.5, -0.5, 0.5, 1.5):
        box("steel", 0.40, 0.030, 0.50, 5.80, 0.435, z + s * 0.54, 0.012)
        box("steel", 0.022, 0.30, 0.50, 6.02, 0.66, z + s * 0.54, 0.010)
    box("dark", 0.06, 0.05, 2.0, 5.84, 0.39, z)
    for s in (-0.8, 0.8):
        box("dark", 0.05, 0.38, 0.05, 5.84, 0.19, z + s)
        box("dark", 0.36, 0.02, 0.07, 5.82, 0.01, z + s)


def build_columns():
    for z in COLUMNS:
        rod("steel", [(4.7, y, z) for y in (0.0, 0.8, 1.6, 2.2, TOP)], 0.27, 28)
        rod("dark", [(4.7, y, z) for y in (0.0, 0.11)], 0.274, 28)
        rod("blue", [(4.7, y, z) for y in (2.2, 2.34)], 0.274, 28)


def build_ceiling():
    strip("ceiling", EDGE, BACK, TOP, down=True)
    # Fascia over the edge of the platform.
    box("ceiling", 0.12, 0.42, LONG, EDGE + 0.06, TOP - 0.21, MID, 0)
    box("blue", 0.125, 0.09, LONG, EDGE + 0.06, TOP - 0.36, MID, 0)
    for x in (2.75, 5.05):
        for z in np.arange(FROM + 1.3, TO, 2.5):
            box("dark", 0.22, 0.05, 2.42, x, TOP - 0.025, z)
            box("lamp", 0.17, 0.03, 2.36, x, TOP - 0.05, z)
    for z in (FROM - 0.15, TO + 0.15):
        box("dark", BACK - EDGE, TOP + 0.6, 0.3, (EDGE + BACK) / 2, TOP / 2 - 0.1, z)


def main():
    bpy.ops.wm.read_homefile(use_empty=True)
    build_floor()
    build_wall()
    build_columns()
    build_ceiling()
    shell = to_mesh("platform", [m for m in MATERIALS if m in piles and MATERIALS[m][3]])
    lamps = to_mesh("lamps", ["lamp"])
    glow = bpy.data.materials["lamp"].node_tree.nodes["Principled BSDF"]
    glow.inputs["Emission Strength"].default_value = float(os.environ.get("GLOW", 17))
    print("TRIS", {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (shell, lamps)})
    inside_out(shell, EYES)
    if os.environ.get("CHECK"):
        return
    bake(shell, OUT + "/platform.npy", SIZE, SAMPLES)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(filepath=OUT + "/platform.glb", export_format="GLB", export_yup=True, export_materials="EXPORT",
                              export_animations=False, export_cameras=False, export_lights=False)
    print("GLB", round(os.path.getsize(OUT + "/platform.glb") / 1e6, 2), "MB")


main()
