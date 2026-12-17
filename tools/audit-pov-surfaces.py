"""Measure obstacle tops and building roofs in the delivered scene without textures."""

import importlib.util
import json
import logging
import math
import os
from pathlib import Path
import re
import struct
import sys

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
logging.disable(logging.CRITICAL)
spec = importlib.util.spec_from_file_location("map_release", ROOT / "tools/prepare-map-release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
surface = release.surface
ROOF = re.compile(r"roof|shingle|thatched|terracottamoss", re.I)
PROP = re.compile(r"rcrate|crate|container|barrel|pallet|sandbag|haybale|(?:^|_)box(?:_|\d|$)|obstacle", re.I)
ROOF_TRIM = re.compile(r"support|interior|underside|ceiling|skirt", re.I)
FOOD = re.compile(r"decal|caustic|capsuleglow|filledapples|filledoranges|crate_0_fish", re.I)
COMPONENT = re.compile(
    r'def Mesh "[^"\n]+"\s*\([^)]*?prepend references\s*=\s*@([^@]+)@[^)]*\)\s*\{'
    r'\s*(?:uniform token\[\] xformOpOrder[^\n]*\n\s*)?float3 xformOp:translate\s*=\s*\(([^)]+)\)',
    re.I,
)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def semantic_tag(name):
    if FOOD.search(name):
        return "other"
    if PROP.search(name):
        return "prop"
    if ROOF.search(name) and not ROOF_TRIM.search(name):
        return "roof"
    return "other"


def origins(folder):
    found = {}
    for file in folder.glob("*.usda"):
        for asset, translate in COMPONENT.findall(file.read_text(encoding="utf-8-sig")):
            x, y, z = (float(v) / 100 for v in translate.split(","))
            key = tuple(round(v, 2) for v in (x, z, -y))
            found.setdefault(key, set()).add(semantic_tag(Path(asset).stem))
    return {key: next(iter(tags)) for key, tags in found.items() if len(tags) == 1}


def geometry_only(path, source_origins, output):
    """Retain mesh buffers and transforms, ignoring images in the Blender audit."""
    if path.suffix == ".glb":
        with path.open("rb") as original:
            magic, version, _, size, kind = struct.unpack("<4s4I", original.read(20))
            assert (magic, version, kind) == (b"glTF", 2, 0x4E4F534A), path
            model = json.loads(original.read(size))
            length, kind = struct.unpack("<2I", original.read(8))
            assert kind == 0x004E4942, path
            output.with_suffix(".bin").write_bytes(original.read(length))
        model["buffers"][0]["uri"] = output.with_suffix(".bin").name
    else:
        model = read(path)
        for buffer in model["buffers"]:
            buffer["uri"] = os.path.relpath(path.parent / buffer["uri"], output.parent).replace("\\", "/")
    for key in ("images", "textures", "samplers"):
        model.pop(key, None)
    model["materials"] = [{key: mat[key] for key in ("name", "doubleSided") if key in mat}
                          for mat in model.get("materials", [])]
    remaining_extensions = {"KHR_draco_mesh_compression", "EXT_mesh_gpu_instancing"}
    for key in ("extensionsUsed", "extensionsRequired"):
        if key in model:
            model[key] = [ext for ext in model[key] if ext in remaining_extensions]
    # External maps are flattened on export. Ascent has some parented models,
    # so only compare root-node translations with source world positions.
    roots = {node for scene in model["scenes"] for node in scene["nodes"]}
    for index, node in enumerate(model["nodes"]):
        if "mesh" not in node or index not in roots or "translation" not in node:
            continue
        tag = source_origins.get(tuple(round(v, 2) for v in node["translation"]), "other")
        if tag != "other":
            node["name"] = f"StratLab_{tag}_{index}"
    release.write_json(output, model)


def collision_volumes(map_id, native_folder, native, bounds):
    if map_id == "ascent":
        authored = surface.authored_collision()
        return surface.make_bvh((), collision=authored["unwalkable"])
    path, = [p for p in native_folder.glob("*.usda") if re.fullmatch(native + r"_BV_?Pawn", p.stem, re.I)]
    before = set(bpy.data.objects)
    release.load_usd(path, visible=False, materials=False)
    volumes = []
    for obj in set(bpy.data.objects) - before:
        if obj.type != "MESH":
            continue
        names = tuple(release.ancestry(obj))
        if any(release.COLLISION["unwalkable"].search(name) for name in names):
            volumes.append((obj, obj.matrix_world.copy(), names))
    return release.build_tree(volumes, bounds, volumes=True)[0]


def audit(map_id, output):
    folder = ROOT / "public/maps" / map_id
    ascent = map_id == "ascent"
    scene = folder / ("ascent-source.gltf" if ascent else "scene.glb")
    grid = read(ROOT / "src/ascent-surfaces.json" if ascent else folder / "placement.json")
    if ascent:
        native = "Ascent"
        native_folder = release.EXTRACT / "fmodel-current/Output/Exports/ShooterGame/Content/Maps/Ascent"
        projection = dict(xMultiplier=.007, zMultiplier=-.007, xOffset=.813895, zOffset=.573242)
    else:
        native = read(release.CHECK / map_id / "reference.json")["en"]["mapUrl"].rsplit("/", 1)[-1]
        native_folder = release.EXTRACT / "standard-maps/ShooterGame/Content/Maps" / native
        projection = next(row for row in read(ROOT / "src/released-maps.json") if row["id"] == map_id)
    clearance = read(folder / "pov-clearance.json")
    effects = set(read(ROOT / "src/viewer/map-procedural-materials.json").get(map_id, ()))
    model = output.with_suffix(".gltf")
    geometry_only(scene, origins(native_folder), model)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(model)) == {"FINISHED"}, model
    entries = release.visual_entries()
    x0, z0, step, width, depth = (grid[k] for k in ("x0", "z0", "step", "width", "depth"))
    low = min(min(v) for v in grid["cells"].values()) / 100 - 2
    high = max(max(v) for v in grid["cells"].values()) / 100 + 5
    bounds = (x0, x0 + width * step, z0, z0 + depth * step, low, high)
    candidates = set()
    roof_shells = {}
    categories = {"roof": 0, "prop": 0}
    for obj, matrix, _ in entries:
        if obj.name.startswith("StratLab_roof_"):
            source_tag = "roof"
        elif obj.name.startswith("StratLab_prop_"):
            source_tag = "prop"
        else:
            source_tag = "other"
        materials = [slot.material.name for slot in obj.material_slots if slot.material]
        recognized = {semantic_tag(m) for m in materials} | {source_tag}
        if recognized == {"other"}:
            continue
        box = [matrix @ Vector(p) for p in obj.bound_box]
        lo_x, hi_x = min(p.x for p in box), max(p.x for p in box)
        lo_z, hi_z = min(-p.y for p in box), max(-p.y for p in box)
        bottom, top = min(p.z for p in box), max(p.z for p in box)
        if bottom > high or top < low:
            continue
        if source_tag == "roof":
            # Compound roof assets can include lower interior geometry.
            roof_shells[obj.name] = top - min(1.5, max(.35, (top - bottom) * .4))
        for kind in ("roof", "prop"):
            categories[kind] += int(kind in recognized)
        for iz in range(max(0, math.ceil((lo_z - .02 - z0) / step)), min(depth, math.floor((hi_z + .02 - z0) / step) + 1)):
            for ix in range(max(0, math.ceil((lo_x - .02 - x0) / step)), min(width, math.floor((hi_x + .02 - x0) / step) + 1)):
                candidates.add(iz * width + ix)

    def classify(obj, material):
        key = re.sub(r"\.\d+$", "", material)
        if key in effects or FOOD.search(key):
            return None
        kind = semantic_tag(key)
        if kind == "roof":
            return ("roof", low)
        if obj.name in roof_shells and not re.search(r"Floor|Walkway|Interior|Ceiling", key, re.I):
            return ("roof", roof_shells[obj.name])
        if surface.decorative(key):
            return None
        if surface.UNSUITABLE_SUPPORT.search(key):
            return ("solid", low)
        if kind == "prop" or obj.name.startswith("StratLab_prop_"):
            return ("prop", low)
        return ("floor", low)

    tree, tags = release.build_tree(entries, bounds, classify_face=classify)
    assert tree is not None, map_id
    forbidden = collision_volumes(map_id, native_folder, native, bounds)
    image = bpy.data.images.load(str(folder / "minimap.png"), check_existing=True)
    iw, ih = image.size
    alpha = image.pixels[:][3::4]
    roofs, props, near_ceiling = {}, {}, {}
    existing_unsupported = {}
    correction = read(ROOT / "src/map-standing-corrections.json").get(map_id, {})
    if correction.get("revision") == clearance["revision"]:
        for row in correction["cells"]:
            key = round((row["z"] - z0) / step) * width + round((row["x"] - x0) / step)
            existing_unsupported.setdefault(key, set()).update(row.get("unsupportedCm", ()))

    def confirmed_footprint(x, y, z):
        supported = 0
        for dx, dz in ((-.12, 0), (.12, 0), (0, -.12), (0, .12)):
            at = Vector((x + dx, y + .07, z + dz))
            p, normal, face, _ = tree.ray_cast(at, surface.DOWN, .15)
            if p is None or normal.y < .64 or tags[face][0] not in {"prop", "floor"}:
                continue
            if tree.ray_cast(at, surface.UP, surface.HEIGHT - .07)[0] is None:
                supported += 1
        return supported >= 2

    for key in sorted(candidates):
        iz, ix = divmod(key, width)
        x, z = x0 + ix * step, z0 + iz * step
        u = z * projection["xMultiplier"] + projection["xOffset"]
        v = x * projection["zMultiplier"] + projection["zOffset"]
        if not (0 <= u < 1 and 0 <= v < 1 and alpha[(ih - 1 - int(v * ih)) * iw + int(u * iw)] >= .5):
            continue
        roof_y, prop_y, ceiling_y = set(), set(), set()
        for point, normal, face in surface.hits(tree, (x, high, z), surface.DOWN, high - low):
            tag, threshold = tags[face]
            cm = round(point.y * 100)
            if tag == "roof" and point.y >= threshold and normal.y > .15:
                roof_y.add(cm)
            elif tag == "prop" and normal.y >= .64 and cm not in existing_unsupported.get(key, ()):
                if (surface.standing_clear(tree, x, point.y, z)
                    and not (forbidden and surface.inside_unwalkable(forbidden, x, point.y, z))
                    and confirmed_footprint(x, point.y, z)):
                    prop_y.add(cm)
                    overhead = tree.ray_cast(point + Vector((0, .9, 0)), surface.UP, 2.05)[0]
                    if overhead is not None:
                        ceiling_y.add(round(overhead.y * 100))
        if roof_y:
            roofs[str(key)] = sorted(roof_y)
        if prop_y:
            props[str(key)] = sorted(y for y in prop_y if all(abs(y - roof) > 12 for roof in roof_y))
            if not props[str(key)]:
                del props[str(key)]
        if ceiling_y:
            near_ceiling[str(key)] = sorted(ceiling_y)
    report = {"mapId": map_id, "revision": clearance["revision"], "roof": roofs, "props": props,
              "ceilings": near_ceiling, "sourceObjects": categories, "candidateColumns": len(candidates)}
    release.write_json(output, report)
    print("SURFACE_AUDIT", map_id, len(props), len(roofs), categories, flush=True)


if __name__ == "__main__":
    map_id, name = sys.argv[sys.argv.index("--") + 1:]
    audit(map_id, Path(name))
