"""Builds the realistic passengers. Usage: MH_ASSETS=<makehuman assets> OUT=<dir> Blender -b -P build_people.py"""
import os
import sys

from math import cos, sin

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export as X
import garment as G
import human as H

OUT = os.environ["OUT"]


def smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def noise(shape, seed, cells):
    """Smooth random values 0..1 with the given number of cells along each side."""
    rng = np.random.default_rng(seed)
    grid = rng.random((cells[0] + 1, cells[1] + 1))
    y = np.linspace(0, cells[0] - 1e-6, shape[0])
    x = np.linspace(0, cells[1] - 1e-6, shape[1])
    yi, xi = y.astype(int), x.astype(int)
    fy, fx = (y - yi)[:, None], (x - xi)[None]
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    g = lambda a, b: grid[np.ix_(yi + a, xi + b)]
    return (g(0, 0) * (1 - fx) + g(0, 1) * fx) * (1 - fy) + (g(1, 0) * (1 - fx) + g(1, 1) * fx) * fy


def thin_hair(hair, crown_z, crown_y, grey):
    """Greys the hair and lets it go on top, leaving the horseshoe."""
    im = G.base_image(hair)
    a = G.pixels(im)
    h, w = a.shape[:2]
    where = G.positions(hair, w)
    if h != w:
        raise SystemExit("hair texture is not square")
    lum = a[..., :3].mean(2, keepdims=True)
    streak = noise((h, w), 3, (6, 160))[..., None]
    tone = lum * 1.5 + 0.10 + 0.30 * grey * (0.35 + streak)
    a[..., :3] = tone * np.array([1.0, 0.985, 0.96])
    x, y, z = where[..., 0], where[..., 1], where[..., 2]
    out = np.nan_to_num(np.sqrt((x / 0.072) ** 2 + ((y - crown_y) / 0.105) ** 2 + (np.minimum(0, z - crown_z) / 0.055) ** 2), nan=2.0)
    keep = np.clip((out - 0.86) / 0.30, 0, 1)
    strand = noise((h, w), 5, (5, 210))
    a[..., 3] *= np.clip(keep * 1.6 - strand * (1 - keep) * 1.5, 0.0, 1)
    G.put(im, a)


def uncle():
    H.clear()
    body = H.create(
        dict(gender=1.0, age=0.8, muscle=0.42, weight=0.72, proportions=0.45, height=0.42),
        {"stomach-tone-decr": 0.7, "stomach-pregnant-incr": 0.28, "head-round": 0.35, "head-age-incr": 0.55,
         "*eye-bag-incr": 0.8, "mouth-angles-down": 0.35, "neck-double-incr": 0.6, "nose-scale-horiz-incr": 0.35,
         "*cheek-volume-incr": 0.25, "*ear-scale-incr": 0.35},
        ("old_asian_male", "old_asian_male"),
    )
    parts = {
        "eyes": H.wear(body, "eyes", "low-poly", "Eyes"),
        "brows": H.wear(body, "eyebrows", os.environ.get("BROW", "eyebrow009"), "Eyebrows"),
        "lashes": H.wear(body, "eyelashes", "eyelashes01", "Eyelashes"),
        "teeth": H.wear(body, "teeth", "teeth_base", "Teeth"),
        "hair": H.wear(body, "hair", "short04", "Hair"),
    }
    zs = [v.co.z for v in parts["hair"].data.vertices]
    ys = [v.co.y for v in parts["hair"].data.vertices]
    print("hair box z", min(zs), max(zs), "y", min(ys), max(ys))
    thin_hair(parts["hair"], max(zs) - 0.045, (min(ys) + max(ys)) / 2 - 0.02, grey=0.8)
    if os.environ.get("FAST"):
        return body, parts, [], []

    rest = G.collider(body)

    # Shorts: elastic waist, knee length, wide legs.
    shorts = G.shell(body, "shorts")
    G.cut(shorts, lambda c: max(c.z - 0.885, 0.475 - c.z))
    G.loosen(shorts, lambda c: 0.006 + 0.026 * min(1.0, max(0.0, (0.80 - c.z) / 0.25)))
    G.drape(shorts, lambda c: 1.0 if c.z > 0.845 else 0.0, frames=45, stiffness=18, bending=0.6)

    # Tank top: low neck, wide armholes, hem hanging over the shorts.
    def outside_top(c):
        x = abs(c.x)
        drop = 1.165 if c.y < -0.01 else 1.255
        neck = 0.078 * (1 - ((x / 0.078) ** 2 + (min(0.0, c.z - drop - 0.10) / 0.10) ** 2) ** 0.5)
        arm = x - (0.125 + max(0.0, 1.17 - c.z) * 0.62)
        return max(neck, arm, 0.775 - c.z)

    top = G.shell(body, "tank")
    G.cut(top, outside_top)
    G.loosen(top, lambda c: 0.005 + 0.022 * min(1.0, max(0.0, (1.12 - c.z) / 0.22)))
    G.solid(shorts, 0.006)
    G.drape(top, lambda c: 1.0 if c.z > 1.235 else 0.0, frames=50, stiffness=14, bending=0.15)
    G.unsolid(shorts)
    bpy.data.objects.remove(rest)

    knit = G.cloth_material("tank", *G.rib_knit())
    check = G.cloth_material("shorts", *G.plaid(bands=[
        (0.08, 0.16, (0.62, 0.64, 0.66), 0.8), (0.42, 0.05, (0.75, 0.2, 0.17), 0.9), (0.62, 0.2, (0.06, 0.09, 0.16), 0.9)]))
    for g, m in ((top, knit), (shorts, check)):
        G.thin(g, 0.5)
        g.data.materials.clear()
        g.data.materials.append(m)
        G.hem(g)
        smooth(g)
    G.unwrap(top, lambda c: (0, -0.02), 0.11)
    G.unwrap(shorts, lambda c: ((0.11 if c.x > 0 else -0.11) if c.z < 0.76 else 0, -0.01), 0.12)
    shoes = G.slippers(body)
    for s in shoes:
        smooth(s)
    print("faces", len(top.data.polygons), len(shorts.data.polygons), len(body.data.polygons))
    return body, parts, [top, shorts], shoes


