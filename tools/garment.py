"""Cuts clothes out of the body's outer shell, then drapes them with cloth simulation."""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector


def shell(body, name, group="helper-tights", cuts=2):
    """A copy of the body's garment shell, fine enough to cut and fold."""
    index = body.vertex_groups[group].index
    inside = {v.index for v in body.data.vertices if any(g.group == index and g.weight > 0.5 for g in v.groups)}
    bm = bmesh.new()
    remap = {i: bm.verts.new(body.data.vertices[i].co) for i in inside}
    for p in body.data.polygons:
        if all(v in inside for v in p.vertices):
            bm.faces.new([remap[v] for v in p.vertices])
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True, smooth=0.6)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def cut(obj, outside):
    """Removes everything where outside(co) > 0, leaving a clean edge along the zero line."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    value = {v: outside(v.co) for v in bm.verts}
    fresh = set()
    for e in [e for e in bm.edges]:
        a, b = e.verts
        fa, fb = value[a], value[b]
        if fa * fb >= 0:
            continue
        t = fa / (fa - fb)
        if t < 0.08:
            value[a] = 0.0
            fresh.add(a)
        elif t > 0.92:
            value[b] = 0.0
            fresh.add(b)
        else:
            _, v = bmesh.utils.edge_split(e, a, t)
            value[v] = 0.0
            fresh.add(v)
    for f in bm.faces[:]:
        on = [v for v in f.verts if v in fresh]
        if len(on) == 2 and not any(set(e.verts) == set(on) for e in f.edges):
            bmesh.utils.face_split(f, on[0], on[1])
    dead = [f for f in bm.faces if sum(value[v] for v in f.verts) > 1e-9]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    # Straighten the hem so the cut does not follow the grid.
    for _ in range(14):
        border = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in bm.verts if v.is_boundary}
        moved = {v: v.co.lerp((n[0].co + n[1].co) / 2, 0.5) for v, n in border.items() if len(n) == 2}
        for v, co in moved.items():
            v.co = co
    bm.to_mesh(obj.data)
    bm.free()


def loosen(obj, amount):
    obj.data.update()
    normals = [n.vector.copy() for n in obj.data.vertex_normals]
    for v, n in zip(obj.data.vertices, normals):
        v.co += n * amount(v.co)


def collider(body):
    """The bare body, without the add-on's helper shapes, as something for cloth to rest on."""
    index = body.vertex_groups["body"].index
    keep = {v.index for v in body.data.vertices if any(g.group == index and g.weight > 0.5 for g in v.groups)}
    mesh = body.data.copy()
    obj = bpy.data.objects.new("collider", mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mesh.shape_keys:
        obj.shape_key_clear()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in keep], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    solid(obj)
    return obj


def solid(obj, thickness=0.004):
    obj.modifiers.new("c", "COLLISION")
    obj.collision.thickness_outer = thickness
    obj.collision.cloth_friction = 12


def unsolid(obj):
    for m in [m for m in obj.modifiers if m.type == "COLLISION"]:
        obj.modifiers.remove(m)


def drape(obj, pinned, frames=50, shrink=0.0, stiffness=12, bending=0.3, mass=0.18):
    group = obj.vertex_groups.new(name="pin")
    for v in obj.data.vertices:
        w = pinned(v.co)
        if w > 0:
            group.add([v.index], w, "REPLACE")
    m = obj.modifiers.new("cloth", "CLOTH")
    s = m.settings
    s.quality = 8
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = stiffness
    s.shear_stiffness = stiffness * 0.5
    s.bending_stiffness = bending
    s.vertex_group_mass = "pin"
    s.shrink_min = shrink
    m.collision_settings.distance_min = 0.004
    m.collision_settings.collision_quality = 4
    m.collision_settings.use_self_collision = False
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    m.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    graph = bpy.context.evaluated_depsgraph_get()
    settled = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    obj.modifiers.remove(m)
    old = obj.data
    obj.data = settled
    bpy.data.meshes.remove(old)
    obj.vertex_groups.clear()
    scene.frame_set(1)


