"""Shared helpers for building people in Blender with MPFB. Run through build_people.py."""
import math
import os

import bpy
from bl_ext.user_default.mpfb.entities.clothes.mhclo import Mhclo
from bl_ext.user_default.mpfb.services.clothesservice import ClothesService
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

ASSETS = os.environ["MH_ASSETS"]


def asset(kind, name, ext="mhclo", folder=None):
    return os.path.join(ASSETS, kind, folder or name, f"{name}.{ext}")


def clear():
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.preferences.addon_enable(module="bl_ext.user_default.mpfb")


def create(macro, targets, skin, eyes="brown"):
    info = TargetService.get_default_macro_info_dict()
    race = macro.pop("race", {"asian": 1.0, "caucasian": 0.0, "african": 0.0})
    info.update(macro)
    info["race"] = race
    body = HumanService.create_human(macro_detail_dict=info, feet_on_ground=True)
    for name, weight in targets.items():
        for side in ("l-", "r-") if name.startswith("*") else ("",):
            full = side + name.lstrip("*")
            path = TargetService.target_full_path(full)
            if not path:
                raise SystemExit(f"no such target: {full}")
            TargetService.load_target(body, path, weight=weight, name=full)
    TargetService.bake_targets(body)
    lowest = min((body.matrix_world @ v.co).z for v in body.data.vertices if in_group(body, v, "body"))
    for v in body.data.vertices:
        v.co.z -= lowest
    HumanService.set_character_skin(asset("skins", skin[1], "mhmat", skin[0]), body, skin_type="GAMEENGINE", material_instances=False)
    return body


def in_group(obj, vertex, name):
    index = obj.vertex_groups[name].index
    return any(g.group == index and g.weight > 0.5 for g in vertex.groups)


def wear(body, kind, name, asset_type, folder=None):
    path = asset(kind, name, folder=folder)
    obj = HumanService.add_mhclo_asset(path, body, asset_type=asset_type, subdiv_levels=0, material_type="GAMEENGINE")
    obj["mhclo"] = path
    return obj


def refit(body, obj):
    mhclo = Mhclo()
    mhclo.load(obj["mhclo"])
    mhclo.clothes = obj
    ClothesService.fit_clothes_to_human(obj, body, mhclo, set_parent=False)


def studio(target_z, distance, lens, out, size=(700, 900), angle=0.0):
    scene = bpy.context.scene
    for o in [o for o in scene.objects if o.name.startswith("studio")]:
        bpy.data.objects.remove(o)
    world = scene.world or bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.8, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    for i, (x, y, z, power) in enumerate([(-1.5, -2, 2.8, 70), (1.8, -1.6, 2.4, 40), (0, 2, 2.6, 45)]):
        light = bpy.data.lights.new(f"studio{i}", "AREA")
        light.energy, light.size = power, 1.6
        o = bpy.data.objects.new(f"studio{i}", light)
        o.location = (x, y, z)
        o.rotation_euler = (math.atan2(math.hypot(x, y), z - 1.1), 0, math.atan2(x, -y) * 1.0)
        scene.collection.objects.link(o)
        aim = o.constraints.new("TRACK_TO")
        empty = bpy.data.objects.get("studio-aim") or bpy.data.objects.new("studio-aim", None)
        if empty.name not in scene.collection.objects:
            scene.collection.objects.link(empty)
        empty.location = (0, 0, 1.2)
        aim.target, aim.track_axis, aim.up_axis = empty, "TRACK_NEGATIVE_Z", "UP_Y"
    cam = bpy.data.objects.new("studio-cam", bpy.data.cameras.new("studio-cam"))
    cam.data.lens = lens
    cam.location = (math.sin(angle) * distance, -math.cos(angle) * distance, target_z)
    cam.rotation_euler = (math.pi / 2, 0, angle)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 24
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = out
    bpy.ops.render.render(write_still=True)
