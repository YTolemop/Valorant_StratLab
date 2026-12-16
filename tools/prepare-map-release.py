"""Prepare staged web assets from the project's existing, verified USD scenes."""
from pathlib import Path
import importlib.util
import json
import math
import re
import shutil
import struct
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
EXTRACT = ROOT / "work/map-extraction"
CHECK = EXTRACT / "map-verification"
STAGING = EXTRACT / "web-release-staging"
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("surfaces", ROOT / "tools/build-ascent-surfaces.py")
surface = importlib.util.module_from_spec(spec)
spec.loader.exec_module(surface)

HELPER = re.compile(r"Bomb_Site_Outline|CalloutRegion|PlacementHelper|OmenFunLand", re.I)
COLLISION = {
    "slope": re.compile(r"^BP_WalkableBlockingVolumeSlope"),
    "unwalkable": re.compile(r"^BP_Unwalkable(?:Blocking)?Volume"),
}


def write_json(path, value):
    path.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")


def load_usd(path, *, visible=True, materials=True):
    result = bpy.ops.wm.usd_import(
        filepath=str(path), import_visible_only=visible, import_materials=materials,
        import_cameras=False, import_lights=False, apply_unit_conversion_scale=True,
        support_scene_instancing=True,
    )
    if result != {"FINISHED"}:
        raise RuntimeError(f"USD import failed: {path}")


def ancestry(obj):
    while obj:
        yield obj.name
        obj = obj.parent


def visual_entries():
    entries = []
    for item in bpy.context.evaluated_depsgraph_get().object_instances:
        obj = item.object.original
        if obj.type != "MESH" or not obj.data.polygons:
            continue
        if not item.is_instance and not obj.visible_get():
            continue
        context = item.parent.original if item.is_instance and item.parent else obj
        entries.append((obj, item.matrix_world.copy(), tuple(ancestry(context))))
    return entries


def build_tree(entries, bounds, *, visibility=False, volumes=False, ignored_materials=(), classify_face=None):
    vertices, faces, floors = [], [], []
    x0, x1, z0, z1, low, high = bounds
    for obj, transform, names in entries:
        if not volumes and any(HELPER.search(name) for name in names):
            continue
        corners = [transform @ Vector(v) for v in obj.bound_box]
        if any(max(v[axis] for v in corners) < start or min(v[axis] for v in corners) > end
               for axis, start, end in ((0, x0, x1), (1, -z1, -z0), (2, low, high))):
            continue
        names = [slot.material.name if slot.material else "" for slot in obj.material_slots]
        polygons = []
        for p in obj.data.polygons:
            material = names[p.material_index] if p.material_index < len(names) else ""
            if classify_face is not None:
                tag = classify_face(obj, material)
                if tag is None:
                    continue
            else:
                if not volumes and (surface.decorative(material)
                                    or (ignored_materials and re.sub(r"\.\d+$", "", material) in ignored_materials)
                                    or (visibility and surface.GLASS.search(material))):
                    continue
                tag = not surface.UNSUITABLE_SUPPORT.search(material)
            polygons.append((p, tag))
        if not polygons:
            continue
        flip = transform.determinant() < 0
        offset = len(vertices)
        for v in obj.data.vertices:
            point = transform @ v.co
            vertices.append((point.x, point.z, -point.y))
        for polygon, tag in polygons:
            indices = reversed(polygon.vertices) if flip else polygon.vertices
            faces.append(tuple(offset + vertex for vertex in indices))
            floors.append(tag)
    return (BVHTree.FromPolygons(vertices, faces, epsilon=.00001), floors) if faces else (None, [])