def recolour(obj, change, above=None, below=None):
    """change(rgb, value) edits a garment's picture in place, or change(rgb, value, where) for a printed cloth.
    above limits it to pieces worn higher than that, and below(rgb, value) sees to the rest."""
    im = G.base_image(obj)
    a = G.pixels(im)
    value = a[..., :3].mean(2, keepdims=True)
    size = a.shape[0]
    new = change(a[..., :3], value, G.positions(obj, size)) if getattr(change, "printed", False) else change(a[..., :3], value)
    if above is not None:
        worn = G.positions(obj, size, G.piece_heights(obj))[..., :1]
        new = np.where(worn > above, new, below(a[..., :3], value) if below else a[..., :3])
    a[..., :3] = new
    G.put(im, a)


def tee(color):
    """Paints the blue sample T-shirt one plain colour, logo and orange piping included."""
    def change(rgb, value):
        r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
        blue = (b > r * 1.6) & (b - r > 0.12)
        shade = np.where(blue, b / 0.6, 0.0)
        near = blue.copy()
        for _ in range(60):
            grown = shade.copy()
            for axis, by in ((0, 1), (0, -1), (1, 1), (1, -1)):
                grown = np.maximum(grown, np.roll(shade, by, axis) * 0.999)
            orange = (r > b * 1.05) | ((np.abs(r - b) < 0.12) & (value[..., 0] > 0.45))
            fill = ~near & orange & (grown > 0)
            shade[fill] = grown[fill]
            near |= fill
        out = rgb.copy()
        out[near] = np.clip(shade[near, None], 0.25, 1.25) * np.array(color)
        return out
    return change


def tint(gain):
    return lambda rgb, value: rgb * np.array(gain)


def dye(color, keep=0.35):
    """One colour throughout, with the pattern of the cloth kept only faintly."""
    def change(rgb, value):
        weave = 1 - keep + keep * value / max(float(value.mean()), 1e-3)
        return np.clip(np.array(color) * weave, 0, 1)
    return change


def printed(paint):
    """A cloth pattern laid out in space, so it runs on across seams. paint(where) gives a colour per texel."""
    def change(rgb, value, where):
        shade = np.clip(value / max(float(np.median(value)), 1e-3), 0.55, 1.35)
        return np.clip(np.nan_to_num(paint(where), nan=0.5) * shade, 0, 1)
    change.printed = True
    return change


