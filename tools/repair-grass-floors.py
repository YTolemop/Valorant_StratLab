"""Recover confirmed grass-blended paving samples missing from release grids."""

import importlib.util
import json
import logging
import re
from pathlib import Path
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
REGIONS = {
    "haven": (
        (16.08, -26.43, 3, "RoughStoneTilesGrassBlend_MI"),
        (-11.28, -47.85, 1, "DirtGrassBlend_MI"),
        (2.27, -77.94, 1, "SquareTilesGrass_MI"),
    ),
    "lotus": ((62.36, 56.10, 3, "GravelGrass_MI"),),
    "fracture": (
        (104.71, -39.36, 5, "GrassMossBlend_MI"),
        (45.9, -35.29, 3, "GrassMossBlend_MI"),
    ),
}


def scan(map_id):
    folder = ROOT / "public/maps" / map_id
    grid = json.loads((folder / "placement.json").read_text(encoding="utf-8"))
    step, width, depth = (grid[k] for k in ("step", "width", "depth"))
    x0, z0 = grid["x0"], grid["z0"]
    projection = next(row for row in json.loads(
        (ROOT / "src/released-maps.json").read_text(encoding="utf-8")
    ) if row["id"] == map_id)
    reference = json.loads((release.CHECK / map_id / "reference.json").read_text(encoding="utf-8"))
    native = reference["en"]["mapUrl"].split("/")[-1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(folder / "scene.glb")) == {"FINISHED"}
    entries = release.visual_entries()
    before = set(bpy.data.objects)
    raw_folder = release.EXTRACT / "standard-maps/ShooterGame/Content/Maps" / native
    volumes = [p for p in raw_folder.glob("*.usda") if re.fullmatch(native + r"_BV_?Pawn", p.stem, re.I)]
    assert len(volumes) == 1, raw_folder
    release.load_usd(volumes[0], visible=False, materials=False)
    forbidden = []
    for obj in set(bpy.data.objects) - before:
        if obj.type != "MESH":
            continue
        ancestry = tuple(release.ancestry(obj))
        if any(release.COLLISION["unwalkable"].search(name) for name in ancestry):
            forbidden.append((obj, obj.matrix_world.copy(), ancestry))
    image = bpy.data.images.load(str(folder / "minimap.png"), check_existing=True)
    iw, ih = image.size
    alpha = image.pixels[:][3::4]

    corrections = []
    for x, z, ground, material in REGIONS[map_id]:
        bounds = (x - 6, x + 6, z - 6, z + 6, ground - 0.7, ground + 4)
        solid, _ = release.build_tree(entries, bounds)
        blocked, _ = release.build_tree(forbidden, bounds, volumes=True)
        floor, _ = release.build_tree(
            [entry for entry in entries if any(
                slot.material and material.lower() in slot.material.name.lower()
                for slot in entry[0].material_slots
            )],
            bounds,
        )
        assert solid and floor, material
        start = len(corrections)
        for iz in range(max(0, round((z - 5 - z0) / step)), min(depth, round((z + 5 - z0) / step) + 1)):
            cz = z0 + iz * step
            for ix in range(max(0, round((x - 5 - x0) / step)), min(width, round((x + 5 - x0) / step) + 1)):
                cx = x0 + ix * step
                u = cz * projection["xMultiplier"] + projection["xOffset"]
                v = cx * projection["zMultiplier"] + projection["zOffset"]
                if not (0 <= u < 1 and 0 <= v < 1 and alpha[(ih - 1 - int(v * ih)) * iw + int(u * iw)] >= 0.5):
                    continue
                point, normal, _, _ = floor.ray_cast(Vector((cx, ground + 0.57, cz)), surface.DOWN, 1.14)
                if point is None or normal.y < .64:
                    continue
                height = round(point.y * 100)
                if any(abs(height - old) < 10 for old in grid["cells"].get(str(iz * width + ix), ())):
                    continue
                if not surface.standing_clear(solid, cx, point.y, cz):
                    continue
                if blocked and surface.inside_unwalkable(blocked, cx, point.y, cz):
                    continue
                corrections.append(dict(x=cx, z=cz, addSupportedCm=height))
        print("POV_GRASS_FLOORS", map_id, material, len(corrections) - start, flush=True)
    return corrections


if __name__ == "__main__":
    map_id, output = sys.argv[sys.argv.index("--") + 1:]
    Path(output).write_text(json.dumps(scan(map_id), separators=(",", ":")), encoding="utf-8")