def placement(entries, source, reference, native, *, include_vision=True, ignored_materials=()):
    """Sample a map; the standing-only audit disposes of its Blender scene."""
    M = 100
    mx, mz = (M * reference[k] for k in ("xMultiplier", "yMultiplier"))
    ox, oz = (reference[k] for k in ("xScalarToAdd", "yScalarToAdd"))
    STEP = surface.STEP
    x0, x1 = sorted((n - oz) / mz for n in (0, 1))
    z0, z1 = sorted((n - ox) / mx for n in (0, 1))
    x0, z0 = (math.floor(n / STEP) * STEP for n in (x0, z0))
    x1, z1 = (math.ceil(n / STEP) * STEP for n in (x1, z1))
    heights = [row["location"]["z"] / 100 for row in reference["callouts"]]
    low, high = math.floor(min(heights))-8, math.ceil(max(heights))+14
    width, depth = round((x1-x0)/STEP)+1, round((z1-z0)/STEP)+1
    bounds = (x0, x1, z0, z1, low, high)
    before = set(bpy.data.objects)
    raw_folder = EXTRACT / "standard-maps/ShooterGame/Content/Maps" / native
    volume_paths = [p for p in raw_folder.glob("*.usda") if re.fullmatch(native + r"_BV_?Pawn", p.stem, re.I)]
    assert len(volume_paths) == 1, raw_folder
    load_usd(volume_paths[0], visible=False, materials=False)
    volumes = {"slope": [], "unwalkable": []}
    for obj in set(bpy.data.objects) - before:
        if obj.type != "MESH":
            continue
        names = tuple(ancestry(obj))
        for key, regex in COLLISION.items():
            if any(regex.search(name) for name in names):
                volumes[key].append((obj, obj.matrix_world.copy(), names))
    blocked, _ = build_tree(volumes["unwalkable"], bounds, volumes=True)
    # Use the same exported render surface to determine the player's visible foot height.
    tree, flags = build_tree(entries, bounds, ignored_materials=ignored_materials)
    if tree is None:
        raise RuntimeError(f"No render geometry: {native}")
    image = bpy.data.images.load(str(source / "minimap.png"))
    iw, ih = image.size
    alpha = image.pixels[:][3::4]
    rows = [(ix, x0 + ix*STEP, ih-1-int(((x0+ix*STEP)*mz+oz)*ih)) for ix in range(width)]
    cells = {}
    for iz in range(depth):
        z = z0 + iz*STEP
        col = int((z*mx+ox)*iw)
        if not 0 <= col < iw:
            continue
        for ix, x, row in rows:
            if not 0 <= row < ih or alpha[row*iw+col] < .5:
                continue
            values = []
            for point, normal, face in surface.hits(tree, (x,high,z), surface.DOWN, high-low):
                if normal.y < .64 or not flags[face] or point.y > max(heights)+6:
                    continue
                value = round(point.y*100)
                if any(abs(h-value) < 10 for h in values):
                    continue
                if not surface.standing_clear(tree, x, point.y, z):
                    continue
                if blocked and surface.inside_unwalkable(blocked, x, point.y, z):
                    continue
                values.append(value)
            if values:
                cells[str(iz*width+ix)] = sorted(values)
    assert cells, native
    print("STANDING", native, len(cells), flush=True)
    grid = dict(version=2, step=STEP, x0=x0, z0=z0, width=width, depth=depth, cells=cells)
    if not include_vision:
        return grid, None
    del tree, flags
    blocker, _ = build_tree(entries, bounds, visibility=True, ignored_materials=ignored_materials)
    surface.WIDTH, surface.DEPTH = width, depth
    surface.X0, surface.Z0, surface.X_END, surface.Z_END = x0, z0, x1, z1
    surface.VIS_Y0 = low
    surface.VIS_COUNT = round((high-low)/surface.VIS_STEP)+1
    vision = surface.vision_data(blocker)
    for obj in set(bpy.data.objects) - before:
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.context.view_layer.update()
    return grid, vision


def export(entries, target):
    scene = bpy.data.scenes.new("StratLab release")
    bpy.context.window.scene = scene
    for item, transform, _ in entries:
        obj = item.copy()
        obj.parent = None
        scene.collection.objects.link(obj)
        obj.matrix_world = transform
        for material in obj.material_slots:
            if material.material:
                material.material.use_backface_culling = False
    path = target / "scene.glb"
    result = bpy.ops.export_scene.gltf(
        filepath=str(path), export_format="GLB", use_active_scene=True, export_cameras=False,
        export_lights=False, export_animations=False, export_extras=False, export_yup=True,
        export_gpu_instances=True, export_image_format="AUTO", export_image_quality=88,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=1,
        export_draco_position_quantization=18,
    )
    if result != {"FINISHED"}:
        raise RuntimeError(f"glTF export failed: {path}")
    with path.open("rb+") as file:
        magic, version, size, json_length, tag = struct.unpack("<4s4I", file.read(20))
        assert magic == b"glTF" and version == 2 and size == path.stat().st_size and tag == 0x4e4f534a
        encoded = file.read(json_length)
        scene = json.loads(encoded)
        patched = False
        for node in scene["nodes"]:
            if "mesh" not in node and "EXT_mesh_gpu_instancing" in node.get("extensions",{}):
                del node["extensions"]["EXT_mesh_gpu_instancing"]
                patched = True
        if patched:
            updated = json.dumps(scene, ensure_ascii=False, separators=(",", ":")).encode()
            assert len(updated) <= json_length
            file.seek(20)
            file.write(updated.ljust(json_length))
    assert scene.get("meshes") and scene.get("images")
    return {"bytes":path.stat().st_size,"nodes":len(scene["nodes"]),"images":len(scene["images"])}


def prepare(slug, *, from_web=False):
    source = CHECK / slug
    target = STAGING / slug
    target.mkdir(parents=True, exist_ok=True)
    full = json.loads((source / "reference.json").read_text(encoding="utf-8"))
    reference = full["en"]
    native = reference["mapUrl"].split("/")[-1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if from_web:
        assert bpy.ops.import_scene.gltf(filepath=str(target / "scene.glb")) == {"FINISHED"}
    else:
        load_usd(source / (slug + "-visible.usda"))
    entries = visual_entries()
    if from_web or not all((target/name).is_file() for name in ("placement.json", "vision.json")):
        grid, sight = placement(entries, source, reference, native)
        write_json(target/"placement.json", grid)
        write_json(target/"vision.json", sight)
    if not (target/"export.json").is_file():
        result = export(entries, target)
        write_json(target/"export.json", result)
    shutil.copyfile(source/"minimap.png", target/"minimap.png")
    if from_web:
        spec = importlib.util.spec_from_file_location("verify_map_release", ROOT / "tools/verify-map-release.py")
        verify = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(verify)
        verify.audit(slug, use_current_scene=True)
    print("PREPARED", slug, flush=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--")+1:]
    for slug in (arg for arg in args if arg != "--from-web"):
        prepare(slug, from_web="--from-web" in args)