def hem(obj, thickness=0.0022):
    """Turns the edge in so cloth does not look paper thin."""
    m = obj.modifiers.new("s", "SOLIDIFY")
    m.thickness = thickness
    m.offset = -1
    m.use_rim_only = True
    m.use_even_offset = True
    apply(obj, m)


def apply(obj, modifier):
    bpy.context.view_layer.objects.active = obj
    with bpy.context.temp_override(object=obj, active_object=obj):
        bpy.ops.object.modifier_apply(modifier=modifier.name)


def thin(obj, ratio):
    m = obj.modifiers.new("d", "DECIMATE")
    m.ratio = ratio
    apply(obj, m)


def unwrap(obj, centre, tile):
    """Wraps cloth round a vertical axis so the weave keeps one scale all over."""
    mesh = obj.data
    layer = mesh.uv_layers.get("UVMap") or mesh.uv_layers.new(name="UVMap")
    for p in mesh.polygons:
        c = p.center
        cx, cy = centre(c)
        base = math.atan2(c.x - cx, -(c.y - cy))
        for li in p.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            a = math.atan2(co.x - cx, -(co.y - cy))
            if a - base > math.pi:
                a -= 2 * math.pi
            elif base - a > math.pi:
                a += 2 * math.pi
            layer.data[li].uv = (a * 0.17 / tile, co.z / tile)


def follow(obj, body, rig):
    """Copies the body's bone weights so the clothes move with it."""
    for m in list(obj.modifiers):
        obj.modifiers.remove(m)
    obj.vertex_groups.clear()
    m = obj.modifiers.new("w", "DATA_TRANSFER")
    m.object = body
    m.use_vert_data = True
    m.data_types_verts = {"VGROUP_WEIGHTS"}
    m.vert_mapping = "POLYINTERP_NEAREST"
    m.layers_vgroup_select_src = "ALL"
    m.layers_vgroup_select_dst = "NAME"
    bones = {b.name for b in rig.data.bones}
    for g in body.vertex_groups:
        if g.name in bones and g.name not in obj.vertex_groups:
            obj.vertex_groups.new(name=g.name)
    apply(obj, m)
    for g in [g for g in obj.vertex_groups if g.name not in bones]:
        obj.vertex_groups.remove(g)
    obj.parent = rig
    a = obj.modifiers.new("Armature", "ARMATURE")
    a.object = rig


def image(name, rgb):
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(name, w, h)
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    im.pixels = px.ravel()
    im.pack()
    return im


def normals(height, strength):
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-gx, -gy, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def rib_knit(size=512, ribs=22):
    rng = np.random.default_rng(1)
    y, x = np.mgrid[0:size, 0:size] / size
    rib = np.abs(np.sin(x * math.pi * ribs)) ** 0.6
    stitch = 0.5 + 0.5 * np.sin((y * 90 + 0.25 * np.sin(x * math.pi * 2 * ribs)) * math.pi * 2)
    h = rib * 0.8 + stitch * 0.12 + rng.random((size, size)) * 0.05
    tone = 0.83 + 0.09 * rib + rng.random((size, size)) * 0.02
    return np.dstack([tone, tone * 0.99, tone * 0.955]), normals(h, 1.9)


def plaid(size=512, ground=(0.17, 0.2, 0.27), bands=()):
    rng = np.random.default_rng(2)
    y, x = np.mgrid[0:size, 0:size]
    twill = ((x + y) % 6 < 3).astype(np.float32)
    out = np.ones((size, size, 3), np.float32) * ground
    for start, width, color, weight in bands:
        for axis, mask in ((x, twill), (y, 1 - twill)):
            on = ((axis >= start * size) & (axis < (start + width) * size)).astype(np.float32) * weight * (0.45 + 0.4 * mask)
            out = out * (1 - on[..., None]) + np.array(color) * on[..., None]
    out *= 0.94 + 0.09 * twill[..., None] + 0.05 * rng.random((size, size, 1))
    return out, normals(twill * 0.5 + rng.random((size, size)) * 0.25, 0.9)