def floral(ground, petals, cell=0.062):
    """Big loose blossoms with leaves, the kind sold by the roll at the market."""
    def paint(where):
        out = np.ones_like(where) * np.array(ground)
        base = np.floor(np.nan_to_num(where) / cell)
        best = np.full(where.shape[:2], 9.0)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    c = base + (dx, dy, dz)
                    h = [np.abs(np.sin(c @ np.array(k)) * 43758.5453) % 1 for k in ((12.9, 78.2, 37.7), (93.9, 67.3, 21.1), (45.1, 13.7, 97.2), (71.7, 31.3, 54.9))]
                    mid = (c + 0.5 + 0.55 * (np.dstack(h[:3]) - 0.5)) * cell
                    d = where - mid
                    r = np.linalg.norm(d, axis=2)
                    turn = np.arctan2(d[..., 2], d[..., 0] + d[..., 1]) + h[3] * 6.3
                    size = cell * (0.36 + 0.2 * h[1])
                    leaf = (r < size * (0.7 + 0.75 * np.abs(np.cos(turn * 1.5)) ** 3)) & (h[2] < 0.62)
                    out[leaf & (r < best * 2.2)] = (0.16, 0.34, 0.2)
                    bloom = r < size * (0.66 + 0.26 * np.abs(np.cos(turn * 2.5)))
                    pick = np.array(petals)[(h[0] * len(petals)).astype(int) % len(petals)]
                    tone = pick * (0.72 + 0.4 * np.clip(r / size, 0, 1))[..., None]
                    out = np.where(bloom[..., None], tone, out)
                    out = np.where((r < size * 0.2)[..., None], np.array((0.92, 0.75, 0.3)), out)
                    best = np.minimum(best, r)
        return out
    return paint


def uniform(shirt, trousers, belt=0.52):
    """A tucked-in shirt over darker trousers; belt is the share of the garment's height where they meet."""
    def paint(where):
        x, z = where[..., 0], where[..., 2]
        low, high = np.nanmin(z), np.nanmax(z)
        above = (z > low + (high - low) * belt) | (np.abs(x) > 0.27)
        return np.where(above[..., None], np.array(shirt), np.array(trousers))
    return paint


def checked(ground, bands, tile=0.075):
    """Woven checks: bands are (start, width, colour, strength) as fractions of the tile."""
    def paint(where):
        x, y, z = where[..., 0], where[..., 1], where[..., 2]
        sleeve = np.abs(x) > 0.2
        # Down a sleeve held out at forty-five degrees, along and across the arm.
        across = np.where(sleeve, y * 1.3, np.arctan2(x, -y) * 0.155)
        along = np.where(sleeve, (np.abs(x) - z) * 0.707, z)
        out = np.ones_like(where) * np.array(ground)
        for start, width, color, strength in bands:
            for t in (across, along):
                f = (np.nan_to_num(t) / tile) % 1
                on = ((f >= start) & (f < start + width))[..., None] * strength * 0.6
                out = out * (1 - on) + np.array(color) * on
        return out
    return paint


def black_hair(level=0.55):
    return lambda rgb, value: value * level * np.array([1.0, 0.96, 0.94])


# name: macro shape, small shapes, skin, hair, brows, clothes, shoes, colour edits
PEOPLE = {
    "office-lady": dict(
        macro=dict(gender=0.0, age=0.56, muscle=0.45, weight=0.45, height=0.45, proportions=0.6),
        shape={"head-oval": 0.4}, skin="middleage_asian_female", hair=("bob01", black_hair(0.8)), brow="eyebrow010",
        clothes=[("female_elegantsuit01", None)], shoes="shoes04"),
    "student": dict(
        macro=dict(gender=1.0, age=0.36, muscle=0.42, weight=0.38, height=0.58, proportions=0.6),
        shape={"head-oval": 0.3}, skin="young_asian_male", hair=("short01", black_hair(0.8)), brow="eyebrow012",
        clothes=[("male_casualsuit04", tee((0.32, 0.36, 0.33)))], shoes="shoes05"),
    "salaryman": dict(
        macro=dict(gender=1.0, age=0.6, muscle=0.42, weight=0.58, height=0.5, proportions=0.5),
        shape={"head-square": 0.3, "*eye-bag-incr": 0.4}, skin="middleage_asian_male", hair=("short02", black_hair(0.5)), brow="eyebrow012",
        clothes=[("male_elegantsuit01", None)], shoes="shoes03"),
    "girl": dict(
        macro=dict(gender=0.0, age=0.4, muscle=0.42, weight=0.4, height=0.5, proportions=0.65),
        shape={"head-oval": 0.5}, skin="young_asian_female", hair=("long01", black_hair(0.55)), brow="eyebrow011",
        clothes=[("female_casualsuit01", tee((0.80, 0.74, 0.62)))], shoes="shoes06"),
    "auntie": dict(
        macro=dict(gender=0.0, age=0.8, muscle=0.4, weight=0.72, height=0.36, proportions=0.4),
        shape={"head-round": 0.5, "*eye-bag-incr": 0.5, "head-age-incr": 0.4, "neck-double-incr": 0.5},
        skin="old_asian_female", hair=("afro01", dye((0.115, 0.115, 0.12), 0.6)), brow="eyebrow003",
        clothes=[("male_casualsuit03", dye((0.44, 0.33, 0.47)))], shoes="shoes01"),
}


