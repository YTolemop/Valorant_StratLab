"""Build the shared Ascent standing and visibility data from the local Blender scene."""

import argparse
import base64
import json
import math
import re
import sys
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
STEP = 0.25
X0, Z0 = -62, -117
WIDTH = DEPTH = 581
X_END = X0 + STEP * (WIDTH - 1)
Z_END = Z0 + STEP * (DEPTH - 1)
RADIUS, HEIGHT, STEP_UP = 0.31, 2.0, 0.43
VIS_Y0, VIS_STEP, VIS_COUNT = -3, 0.25, 73
DECORATION = re.compile(
    r"Floater|Decal|Vista|Cloud|Horizon|Terracotta|RoofTile|RoofVents|"
    r"Foliage|Leaves|Plant_1_M[01]_MossOvergro|OmenFunLand|Rift_Bombsite|Mat_bomb", re.I
)
GLASS = re.compile(r"glass|windowpane", re.I)
UNSUITABLE_SUPPORT = re.compile(r"WallSconce|SolarPanel|ClothWrap|Banner|Awning", re.I)
UP, DOWN = Vector((0, 1, 0)), Vector((0, -1, 0))
RIGHT, FORWARD = Vector((1, 0, 0)), Vector((0, 0, 1))
DIRECTIONS = [Vector((math.cos(i * math.pi / 4), 0, math.sin(i * math.pi / 4)))
              for i in range(8)]


def decorative(material):
    return bool(DECORATION.search(material) or (
        "grass" in material.lower()
        and not re.search(
            "Floor|Ground|Terrain|Dirtblend|DirtGrassBlend_MI|"
            "RoughStoneTilesGrassBlend(?:ST)?_MI|LooseRoundStoneGrassBlend(?:Light)?_MI|Stone_M2_(?:Dark)?Grass_MI|StoneBrickGrassBlend_MI|LargeBricksGrass_MI|PouredLargeSlabGrass_MI|StoneGrassBlend_MI|GravelGrass(?:Sat|SoftJAM|Softdark)_MI|CleanSlattedOffsetGrass_MI|GrassMossBlendB_MI|(?:Square|ArcSmall)TilesGrass_MI|"
            "HerringBone(?:Broken)?Grass(?:_M1)?_MI|"
            "GravelGrass_MI|GrassMossBlend_MI", material, re.I
        )
    ))


def append_mesh(obj, vertices, faces, *, vision=False, collision=False, support_tags=None):
    transform = obj.matrix_world
    bounds = [transform @ Vector(point) for point in obj.bound_box]
    if any(max(v[a] for v in bounds) < lo or min(v[a] for v in bounds) > hi
           for a, lo, hi in [(0, X0, X_END), (1, -Z_END, -Z0), (2, -5, 22)]):
        return
    materials = [slot.material.name if slot.material else "" for slot in obj.material_slots]
    offset = len(vertices)
    flip = transform.determinant() < 0
    for vertex in obj.data.vertices:
        point = transform @ vertex.co
        vertices.append((point.x, point.z, -point.y))
    for face in obj.data.polygons:
        material = materials[face.material_index] if face.material_index < len(materials) else ""
        if not collision and (decorative(material) or (vision and GLASS.search(material))):
            continue
        indices = reversed(face.vertices) if flip else face.vertices
        faces.append(tuple(offset + index for index in indices))
        if support_tags is not None:
            support_tags.append(not UNSUITABLE_SUPPORT.search(material))


def authored_collision():
    path = (ROOT / "work/map-extraction/fmodel-current/Output/Exports/ShooterGame"
            / "Content/Maps/Ascent/Ascent_BVPawn.usda")
    text = path.read_text(encoding="utf-8-sig")
    locations = {"slopes": [], "unwalkable": []}
    for scope in re.split(r'(?m)^    def Scope ', text)[1:]:
        if scope.startswith('"BP_WalkableBlockingVolumeSlope'):
            category = "slopes"
        elif scope.startswith(('"BP_UnwalkableBlockingVolume', '"BP_UnwalkableVolumeCylinder')):
            category = "unwalkable"
        else:
            continue
        match = re.search(r"xformOp:translate = \(([^)]+)\)", scope)
        if match:
            locations[category].append(Vector(tuple(float(axis) / 100 for axis in match[1].split(","))))
    before = set(bpy.data.objects)
    bpy.ops.wm.usd_import(filepath=str(path), import_visible_only=False, import_materials=False)
    new_objects = [obj for obj in bpy.data.objects if obj not in before]
    groups = {}
    for category, origins in locations.items():
        prefixes = ("Slope",) if category == "slopes" else ("Cube", "Cylinder")
        meshes = [obj for obj in new_objects if obj.type == "MESH" and obj.name.startswith(prefixes)
                  and any((obj.matrix_world.translation - origin).length < 0.01 for origin in origins)]
        if len(meshes) != len(origins) or not meshes:
            raise RuntimeError(f"Matched {len(meshes)} of {len(origins)} authored {category} meshes")
        groups[category] = meshes
        print("AUTHORED_COLLISION", category, len(meshes), flush=True)
    return groups


def make_bvh(objects, *, vision=False, collision=(), support_tags=None):
    vertices, faces = [], []
    for obj in objects:
        append_mesh(obj, vertices, faces, vision=vision, support_tags=support_tags)
    for obj in collision:
        append_mesh(obj, vertices, faces, collision=True, support_tags=support_tags)
    if not faces:
        raise RuntimeError("No Ascent mesh geometry found")
    return BVHTree.FromPolygons(vertices, faces, all_triangles=False, epsilon=0.00001)


