"""Round-trip the latest web model and compare certified floor samples with its mesh."""
from pathlib import Path
import json, math, random, sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
EXTRACT = ROOT / "work/map-extraction"
STAGING = EXTRACT / "web-release-staging"
BASELINE = 20 / 1200


def world_up(obj, matrix, index):
    # Scene.ray_cast's reported normal depends on the object's local scaling.
    polygon = obj.data.polygons[index]
    world_normal = matrix.to_3x3().inverted_safe().transposed() @ polygon.normal
    return world_normal.normalized().z


def audit(slug, *, use_current_scene=False):
    folder = STAGING / slug
    if not use_current_scene:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        result = bpy.ops.import_scene.gltf(filepath=str(folder/"scene.glb"))
        assert result == {"FINISHED"}
    scene = bpy.context.scene
    graph = bpy.context.evaluated_depsgraph_get()
    meshes = [o for o in scene.objects if o.type == "MESH"]
    images = [im for im in bpy.data.images if im.source == "FILE"]
    assert meshes and images and all(im.size[0] > 0 and im.size[1] > 0 for im in images)
    assert all([m.data.polygons and all(math.isfinite(v) for r in m.matrix_world for v in r)
                for m in meshes])
    grid = json.loads((folder/"placement.json").read_text())
    vision = json.loads((folder/"vision.json").read_text())
    assert vision["version"] == 1 and vision["slices"]
    cells = grid["cells"]
    width, step = grid["width"], grid["step"]
    failures = []
    probes = random.Random(5171).sample(sorted(map(int,cells)), min(500,len(cells)))
    for key in probes:
        x,z = grid["x0"]+(key%width)*step, grid["z0"]+(key//width)*step
        height = cells[str(key)][-1]/100
        detected = False
        levels = []
        for dx,dz in ((0,0),(.14,0),(-.14,0),(0,.14),(0,-.14)):
            origin = Vector((x+dx,-z-dz,height+.22))
            down = Vector((0,0,-1))
            while origin.z > height-.18:
                hit, p, _, index, obj, matrix = scene.ray_cast(
                    graph, origin, down, distance=origin.z-height+.18)
                if not hit:
                    break
                levels.append(round(p.z,3))
                if abs(p.z-height) <= .18 and world_up(obj, matrix, index) >= .64:
                    detected = True
                    break
                origin.z = min(origin.z,p.z)-.0005
            if detected:
                break
        if not detected:
            failures.append(dict(x=x,z=z,placementY=height,hitY=levels))
    record = {"map":slug,"images":len(images),"meshes":len(meshes),
              "floorProbes":len(probes),"visualHeightMismatches":len(failures),
              "ascentReferenceMismatchRate":BASELINE, "mismatchExamples":failures[:20]}
    (folder/"roundtrip.json").write_text(json.dumps(record,indent=2),encoding="utf-8")
    print("ROUND_TRIP",json.dumps(record),flush=True)


if __name__ == "__main__":
    for map_id in sys.argv[sys.argv.index("--")+1:]:
        audit(map_id)