PEOPLE.update({
    "loud": dict(
        macro=dict(gender=0.0, age=0.7, muscle=0.42, weight=0.7, height=0.42, proportions=0.42),
        shape={"head-round": 0.45, "*cheek-volume-incr": 0.4, "neck-double-incr": 0.4, "*eye-bag-incr": 0.3},
        skin="middleage_asian_female", hair=("afro01", dye((0.16, 0.075, 0.05), 0.55)), brow="eyebrow006",
        clothes=[("male_casualsuit03", printed(floral((0.80, 0.74, 0.70), [(0.74, 0.16, 0.28), (0.84, 0.42, 0.5), (0.5, 0.2, 0.46)])), dye((0.13, 0.13, 0.16), 0.6))], shoes="shoes02"),
    "caller": dict(
        macro=dict(gender=1.0, age=0.54, muscle=0.5, weight=0.55, height=0.49, proportions=0.5),
        shape={"head-square": 0.45, "*cheek-volume-decr": 0.3, "chin-width-incr": 0.4},
        skin="middleage_asian_male", hair=("short04", black_hair(0.7)), brow="eyebrow009",
        clothes=[("male_elegantsuit01", tint((1.15, 1.5, 2.35)))], shoes="shoes01"),
    "snacker": dict(
        macro=dict(gender=1.0, age=0.44, muscle=0.35, weight=0.95, height=0.5, proportions=0.4),
        shape={"head-round": 0.7, "*cheek-volume-incr": 0.6, "neck-double-incr": 0.6, "stomach-pregnant-incr": 0.35},
        skin="young_asian_male", hair=("short02", black_hair(0.45)), brow="eyebrow012",
        clothes=[("male_casualsuit04", tee((0.72, 0.33, 0.12)), None)], shoes="shoes05"),
    "backpack": dict(
        macro=dict(gender=1.0, age=0.33, muscle=0.4, weight=0.42, height=0.6, proportions=0.6),
        shape={"head-oval": 0.35, "*ear-scale-incr": 0.35}, skin="young_asian_male", hair=("short01", black_hair(0.6)), brow="eyebrow004",
        clothes=[("male_casualsuit01", printed(uniform((0.80, 0.82, 0.84), (0.075, 0.09, 0.15))))], shoes="shoes05"),
    "pole": dict(
        macro=dict(gender=0.0, age=0.5, muscle=0.45, weight=0.5, height=0.55, proportions=0.6),
        shape={"head-oval": 0.5, "*cheek-volume-decr": 0.25}, skin="young_asian_female", hair=("ponytail01", tint((0.75, 0.62, 0.55))), brow="eyebrow011",
        clothes=[("male_casualsuit05", dye((0.60, 0.45, 0.27), 0.75), None)], shoes="shoes06"),
    "spreader": dict(
        macro=dict(gender=1.0, age=0.68, muscle=0.5, weight=0.84, height=0.52, proportions=0.42),
        shape={"head-square": 0.5, "neck-double-incr": 0.5, "stomach-pregnant-incr": 0.4, "*eye-bag-incr": 0.6, "nose-scale-horiz-incr": 0.4},
        skin="middleage_asian_male", hair=("short04", dye((0.2, 0.195, 0.19), 1.0)), brow="eyebrow009",
        clothes=[("male_casualsuit03", printed(checked((0.62, 0.56, 0.44), [(0.05, 0.3, (0.32, 0.2, 0.13), 0.9), (0.48, 0.06, (0.62, 0.16, 0.12), 1.0), (0.66, 0.16, (0.2, 0.26, 0.3), 0.8)])), dye((0.27, 0.26, 0.24), 0.6))], shoes="shoes01"),
    "shaker": dict(
        macro=dict(gender=1.0, age=0.4, muscle=0.42, weight=0.36, height=0.56, proportions=0.6),
        shape={"head-oval": 0.4, "*cheek-volume-decr": 0.4, "chin-width-decr": 0.3},
        skin="young_asian_male", hair=("short03", dye((0.15, 0.098, 0.062), 0.85)), brow="eyebrow004",
        clothes=[("male_casualsuit02", dye((0.10, 0.10, 0.115), 0.1), dye((0.36, 0.38, 0.42), 1.0))], shoes="shoes06"),
})


