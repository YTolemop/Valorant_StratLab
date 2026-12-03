"""Remove gameplay geometry confirmed to cover the rendered map surfaces."""
import json
from pathlib import Path
import re
import shutil
import struct
import sys


root = Path(__file__).resolve().parents[1] / "work/map-extraction"
staging = root / "web-release-staging"
backup = root / "web-release-qa/pre-helper-repair"
helper_material = re.compile(r"^(?:M_SuperGrid_|Callout_Volume_Material|Alt5_P_W_Inst|Rook_HeadHeightRef_MAT)", re.I)


def wind_positions():
    source = root / "standard-maps/ShooterGame/Content/Maps/Port/Port_Art_VFX.usda"
    text = source.read_text(encoding="utf-8-sig")
    positions = []
    for actor in re.split(r'(?m)^    def Scope ', text):
        if actor.startswith('"VFX_WindStreaks_') and "WindStreaks_Plane.usda" in actor:
            x, y, z = map(float, re.search(r'xformOp:translate = \(([^)]+)\)', actor)[1].split(','))
            positions.append((x / 100, z / 100, -y / 100))
    return positions


def repair(slug):
    folder = staging / slug
    before = backup / slug
    receipt_path = folder / "visual-helper-repair.json"
    if receipt_path.is_file():
        return
    path = folder / "scene.glb"
    with path.open("rb") as stream:
        magic, version, size, length, kind = struct.unpack("<4s4I", stream.read(20))
        assert magic == b"glTF" and version == 2 and size == path.stat().st_size and kind == 0x4e4f534a
        data = json.loads(stream.read(length))
        binary = stream.read()

    wind = wind_positions() if slug == "icebox" else []
    removed_nodes = 0
    materials = data["materials"]
    meshes = data["meshes"]
    excluded = {
        index for index, material in enumerate(materials)
        if helper_material.match(material.get("name", ""))
    }
    removed_primitives = 0
    for node in data["nodes"]:
        if "mesh" not in node:
            continue
        mesh = meshes[node["mesh"]]
        primitives = mesh["primitives"]
        removed_primitives += sum(p.get("material") in excluded for p in primitives)
        t = node.get("translation", (0, 0, 0))
        is_wind = wind and any(
            materials[p["material"]].get("name", "").startswith("MaterialInstanceDynamic_")
            for p in primitives if "material" in p
        ) and any(all(abs(a-b) < .001 for a, b in zip(t, p)) for p in wind)
        if is_wind or all(p.get("material") in excluded for p in primitives):
            del node["mesh"]
            node.get("extensions", {}).pop("EXT_mesh_gpu_instancing", None)
            removed_nodes += 1
    for mesh in meshes:
        mesh["primitives"] = [p for p in mesh["primitives"] if p.get("material") not in excluded]
    retained = dict.fromkeys(node["mesh"] for node in data["nodes"] if "mesh" in node)
    for index, old in enumerate(retained):
        retained[old] = index
    data["meshes"] = [meshes[index] for index in retained]
    for node in data["nodes"]:
        if "mesh" in node:
            node["mesh"] = retained[node["mesh"]]
    if not (removed_nodes or removed_primitives):
        print("NO_VISUAL_HELPERS", slug, flush=True)
        return

    before.mkdir(parents=True, exist_ok=True)
    for artifact in ("scene.glb", "placement.json", "vision.json", "roundtrip.json"):
        original = folder / artifact
        if original.is_file() and not (before / artifact).is_file():
            shutil.copy2(original, before / artifact)
    metadata = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()
    metadata += b" " * (-len(metadata) % 4)
    temporary = path.with_suffix(".glb.tmp")
    try:
        with temporary.open("wb") as stream:
            stream.write(struct.pack("<4s4I", b"glTF", 2, 20+len(metadata)+len(binary), len(metadata), 0x4e4f534a))
            stream.write(metadata)
            stream.write(binary)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    receipt = {"map": slug, "removedNodes": removed_nodes, "removedMaterialPrimitives": removed_primitives,
               "removedMaterials": sorted({materials[i]["name"].split(".")[0] for i in excluded})}
    receipt_path.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    print("VISUAL_HELPERS_REMOVED", json.dumps(receipt), flush=True)


for map_id in sys.argv[1:]:
    repair(map_id)
