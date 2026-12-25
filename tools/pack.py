"""Shrinks a GLB without changing how it looks: normals, weights and texture coordinates in fewer bytes.
Usage: python3 pack.py in.glb out.glb"""
import json
import struct
import sys
from array import array

FLOAT, BYTE, UBYTE, USHORT = 5126, 5120, 5121, 5123


def read(path):
    blob = open(path, "rb").read()
    n = struct.unpack("<I", blob[12:16])[0]
    return json.loads(blob[20:20 + n]), blob[28 + n:]


def floats(doc, data, index):
    a = doc["accessors"][index]
    v = doc["bufferViews"][a["bufferView"]]
    width = {"VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    if v.get("byteStride") not in (None, width * 4):
        raise SystemExit("interleaved attributes are not expected here")
    start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return array("f", data[start:start + a["count"] * width * 4]), width


def byte_normals(values):
    out = bytearray()
    for i in range(0, len(values), 3):
        out += struct.pack("<4b", *(max(-127, min(127, round(c * 127))) for c in values[i:i + 3]), 0)
    return bytes(out)


def byte_weights(values):
    out = bytearray()
    for i in range(0, len(values), 4):
        w = [round(c * 255) for c in values[i:i + 4]]
        w[w.index(max(w))] += 255 - sum(w)
        out += bytes(w)
    return bytes(out)


def short_coords(values):
    return array("H", [round(c * 65535) for c in values]).tobytes()


def main(source, target):
    doc, data = read(source)
    chunks = [data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]] for v in doc["bufferViews"]]
    done, bytewise = set(), False
    for mesh in doc["meshes"]:
        for p in mesh["primitives"]:
            for name, index in p["attributes"].items():
                a = doc["accessors"][index]
                if index in done or a["componentType"] != FLOAT:
                    continue
                values, _ = floats(doc, data, index)
                view = doc["bufferViews"][a["bufferView"]]
                if name == "NORMAL":
                    chunks[a["bufferView"]], kind, bytewise = byte_normals(values), BYTE, True
                elif name.startswith("WEIGHTS"):
                    chunks[a["bufferView"]], kind = byte_weights(values), UBYTE
                elif name.startswith("TEXCOORD") and min(values) >= 0 and max(values) <= 1:
                    chunks[a["bufferView"]], kind = short_coords(values), USHORT
                else:
                    continue
                view["byteStride"] = 4
                a["componentType"], a["normalized"] = kind, True
                a.pop("min", None), a.pop("max", None)
                done.add(index)
    if bytewise:
        for key in ("extensionsUsed", "extensionsRequired"):
            doc[key] = sorted({*doc.get(key, []), "KHR_mesh_quantization"})
    out = bytearray()
    for view, chunk in zip(doc["bufferViews"], chunks):
        out += b"\0" * (-len(out) % 4)
        view["byteOffset"], view["byteLength"] = len(out), len(chunk)
        out += chunk
    out += b"\0" * (-len(out) % 4)
    doc["buffers"] = [{"byteLength": len(out)}]
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(target, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(out)))
        f.write(struct.pack("<I4s", len(text), b"JSON") + text)
        f.write(struct.pack("<I4s", len(out), b"BIN\0") + out)


main(*sys.argv[1:3])