def dressed(name):
    spec = PEOPLE[name]
    H.clear()
    body = H.create(dict(spec["macro"]), spec["shape"], (spec["skin"], spec["skin"]))
    parts = {
        "eyes": H.wear(body, "eyes", "low-poly", "Eyes"),
        "brows": H.wear(body, "eyebrows", spec["brow"], "Eyebrows"),
        "lashes": H.wear(body, "eyelashes", "eyelashes01", "Eyelashes"),
        "teeth": H.wear(body, "teeth", "teeth_base", "Teeth"),
        "hair": H.wear(body, "hair", spec["hair"][0], "Hair"),
    }
    recolour(parts["hair"], spec["hair"][1])
    clothes = []
    for item, change, *rest in spec["clothes"]:
        o = H.wear(body, "clothes", item, "Clothes")
        if change:
            whole = "elegantsuit" in item or item == "male_casualsuit01"
            recolour(o, change, above=None if whole else 0.85, below=rest[0] if rest else None)
        clothes.append(o)
    clothes.append(H.wear(body, "clothes", spec["shoes"], "Clothes"))
    return body, parts, clothes, G.backpack(body, clothes) if name == "backpack" else []


def limb(objects, groups, transform, name):
    """Cuts the part of each object that hangs on the given bones and stands it in the game camera's frame."""
    out = []
    for o in objects:
        ids = {o.vertex_groups[g].index for g in groups if g in o.vertex_groups}
        bm = bmesh.new()
        bm.from_mesh(o.data)
        layer = bm.verts.layers.deform.active
        out_of_reach = [v for v in bm.verts if sum(w for g, w in v[layer].items() if g in ids) < 0.5]
        bmesh.ops.delete(bm, geom=out_of_reach, context="VERTS")
        if not bm.faces:
            bm.free()
            continue
        mesh = o.data.copy()
        bm.to_mesh(mesh)
        bm.free()
        for v in mesh.vertices:
            v.co = transform @ v.co
        piece = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(piece)
        out.append(piece)
    return out


def clench(objects, rig, side, amount):
    """Straightens the elbow and closes the fist by carrying each vertex with the bones that hold it."""
    head = lambda n: rig.data.bones[n].head_local.copy()
    elbow = head(f"lowerarm_{side}")
    upper = (elbow - head(f"upperarm_{side}")).normalized()
    fore = (head(f"hand_{side}") - elbow).normalized()
    swing = Quaternion().slerp(fore.rotation_difference(upper), 0.85).to_matrix().to_4x4()
    straight = Matrix.Translation(elbow) @ swing @ Matrix.Translation(-elbow)
    along = (head(f"middle_01_{side}") - head(f"hand_{side}")).normalized()
    across = (head(f"index_01_{side}") - head(f"pinky_01_{side}")).normalized()
    palm = along.cross(across).normalized()
    if palm.dot(head(f"thumb_03_{side}") - head(f"thumb_01_{side}")) < 0:
        palm.negate()
    across = (across - along * across.dot(along)).normalized()
    turned = swing.to_3x3()
    ahead, out, down = turned @ along, turned @ across, turned @ palm
    curl = lambda a: ahead * cos(a) + down * sin(a)
    ways = {f: [curl(1.4 * amount), curl(3.05 * amount), curl(4.0 * amount)] for f in ("index", "middle", "ring", "pinky")}
    # The thumb folds over the front of the closed fingers.
    ways["thumb"] = [ahead * 0.7 + down * 0.75 + out * 0.3, ahead * 0.5 + down * 0.45 - out * 0.75, ahead * 0.05 + down * 0.1 - out]
    moves = {f"lowerarm_{side}": straight, f"hand_{side}": straight}
    for finger, goals in ways.items():
        carried = straight.copy()
        for n, goal in enumerate(goals, 1):
            bone = rig.data.bones[f"{finger}_0{n}_{side}"]
            p = carried @ bone.head_local
            tip = head(f"{finger}_0{n + 1}_{side}") if n < 3 else bone.tail_local
            now = carried.to_3x3() @ (tip - bone.head_local)
            bend = now.rotation_difference(goal).to_matrix().to_4x4()
            carried = Matrix.Translation(p) @ bend @ Matrix.Translation(-p) @ carried
            moves[bone.name] = carried.copy()
    for o in objects:
        by = {o.vertex_groups[b].index: m for b, m in moves.items() if b in o.vertex_groups}
        for v in o.data.vertices:
            total = sum(g.weight for g in v.groups) or 1
            co = Vector((0, 0, 0))
            for g in v.groups:
                co += (by[g.group] @ v.co if g.group in by else v.co) * (g.weight / total)
            if v.groups:
                v.co = co
    return straight, down