def hits(bvh, origin, direction, length):
    point = Vector(origin)
    while length > 0:
        location, normal, face, distance = bvh.ray_cast(point, direction, length)
        if location is None:
            break
        yield location, normal, face
        length -= distance + 0.008
        point = location + direction * 0.008


def standing_clear(bvh, x, y, z):
    if bvh.ray_cast(Vector((x, y + 0.06, z)), UP, HEIGHT - 0.06)[0] is not None:
        return False
    # Leave space for the next stair tread below the capsule's lower check.
    for height in (STEP_UP, 0.95, 1.5, 1.85):
        center = Vector((x, y + height, z))
        backfaces = []
        for direction in DIRECTIONS:
            # Opposite cardinal rays also detect a position inside solid geometry.
            location, normal, _, distance = bvh.ray_cast(center, direction, 18)
            if location is not None and distance < RADIUS:
                return False
            backfaces.append(location is not None and normal.dot(direction) > 0.35)
        if any(backfaces[i] and backfaces[i + 4] for i in (0, 2)):
            return False
    return True


def inside_unwalkable(bvh, x, y, z):
    center = Vector((x, y + 0.6, z))
    for direction in (RIGHT, FORWARD, UP):
        inside = True
        for ray in (direction, -direction):
            location, normal, _, _ = bvh.ray_cast(center, ray, 15)
            if location is None or normal.dot(ray) < 0.4:
                inside = False
                break
        if inside:
            return True
    return False


def standing_data(bvh, unwalkable, support_tags):
    image = bpy.data.images.load(str(ROOT / "public/maps/ascent/minimap.png"), check_existing=True)
    iw, ih = image.size
    pixels = image.pixels[:]
    cells = {}
    for iz in range(DEPTH):
        z = Z0 + iz * STEP
        u = z * 0.007 + 0.813895
        col = int(u * iw)
        if not 0 <= u < 1:
            continue
        for ix in range(WIDTH):
            x = X0 + ix * STEP
            v = x * -0.007 + 0.573242
            row = ih - 1 - int(v * ih)
            if not 0 <= v < 1 or pixels[(row * iw + col) * 4 + 3] < 0.5:
                continue
            heights = []
            for point, normal, face in hits(bvh, (x, 19, z), DOWN, 24):
                y = round(point.y * 100)
                if not support_tags[face] or normal.y < 0.64 or not -300 <= y <= 1200:
                    continue
                if any(abs(height - y) < 10 for height in heights):
                    continue
                if standing_clear(bvh, x, point.y, z) and not inside_unwalkable(unwalkable, x, point.y, z):
                    heights.append(y)
            if heights:
                cells[str(iz * WIDTH + ix)] = sorted(heights)
        if iz % 100 == 0:
            print("PLACEMENT_SCAN", iz, DEPTH, len(cells), flush=True)
    return {
        "version": 2, "source": "Ascent render geometry, authored walkable slopes and unwalkable volumes",
        "step": STEP, "x0": X0, "z0": Z0, "width": WIDTH, "depth": DEPTH,
        "bodyRadius": RADIUS, "bodyHeight": HEIGHT, "units": "centimeters", "cells": cells,
    }


def encode_indices(indices):
    packed = bytearray()
    previous = 0
    for index in sorted(indices):
        delta = index - previous
        previous = index
        while delta >= 128:
            packed.append((delta & 127) | 128)
            delta >>= 7
        packed.append(delta)
    return base64.b64encode(packed).decode("ascii")


def vision_data(bvh):
    slices = []
    for band in range(VIS_COUNT):
        y = VIS_Y0 + band * VIS_STEP
        blocked = set()
        for iz in range(DEPTH):
            z = Z0 + iz * STEP
            for point, normal, _ in hits(bvh, (X0, y, z), RIGHT, X_END - X0):
                if abs(normal.y) < 0.98:
                    ix = round((point.x - X0) / STEP)
                    blocked.add(iz * WIDTH + ix)
        for ix in range(WIDTH):
            x = X0 + ix * STEP
            for point, normal, _ in hits(bvh, (x, y, Z0), FORWARD, Z_END - Z0):
                if abs(normal.y) < 0.98:
                    iz = round((point.z - Z0) / STEP)
                    blocked.add(iz * WIDTH + ix)
        slices.append(encode_indices(blocked))
    return {"version": 1, "y0": VIS_Y0, "stepY": VIS_STEP, "slices": slices}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output-dir", type=Path, default=ROOT / "src")
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.visible_get()]
    authored = authored_collision()
    support_tags = []
    bv_tree = make_bvh(objects, collision=authored["slopes"], support_tags=support_tags)
    stand = standing_data(bv_tree, make_bvh((), collision=authored["unwalkable"]), support_tags)
    vision = vision_data(make_bvh(objects, vision=True))
    for name, data in [("ascent-surfaces.json", stand), ("ascent-vision.json", vision)]:
        path = options.output_dir / name
        path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        print("BUILT", name, path.stat().st_size, flush=True)
    print("STANDING_CELLS", len(stand["cells"]), sum(map(len, stand["cells"].values())), flush=True)


if __name__ == "__main__":
    main()
