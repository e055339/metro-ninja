"""Shapes, materials and light baking shared by the car and the platform.
Coordinates follow the game: x across the car, y up, z along it."""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

# name: (linear colour, roughness, metal, lit by the baked map). Whoever builds fills this in.
MATERIALS = {}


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


def bake(obj, path, size, samples):
    """Bakes the light falling on obj and saves it as an array of linear colour."""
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
    scene.cycles.samples = samples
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
    image = bpy.data.images.new("light", size, size, float_buffer=True)
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = image
        nt.nodes.active = node
    scene.render.bake.margin = 8
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True)
    a = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(a)
    a = a.reshape(size, size, 4)
    np.save(path, a[..., :3])
    lit = a[..., :3].max(2)
    print("LIGHT mean %.3f p50 %.3f p99 %.3f max %.3f covered %.2f" % (
        lit[lit > 0].mean(), np.median(lit[lit > 0]), np.percentile(lit, 99), lit.max(), (lit > 0).mean()))
    for slot in obj.material_slots:
        nt = slot.material.node_tree
        for n in [n for n in nt.nodes if n.type == "TEX_IMAGE"]:
            nt.nodes.remove(n)


def inside_out(obj, eyes):
    """Counts faces that could only ever be seen from behind, per material. eyes are in game coordinates."""
    from mathutils.bvhtree import BVHTree
    mesh = obj.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons])
    eyes = [Vector((x, -z, y)) for x, y, z in eyes]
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
