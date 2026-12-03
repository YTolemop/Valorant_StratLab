"""Build nearby ceiling and crouch support samples from the shipped map geometry."""

import importlib.util
import json
import logging
import os
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("map_release", ROOT / "tools/prepare-map-release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)
surface = release.surface
CROUCH_HEIGHT = 1.40
logging.disable(logging.CRITICAL)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def build(map_id, revision):
    folder = ROOT / "public/maps" / map_id
    target = folder / "pov-clearance.json"
    if "--skip-existing" in sys.argv and target.is_file() and read(target).get("revision") == revision:
        return
    if map_id == "ascent":
        bpy.ops.wm.open_mainfile(filepath=str(release.EXTRACT / "ascent-textured-web.blend"))
        grid = read(ROOT / "src/ascent-surfaces.json")
        objects = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]
        authored = surface.authored_collision()
        tags = []
        bvh = surface.make_bvh(objects, collision=authored["slopes"], support_tags=tags)
        forbidden = surface.make_bvh((), collision=authored["unwalkable"])
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        assert bpy.ops.import_scene.gltf(filepath=str(folder / "scene.glb")) == {"FINISHED"}
        grid = read(folder / "placement.json")
        width, depth, step = grid["width"], grid["depth"], grid["step"]
        x0, z0 = grid["x0"], grid["z0"]
        minimum = min(min(values) for values in grid["cells"].values()) / 100
        maximum = max(max(values) for values in grid["cells"].values()) / 100
        bounds = (x0, x0 + (width - 1) * step, z0, z0 + (depth - 1) * step,
                  minimum - 2, maximum + 4)
        bvh, tags = release.build_tree(release.visual_entries(), bounds)
        forbidden = None

    width, depth, step = grid["width"], grid["depth"], grid["step"]
    x0, z0 = grid["x0"], grid["z0"]
    cells = {int(key): heights for key, heights in grid["cells"].items()}
    correction = read(ROOT / "src/map-standing-corrections.json").get(map_id, {})
    if correction.get("revision") == revision:
        for entry in correction["cells"]:
            extra = entry.get("addSupportedCm")
            if extra is None:
                continue
            ix = round((entry["x"] - x0) / step)
            iz = round((entry["z"] - z0) / step)
            if 0 <= ix < width and 0 <= iz < depth:
                key = iz * width + ix
                cells[key] = sorted(set(cells.get(key, []) + [extra]))
    ceiling_cells = {}
    crouch_cells = {}
    candidates = set()
    for key, heights in cells.items():
        ix, iz = key % width, key // width
        x, z = x0 + ix * step, z0 + iz * step
        if 2 <= ix < width - 2 and 2 <= iz < depth - 2:
            for dx, dz in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                if key + dx + dz * width in cells:
                    continue
                for distance in range(1, 7):
                    cx, cz = ix + dx * distance, iz + dz * distance
                    if 0 <= cx < width and 0 <= cz < depth:
                        candidates.add(cz * width + cx)
        above = set()
        for floor in heights:
            loc, _, _, _ = bvh.ray_cast(Vector((x, floor / 100 + 0.9, z)), surface.UP, 2.05)
            if loc is not None:
                above.add(round(loc.y * 100))
        if above:
            ceiling_cells[key] = sorted(above)

    minimap = bpy.data.images.load(str(folder / "minimap.png"), check_existing=True)
    iw, ih = minimap.size
    alpha = minimap.pixels[:][3::4]
    projection = MAPS[map_id]
    down = surface.DOWN
    for key in candidates:
        ix, iz = key % width, key // width
        x, z = x0 + ix * step, z0 + iz * step
        u = z * projection["xMultiplier"] + projection["xOffset"]
        v = x * projection["zMultiplier"] + projection["zOffset"]
        if not (0 <= u < 1 and 0 <= v < 1 and alpha[(ih - 1 - int(v * ih)) * iw + int(u * iw)] > 0.5):
            continue
        if cells.get(key):
            continue
        neighbors = [floor for dx, dz in ((0, 3), (3, 0), (0, -3), (-3, 0),
                     (0, 6), (6, 0), (0, -6), (-6, 0))
                     for floor in cells.get((iz + dz) * width + ix + dx, [])]
        if not neighbors:
            continue
        low, high = min(neighbors) / 100 - 0.6, max(neighbors) / 100 + 0.6
        for loc, normal, face in surface.hits(bvh, (x, high, z), down, high - low):
            if normal.y < 0.64 or not tags[face]:
                continue
            if min(abs(loc.y - floor / 100) for floor in neighbors) > 0.55:
                continue
            ceiling, _, _, _ = bvh.ray_cast(loc + Vector((0, 0.1, 0)), surface.UP, 1.9)
            if ceiling is None or not CROUCH_HEIGHT + 0.03 <= ceiling.y - loc.y < 2:
                continue
            if forbidden and surface.inside_unwalkable(forbidden, x, loc.y, z):
                continue
            if any(bvh.ray_cast(loc + Vector((0, h, 0)), direction, surface.RADIUS)[0] is not None
                   for direction in surface.DIRECTIONS for h in (0.42, 0.9, 1.25)):
                continue
            crouch_cells.setdefault(key, []).append(round(loc.y * 100))
            ceiling_cells[key] = sorted(set(ceiling_cells.get(key, []) + [round(ceiling.y * 100)]))
    data = dict(version=1, revision=revision, ceilings=ceiling_cells, crouch=crouch_cells)
    temp = target.with_suffix(f".{os.getpid()}.tmp")
    release.write_json(temp, data)
    temp.replace(target)
    print("POV_CLEARANCE", map_id, len(ceiling_cells), len(crouch_cells), flush=True)


MAPS = {entry["id"]: entry for entry in read(ROOT / "src/released-maps.json")}
MAPS["ascent"] = dict(revision="ascent-local-20261022-alpha193", xMultiplier=0.007,
                      zMultiplier=-0.007, xOffset=0.813895, zOffset=0.573242)
for map_id in (arg for arg in sys.argv[sys.argv.index("--") + 1:] if not arg.startswith("--")):
    build(map_id, MAPS[map_id]["revision"])