def player():
    """The player's own right arm and right leg, as still models."""
    H.clear()
    body = H.create(dict(gender=1.0, age=0.42, muscle=0.55, weight=0.45, height=0.55, proportions=0.6), {}, ("young_asian_male", "young_asian_male"))
    suit = H.wear(body, "clothes", "male_casualsuit02", "Clothes")
    recolour(suit, tee((0.40, 0.46, 0.54)), above=0.85)
    shoes = H.wear(body, "clothes", "shoes05", "Clothes")
    for m in [m for m in body.modifiers if m.type == "MASK"]:
        body.modifiers.remove(m)
    rig = X.HumanService.add_builtin_rig(body, "game_engine")
    for o in (suit, shoes):
        G.follow(o, body, rig)
    X.strip_helpers(body, [])
    X.only_bones(body, rig)
    G.hide_under(body, [suit, shoes], margin=0.015)
    straight, palm = clench([body, suit], rig, "r", 1.0)
    bones = rig.data.bones
    fingers = [b.name for b in bones if b.name.endswith("_r") and b.name.split("_")[0] in ("index", "middle", "ring", "pinky", "thumb")]
    knuckle = straight @ bones["middle_01_r"].head_local
    ahead = (knuckle - bones["upperarm_r"].head_local).normalized()
    up = (-palm - ahead * (-palm).dot(ahead)).normalized()
    right = ahead.cross(up)
    turn = Matrix((right, ahead, up)).to_4x4()
    arm = limb([body, suit], ["upperarm_r", "lowerarm_r", "hand_r", *fingers], turn @ Matrix.Translation(-knuckle), "arm")
    kick = Matrix(((-1, 0, 0), (0, 0, -1), (0, -1, 0))).to_4x4()
    foot = (bones["foot_r"].head_local + bones["ball_r"].head_local) / 2
    foot.z = 0
    leg = limb([body, suit, shoes], ["thigh_r", "calf_r", "foot_r", "ball_r"], kick @ Matrix.Translation(-foot), "leg")
    keep = [*arm, *leg]
    for o in [o for o in bpy.data.objects if o not in keep]:
        bpy.data.objects.remove(o)
    for o in keep:
        o.vertex_groups.clear()
        X.shrink(o, 1024)
        smooth(o)
    bpy.ops.object.select_all(action="SELECT")
    path = f"{OUT}/player.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_image_format="WEBP",
                              export_image_quality=86, export_animations=False, export_skins=False, export_morph=False)
    print("GLB player", round(os.path.getsize(path) / 1e6, 2), "MB", [(o.name, len(o.data.vertices)) for o in keep])


def main():
    name = os.environ["WHO"]
    if name == "player":
        return player()
    if name == "uncle":
        body, parts, clothes, shoes = uncle()
        sole, skin = 0.02, 2048
    else:
        body, parts, clothes, shoes = dressed(name)
        lowest = min(v.co.z for o in clothes for v in o.data.vertices)
        sole, skin = -lowest, 1024
    if os.environ.get("VIEWS"):
        H.studio(0.85, 3.6, 70, f"{OUT}/{name}-body.png")
        H.studio(1.45, 1.1, 85, f"{OUT}/{name}-face.png", angle=0.3)
        H.studio(1.2, 2.2, 70, f"{OUT}/{name}-back.png", angle=2.5)
        for o in [o for o in bpy.data.objects if o.name.startswith("studio")]:
            bpy.data.objects.remove(o)
    X.finish(body, parts, clothes, shoes, f"{OUT}/{name}.glb", sole=sole, skin_size=skin)


main()