def cloth_material(name, albedo, normal, roughness=0.88):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = False
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = roughness
    for rgb, target, data in ((albedo, "Base Color", False), (normal, "Normal", True)):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image(f"{name}-{'n' if data else 'c'}", rgb)
        if data:
            tex.image.colorspace_settings.name = "Non-Color"
            bump = nt.nodes.new("ShaderNodeNormalMap")
            nt.links.new(tex.outputs[0], bump.inputs["Color"])
            nt.links.new(bump.outputs[0], bsdf.inputs[target])
        else:
            nt.links.new(tex.outputs[0], bsdf.inputs[target])
    return m


def hide_under(body, garments, margin):
    """Deletes skin well inside a garment, so it cannot poke through when he moves."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    bm.from_mesh(body.data)
    covered = set()
    for g in garments:
        gm = bmesh.new()
        gm.from_mesh(g.data)
        tree = BVHTree.FromBMesh(gm)
        kd = _kd([v.co.copy() for v in gm.verts if v.is_boundary])
        for v in bm.verts:
            if v in covered or kd.find(v.co)[2] < margin:
                continue
            _, facing, _, _ = tree.ray_cast(v.co - v.normal * 0.002, v.normal, 0.06)
            # Skin that merely faces a garment, like the inside of an arm, sees its outer side.
            if facing is not None and facing.dot(v.normal) > 0.25:
                covered.add(v)
        gm.free()
    dead = [f for f in bm.faces if all(v in covered for v in f.verts)]
    print("skin hidden", len(dead), "of", len(bm.faces))
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(body.data)
    bm.free()


def _kd(points):
    from mathutils.kdtree import KDTree
    if not points:
        return None
    kd = KDTree(len(points))
    for i, p in enumerate(points):
        kd.insert(Vector(p), i)
    kd.balance()
    return kd


def piece_heights(obj):
    """Per vertex, the average height of the separate piece of cloth it belongs to, three times over."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    out = np.zeros((len(bm.verts), 3), np.float32)
    seen = set()
    for start in bm.verts:
        if start.index in seen:
            continue
        piece, todo = [], [start]
        seen.add(start.index)
        while todo:
            v = todo.pop()
            piece.append(v)
            for e in v.link_edges:
                o = e.other_vert(v)
                if o.index not in seen:
                    seen.add(o.index)
                    todo.append(o)
        out[[v.index for v in piece]] = sum(v.co.z for v in piece) / len(piece)
    bm.free()
    return out


