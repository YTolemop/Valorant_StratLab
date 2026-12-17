"""Sample the standable layers of an existing glTF map for the POV audit."""

import importlib.util
import json
from pathlib import Path
import sys

import bpy

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("map_release", ROOT / "tools/prepare-map-release.py")
release = importlib.util.module_from_spec(spec)
spec.loader.exec_module(release)


def sample_released_map(map_id, folder):
    maps = json.loads((ROOT / "src/released-maps.json").read_text(encoding="utf-8"))
    definition = next(row for row in maps if row["id"] == map_id)
    metadata = release.CHECK / map_id / "reference.json"
    reference = json.loads(metadata.read_text(encoding="utf-8"))["en"]
    native = reference["mapUrl"].rsplit("/", 1)[-1]

    result = bpy.ops.import_scene.gltf(filepath=str(folder / "scene.glb"))
    if result != {"FINISHED"}:
        raise RuntimeError(f"Unable to read the delivered scene for {map_id}")
    manifest = ROOT / "src/viewer/map-procedural-materials.json"
    effects = json.loads(manifest.read_text(encoding="utf-8"))
    standing, _ = release.placement(
        release.visual_entries(), folder, reference, native,
        include_vision=False, ignored_materials=set(effects.get(map_id, ()))
    )
    return standing, definition["revision"]


def sample_ascent(folder):
    surface = release.surface
    result = bpy.ops.import_scene.gltf(filepath=str(folder / "ascent-source.gltf"))
    if result != {"FINISHED"}:
        raise RuntimeError("Unable to read the delivered Ascent scene")
    objects = [
        obj for obj in bpy.context.scene.objects
        if obj.type == "MESH" and obj.visible_get()
    ]
    collision = surface.authored_collision()
    support_tags = []
    bvh = surface.make_bvh(objects, collision=collision["slopes"], support_tags=support_tags)
    blocked = surface.make_bvh((), collision=collision["unwalkable"])
    standing = surface.standing_data(bvh, blocked, support_tags)
    del bvh
    visual_tags = []
    visual = surface.make_bvh(objects, support_tags=visual_tags)
    cells = standing["cells"]

    def visible_floor(x, y, z, tolerance):
        hits = surface.hits(visual, (x, y + tolerance, z), surface.DOWN, 2 * tolerance)
        return any(normal.y >= .64 and visual_tags[face] for _, normal, face in hits)

    def meets_face_edge(x, y, z):
        hits = surface.hits(visual, (x, y + .03, z), surface.DOWN, .06)
        if not any(visual_tags[face] for _, _, face in hits):
            return False
        return any(visible_floor(x + dx, y, z + dz, .03)
                   for dx in (-.005, .005) for dz in (-.005, .005))

    for cell, heights in list(cells.items()):
        iz, ix = divmod(int(cell), standing["width"])
        x = standing["x0"] + ix * standing["step"]
        z = standing["z0"] + iz * standing["step"]
        # Authored ramps smooth the treads, so their heights may differ from the
        # visible surface by one step. An invisible ramp alone is not a floor.
        retained = []
        for cm in heights:
            y = cm / 100
            if visible_floor(x, y, z, surface.STEP_UP):
                retained.append(cm)
            # The ray can land on a side face at a coincident glTF edge.
            # Recover matching ground within 5 mm only where the edge exists.
            elif meets_face_edge(x, y, z):
                retained.append(cm)
        if retained:
            cells[cell] = retained
        else:
            del cells[cell]
    clearance = json.loads((folder / "pov-clearance.json").read_text(encoding="utf-8"))
    return standing, clearance["revision"]


def main():
    map_id, output = sys.argv[sys.argv.index("--") + 1:]
    folder = ROOT / "public/maps" / map_id
    bpy.ops.wm.read_factory_settings(use_empty=True)
    standing, revision = sample_ascent(folder) if map_id == "ascent" else sample_released_map(map_id, folder)
    height_cm = round(release.surface.HEIGHT * 100)
    rejected_overlaps = 0
    for cell, heights in standing["cells"].items():
        # Two solid faces at the same horizontal sample cannot both support
        # a standing capsule when the upper face occupies its headroom.
        retained = [lower for lower, upper in zip(heights, heights[1:]) if upper - lower >= height_cm]
        retained.append(heights[-1])
        standing["cells"][cell] = retained
        rejected_overlaps += len(heights) - len(retained)
    ground = {
        **standing,
        "mapId": map_id,
        "revision": revision,
        "bodyRadius": release.surface.RADIUS,
        "bodyHeight": release.surface.HEIGHT,
        "rejectedOverlaps": rejected_overlaps,
    }
    release.write_json(Path(output), ground)
    print("GROUND_REFERENCE", map_id, len(standing["cells"]), sum(map(len, standing["cells"].values())), flush=True)


if __name__ == "__main__":
    main()
