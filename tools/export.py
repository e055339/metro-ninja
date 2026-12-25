"""Expressions, skeleton and GLB export for a finished person."""
import os

import bmesh
import bpy
import numpy as np

import garment as G
import human as H
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

UNITS = os.path.join(os.path.dirname(TargetService.target_full_path("nose-point-up")), "..", "expression", "units", "asian")

# Each game expression is a mix of the add-on's single-muscle shapes.
FACES = {
    "open": {"mouth-open": 1.0},
    "blink": {"eye-left-closure": 1.0, "eye-right-closure": 1.0},
    "browDown": {"eyebrows-left-down": 1.0, "eyebrows-right-down": 1.0, "nose-compression": 0.4},
    "browUp": {"eyebrows-left-up": 0.8, "eyebrows-right-up": 0.8, "eyebrows-left-inner-up": 0.7, "eyebrows-right-inner-up": 0.7,
               "eye-left-opened-up": 0.8, "eye-right-opened-up": 0.8},
    "grin": {"mouth-corner-puller": 1.0, "mouth-parling": 0.5, "eye-left-slit": 0.35, "eye-right-slit": 0.35},
    "grimace": {"mouth-retraction": 0.9, "mouth-parling": 0.7, "nose-compression": 0.8, "mouth-depression": 0.4},
}


def coords(mesh):
    a = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", a)
    return a


def add_faces(body, parts):
    base = {o.name: coords(o.data) for o in parts}
    shapes = {}
    for face, mix in FACES.items():
        for unit, weight in mix.items():
            path = os.path.join(UNITS, unit + ".target.gz")
            if not os.path.exists(path):
                raise SystemExit("no such expression: " + path)
            TargetService.load_target(body, path, weight=weight, name=unit)
        keys = body.data.shape_keys.key_blocks
        rest = np.empty(len(body.data.vertices) * 3, np.float32)
        keys[0].data.foreach_get("co", rest)
        moved = rest.copy()
        for unit, weight in mix.items():
            k = np.empty_like(rest)
            keys[unit].data.foreach_get("co", k)
            moved += (k - rest) * weight
        for o in parts:
            H.refit(body, o)
        shapes[face] = {body.name: moved, **{o.name: coords(o.data) for o in parts}}
        body.shape_key_clear()
        body.data.vertices.foreach_set("co", rest)
    tuck_teeth(next(o for o in parts if o["kind"] == "teeth"), base, shapes)
    for o in parts:
        o.data.vertices.foreach_set("co", base[o.name])
    for o in [body, *parts]:
        now = coords(o.data)
        if max(np.abs(s[o.name] - now).max() for s in shapes.values()) < 1e-4:
            continue
        o.shape_key_add(name="Basis")
        for face in FACES:
            o.shape_key_add(name=face).data.foreach_set("co", shapes[face][o.name])


def tuck_teeth(teeth, base, shapes, back=0.006):
    """The add-on's jaw drops its teeth through the lip: hold the upper row still and set both further in."""
    rest = base[teeth.name].reshape(-1, 3)
    lower = rest[:, 2] < np.median(rest[:, 2])
    for moved in shapes.values():
        now = moved[teeth.name].reshape(-1, 3)
        delta = now - rest
        delta[~lower] = 0
        now[:] = rest + delta * 0.7
        now[:, 1] += back
    rest[:, 1] += back


def front_teeth(teeth, depth=0.026):
    """Nobody ever sees the molars."""
    bm = bmesh.new()
    bm.from_mesh(teeth.data)
    front = min(v.co.y for v in bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > front + depth], context="VERTS")
    bm.to_mesh(teeth.data)
    bm.free()
    print("teeth", len(teeth.data.polygons))