def positions(obj, size, values=None):
    """For each texel, where on the model it lands: (size, size, 3), nan where nothing does.
    values swaps the vertex positions for any other three numbers per vertex."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    uv = mesh.uv_layers.active.data
    out = np.full((size, size, 3), np.nan, np.float32)
    for t in mesh.loop_triangles:
        p = np.array([uv[i].uv[:] for i in t.loops]) * size
        w = np.array([mesh.vertices[i].co[:] for i in t.vertices]) if values is None else values[list(t.vertices)]
        lo = np.maximum(np.floor(p.min(0)).astype(int) - 1, 0)
        hi = np.minimum(np.ceil(p.max(0)).astype(int) + 2, size)
        if (hi <= lo).any():
            continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
        a, b, c = p
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / area
        v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / area
        n = 1 - u - v
        pad = 1.0 / max(1.0, abs(area) ** 0.5)
        ok = (u >= -pad) & (v >= -pad) & (n >= -pad)
        co = u[..., None] * w[0] + v[..., None] * w[1] + n[..., None] * w[2]
        block = out[lo[1]:hi[1], lo[0]:hi[0]]
        block[ok] = co[ok]
    return out


def base_image(obj):
    for slot in obj.material_slots:
        for node in slot.material.node_tree.nodes:
            if node.type == "TEX_IMAGE" and node.image and any(l.to_socket.name == "Base Color" for o in node.outputs for l in o.links):
                return node.image


def pixels(im):
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def put(im, a):
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel())
    im.update()
    im.pack()


def slippers(body, sole=0.018):
    """Blue and white bathroom slippers, shaped round his own feet. Lifts nothing: call before raising the body."""
    index = body.vertex_groups["body"].index
    skin = [v.co.copy() for v in body.data.vertices if v.co.z < 0.12 and any(g.group == index and g.weight > 0.5 for g in v.groups)]
    parts = []
    for side in (1, -1):
        foot = [c for c in skin if c.x * side > 0]
        outline = _outline([(c.x, c.y) for c in foot if c.z < 0.045], 0.009)
        bm = bmesh.new()
        rings = []
        for z, grow in ((-sole, -0.003), (-sole * 0.8, 0.0), (-sole * 0.45, 0.0), (-sole * 0.42, -0.0015), (-0.003, 0.0), (0.0005, -0.003), (-0.002, -0.009)):
            ring = []
            cx = sum(p[0] for p in outline) / len(outline)
            cy = sum(p[1] for p in outline) / len(outline)
            for x, y in outline:
                d = math.hypot(x - cx, y - cy)
                k = (d + grow) / d
                lift = 0.006 * max(0.0, (-0.13 - y) / 0.07)
                ring.append(bm.verts.new((cx + (x - cx) * k, cy + (y - cy) * k, z + lift)))
            rings.append(ring)
        n = len(outline)
        faces = []
        for r, (a, b) in enumerate(zip(rings, rings[1:])):
            for i in range(n):
                f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
                f.material_index = 0 if r < 3 else 1
        bm.faces.new(list(reversed(rings[0]))).material_index = 0
        bm.faces.new(rings[-1]).material_index = 1
        # The strap: the foot's own cross sections, a little larger.
        steps, bend = 13, 19
        grid = []
        for i in range(steps):
            y = -0.052 - 0.078 * i / (steps - 1)
            near = [c for c in foot if abs(c.y - y) < 0.011]
            left, right = min(c.x for c in near) - 0.005, max(c.x for c in near) + 0.005
            row = []
            for j in range(bend):
                a = math.pi * j / (bend - 1)
                x = (left + right) / 2 - math.cos(a) * (right - left) / 2
                over = [c.z for c in near if abs(c.x - x) < 0.012]
                z = max(over) + 0.0055 if over else 0.004
                z = 0.0 if j in (0, bend - 1) else max(0.008, z)
                ridge = 0.0012 * abs(math.sin(i * math.pi / 2))
                row.append([x, y - 0.018 * math.sin(a), z + ridge])
            grid.append(row)
        for _ in range(3):
            for row in grid:
                zs = [p[2] for p in row]
                for j in range(1, bend - 1):
                    row[j][2] = max(row[j][2] * 0.4 + (zs[j - 1] + zs[j + 1]) * 0.3, zs[j] - 0.002)
        for lift, flip in ((0.0, True), (0.0042, False)):
            vs = [[bm.verts.new((x, y, z + (lift if 0 < j < bend - 1 else 0))) for j, (x, y, z) in enumerate(row)] for row in grid]
            for i in range(steps - 1):
                for j in range(bend - 1):
                    q = [vs[i][j], vs[i][j + 1], vs[i + 1][j + 1], vs[i + 1][j]]
                    bm.faces.new(q if flip else q[::-1]).material_index = 0
            if lift == 0.0:
                under = vs
        for i in (0, steps - 1):
            for j in range(bend - 1):
                bm.faces.new((under[i][j], under[i][j + 1], vs[i][j + 1], vs[i][j])).material_index = 0
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new("slipper")
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new("slipper-l" if side > 0 else "slipper-r", mesh)
        bpy.context.scene.collection.objects.link(obj)
        parts.append(obj)
    blue = plain("slipper-blue", (0.03, 0.12, 0.42), 0.42)
    white = plain("slipper-white", (0.78, 0.8, 0.8), 0.5)
    for o in parts:
        o.data.materials.append(blue)
        o.data.materials.append(white)
    return parts


def plain(name, color, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = roughness
    return m


def _outline(points, grow, count=44):
    """A smooth loop round a set of 2D points."""
    cx = sum(p[0] for p in points) / len(points)
    ys = [p[1] for p in points]
    cy = (min(ys) + max(ys)) / 2
    out = []
    for i in range(count):
        a = 2 * math.pi * i / count
        dx, dy = math.cos(a), math.sin(a)
        reach = max((p[0] - cx) * dx + (p[1] - cy) * dy for p in points) + grow
        out.append((a, reach))
    loop = []
    for i, (a, r) in enumerate(out):
        b, q = out[(i + 1) % count]
        # Where neighbouring support lines meet is a corner of the hull.
        det = math.sin(b - a)
        x = (r * math.sin(b) - q * math.sin(a)) / det
        y = (q * math.cos(a) - r * math.cos(b)) / det
        loop.append((cx + x, cy + y))
    for _ in range(2):
        loop = [((loop[i - 1][0] + 2 * p[0] + loop[(i + 1) % count][0]) / 4, (loop[i - 1][1] + 2 * p[1] + loop[(i + 1) % count][1]) / 4) for i, p in enumerate(loop)]
    return loop


def nylon(size=512):
    rng = np.random.default_rng(4)
    y, x = np.mgrid[0:size, 0:size]
    weave = np.where((x // 4 + y // 4) % 2 == 0, np.sin((x % 4) / 4 * math.pi), np.sin((y % 4) / 4 * math.pi))
    # Soft dents, as cloth has when a bag is stuffed.
    t = np.mgrid[0:size, 0:size] / size * 2 * math.pi
    dents = sum(np.sin(a * t[1] + b * t[0] + c) / k for a, b, c, k in ((2, 1, 0.3, 1), (-1, 3, 1.9, 1.3), (3, -2, 4.1, 1.8), (5, 4, 2.2, 3)))
    return weave * 0.12 + dents * 1.6 + rng.random((size, size)) * 0.06


def _bag(name, size, centre, square=5.0, taper=0.0, bulge=0.0):
    """A stuffed bag: a rounded box, narrower at the top, swelling at its outer face."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=9, use_grid_fill=True)
    for v in bm.verts:
        n = v.co.normalized()
        k = (abs(n.x) ** square + abs(n.y) ** square + abs(n.z) ** square) ** (-1 / square)
        p = n * k
        wide = 1 - taper * max(0.0, p.z) ** 2
        deep = 1 - taper * 0.9 * max(0.0, p.z) ** 2
        out = bulge * max(0.0, 1 - p.x * p.x) * max(0.0, 1 - p.z * p.z) if p.y > 0 else 0.0
        v.co = (centre[0] + p.x * wide * size[0] / 2, centre[1] + p.y * deep * size[1] / 2 + out, centre[2] + p.z * size[2] / 2)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _band(name, path, across, width, thickness):
    """A flat strap along a path; across gives its broad direction at each point."""
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(path):
        way = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        a = across(i / (len(path) - 1))
        a = (a - way * a.dot(way)).normalized()
        n = way.cross(a).normalized()
        w = width(i / (len(path) - 1)) / 2
        rows.append([bm.verts.new(p + a * (w * u) + n * (thickness * v)) for u, v in ((-1, 0), (-0.92, 0.5), (0.92, 0.5), (1, 0), (0.92, -0.5), (-0.92, -0.5))])
    for a, b in zip(rows, rows[1:]):
        for j in range(6):
            bm.faces.new((a[j], a[(j + 1) % 6], b[(j + 1) % 6], b[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def backpack(body, clothes):
    """An overfull school bag, with straps laid over the shoulders of whoever wears it."""
    from mathutils.bvhtree import BVHTree
    index = body.vertex_groups["body"].index
    bm = bmesh.new()
    bm.from_mesh(body.data)
    layer = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[layer].get(index, 0) < 0.5], context="VERTS")
    for c in clothes:
        bm.from_mesh(c.data)
    tree = BVHTree.FromBMesh(bm)
    top = max(v.co.z for v in bm.verts)
    shoulder = top * 0.83
    back = max((tree.ray_cast(Vector((x, 0.6, z)), Vector((0, -1, 0)))[0] or Vector((0, 0.1, 0))).y for x in (-0.08, 0, 0.08) for z in (shoulder - 0.05, shoulder - 0.2, shoulder - 0.35))
    bm.free()
    mid = shoulder - 0.17
    main = _bag("pack", (0.33, 0.2, 0.52), (0, back + 0.105, mid), taper=0.16, bulge=0.03)
    pocket = _bag("pack", (0.26, 0.1, 0.25), (0, back + 0.225, mid - 0.1), square=4.0, taper=0.1, bulge=0.018)
    sides = [_bag("pack", (0.06, 0.13, 0.2), (s * 0.165, back + 0.1, mid - 0.13), square=3.5) for s in (1, -1)]
    line = lambda w, h, y, z, n=40: [Vector((w / 2 * math.copysign(abs(math.cos(a)) ** 0.45, math.cos(a)), y, z + h * math.sin(a) ** 0.6 if a % math.pi else z)) for a in (math.pi * i / (n - 1) for i in range(n))]
    zips = [
        _band("pack", line(0.332, 0.255, back + 0.13, mid), lambda t: Vector((0, 1, 0)), lambda t: 0.013, 0.006),
        _band("pack", line(0.255, 0.11, back + 0.262, mid - 0.09), lambda t: Vector((0, 1, 0)), lambda t: 0.01, 0.01),
    ]
    straps = []
    for s in (1, -1):
        path = [Vector((s * 0.06, back + 0.02, shoulder + 0.02))]
        centre = Vector((s * 0.1, 0.0, shoulder - 0.1))
        for i in range(18):
            t = i / 17
            a = math.radians(38 + 190 * t)
            way = Vector((s * (0.0 + 0.42 * max(0.0, t - 0.55)), math.cos(a), math.sin(a))).normalized()
            hit = tree.ray_cast(centre + way * 0.45, -way, 0.45)[0]
            if hit:
                path.append(hit + way * 0.007)
        path.append(Vector((s * 0.15, back + 0.03, mid - 0.2)))
        for _ in range(3):
            path = [path[0], *[(a + b * 2 + c) / 4 for a, b, c in zip(path, path[1:], path[2:])], path[-1]]
        straps.append(_band("pack", path, lambda t, s=s: Vector((1, 0, s * 0.15)), lambda t: 0.062 - 0.034 * max(0.0, min(1.0, (t - 0.62) * 8)), 0.011))
    straps.append(_band("pack", [Vector((0.045 * math.cos(a), back + 0.05, shoulder + 0.075 + 0.05 * math.sin(a))) for a in (math.pi * i / 10 for i in range(11))], lambda t: Vector((0, 1, 0)), lambda t: 0.022, 0.006))

    height = nylon()
    tone = 0.93 + 0.05 * (height - height.min()) / (height.max() - height.min())
    cloth = lambda name, c: cloth_material(name, tone[..., None] * np.array(c), normals(height, 0.7), 0.62)
    navy, trim = cloth("pack-main", (0.05, 0.13, 0.25)), cloth("pack-trim", (0.045, 0.05, 0.06))
    zipper = plain("pack-zip", (0.35, 0.36, 0.36), 0.4)
    out = []
    for o, m in [(main, navy), (pocket, navy), *[(p, trim) for p in sides], *[(z, zipper) for z in zips], *[(p, trim) for p in straps]]:
        o.data.materials.append(m)
        unwrap(o, lambda c: (0, back + 0.1), 0.16)
        for p in o.data.polygons:
            p.use_smooth = True
        out.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in out:
        o.select_set(True)
    bpy.context.view_layer.objects.active = main
    bpy.ops.object.join()
    main.name = "backpack"
    main["bone"] = "spine_03"
    return [main]
