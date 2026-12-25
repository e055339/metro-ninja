"""Packs the baked light into an 8-bit picture. Usage: IN=light.npy TO=light.webp RANGE=2.6 Blender -b -P encode_light.py"""
import os

import bpy
import numpy as np

light = np.load(os.environ["IN"])
k = float(os.environ["RANGE"])
size = light.shape[0]


def smooth(a, radius=2, tolerance=0.16):
    """Averages each texel with near neighbours of like brightness, which removes grain but keeps shadow edges."""
    lum = np.maximum(a.mean(2), 1e-4)
    known = a.max(2) > 0
    level = np.log(lum)
    total, weight = np.zeros_like(a), np.zeros(a.shape[:2], np.float32)
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            other = np.roll(a, (dy, dx), (0, 1))
            there = np.roll(known, (dy, dx), (0, 1))
            gap = (np.roll(level, (dy, dx), (0, 1)) - level) / tolerance
            w = np.exp(-0.5 * gap * gap - (dx * dx + dy * dy) / (2 * radius)) * (there & known)
            total += other * w[..., None]
            weight += w
    return np.where(weight[..., None] > 0, total / np.maximum(weight, 1e-6)[..., None], a)


light = smooth(smooth(light))
v = np.clip(light / k, 0, 1)
srgb = np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 1e-8), 1 / 2.4) - 0.055)
px = np.ones((size, size, 4), np.float32)
px[..., :3] = srgb + (np.random.default_rng(1).random((size, size, 1)) - 0.5) / 255
im = bpy.data.images.new("light", size, size)
im.colorspace_settings.name = "Non-Color"
im.pixels.foreach_set(px.ravel())
im.file_format = "WEBP"
im.filepath_raw = os.environ["TO"]
bpy.context.scene.render.image_settings.file_format = "WEBP"
bpy.context.scene.render.image_settings.quality = 94
bpy.context.scene.view_settings.view_transform = "Raw"
im.save(filepath=os.environ["TO"], quality=94)