def retouch_eyes(eyes):
    """Smaller, darker irises, so some white shows between narrow lids."""
    im = G.base_image(eyes)
    a = G.pixels(im)
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    out = a.copy()
    for cx, cy in ((0.707, 0.703), (0.291, 0.289)):
        dx, dy = x / w - cx, y / h - cy
        r = np.hypot(dx, dy)
        k = 1 + 0.3 * np.clip((0.19 - r) / 0.08, 0, 1)
        near = r < 0.19
        sx = np.clip(((cx + dx * k) * w).astype(int), 0, w - 1)
        sy = np.clip(((cy + dy * k) * h).astype(int), 0, h - 1)
        out[near] = a[sy[near], sx[near]]
        iris = r < 0.092
        tone = out[iris][:, :3].mean(1, keepdims=True)
        out[iris, :3] = tone * np.array([1.0, 0.8, 0.66]) * 1.25
    G.put(im, out)


def darken(obj, factor):
    im = G.base_image(obj)
    a = G.pixels(im)
    a[..., :3] *= factor
    G.put(im, a)


def raise_all(objects, by):
    for o in objects:
        for v in o.data.vertices:
            v.co.z += by
        if o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks:
                for d in k.data:
                    d.co.z += by


def strip_helpers(body, hidden):
    """hidden names the groups that ready-made clothes say they cover."""
    index = body.vertex_groups["body"].index
    under = [body.vertex_groups[n].index for n in hidden]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    layer = bm.verts.layers.deform.active
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v[layer].get(index, 0) < 0.5 or any(v[layer].get(u, 0) > 0.5 for u in under)], context="VERTS")
    bm.to_mesh(body.data)
    bm.free()


def only_bones(obj, rig):
    bones = {b.name for b in rig.data.bones}
    for g in [g for g in obj.vertex_groups if g.name not in bones]:
        obj.vertex_groups.remove(g)


def bind(obj, rig, bone):
    obj.vertex_groups.clear()
    obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig


def shrink(obj, limit):
    im = G.base_image(obj)
    if im and max(im.size) > limit:
        k = limit / max(im.size)
        im.scale(int(im.size[0] * k), int(im.size[1] * k))
        im.pack()


def finish(body, parts, clothes, shoes, path, sole=0.0, skin_size=2048, cloth_size=1024):
    """parts are add-on pieces on the head; clothes follow the body; shoes, or anything naming a bone, move as one piece."""
    for kind, o in parts.items():
        o["kind"] = kind
    retouch_eyes(parts["eyes"])
    darken(parts["teeth"], 0.62)
    hidden = [m.vertex_group for m in body.modifiers if m.type == "MASK" and m.vertex_group != "body"]
    add_faces(body, list(parts.values()))
    front_teeth(parts["teeth"])
    raise_all([body, *parts.values(), *clothes, *shoes], sole)
    for m in [m for m in body.modifiers if m.type == "MASK"]:
        body.modifiers.remove(m)
    rig = HumanService.add_builtin_rig(body, "game_engine")
    for o in parts.values():
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        bind(o, rig, "head")
    for o in clothes:
        G.follow(o, body, rig)
    for o in shoes:
        bind(o, rig, o.get("bone") or ("foot_l" if o.name.endswith("-l") else "foot_r"))
    strip_helpers(body, hidden)
    if clothes:
        G.hide_under(body, clothes, margin=0.012 if hidden else 0.03)
    only_bones(body, rig)
    names = {body: "skin", **{o: k for k, o in parts.items()}}
    for m in {s.material for o in [body, *parts.values(), *clothes, *shoes] for s in o.material_slots}:
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > 2048:
                n.image.scale(2048, 2048)
    for o, n in names.items():
        o.name = n
    shrink(body, skin_size)
    for o in parts.values():
        shrink(o, 512 if o["kind"] != "hair" else 1024)
    for o in clothes:
        shrink(o, cloth_size)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [rig, body, *parts.values(), *clothes, *shoes]:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
        export_image_format="WEBP", export_image_quality=86, export_animations=False, export_morph=True,
        export_morph_normal=False, export_try_sparse_sk=True, export_skins=True, export_all_influences=False,
        export_def_bones=False, export_tangents=False)
    print("GLB", os.path.basename(path), round(os.path.getsize(path) / 1e6, 2), "MB")
    return rig
