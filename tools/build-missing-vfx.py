"""List additive or translucent VFX that lost their shader when exported."""
import json
import re
import struct
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[1]
content = root / "work/map-extraction/standard-maps/ShooterGame/Content"
if not content.exists():
    raise SystemExit("Local map exports are required")

# The atlas is shipped alongside the other locally exported map resources.
atlas = content / "Environment/Plummet/WorldMaterials/Vista/M0/Vista_M0_Card_01_DF.png"
destination = root / "public/map-materials"
destination.mkdir(parents=True, exist_ok=True)
shutil.copyfile(atlas, destination / atlas.name)

effects = set()
for source in content.rglob("*.json"):
    if not re.search(r"FakeLight|LightShaft|SpriteGlow|FogCard|SpriteStack|Flat_.*Glow|Volumetric|KingdomBuildingSmoke|BrokenTowerSmoke|FloatingRockLighting|^MI_LS_|^M_Port_Clouds", source.stem, re.I):
        continue
    data = json.loads(source.read_text(encoding="utf-8-sig"))
    if data.get("BlendMode") in (2, 3, 4):
        effects.add(source.stem)
result = {}
for path in sorted((root / "public/maps").glob("*/scene.glb")):
    with path.open("rb") as stream:
        stream.seek(12)
        size, kind = struct.unpack("<II", stream.read(8))
        assert kind == 0x4e4f534a
        scene = json.loads(stream.read(size))
    lost = set()
    for mat in scene["materials"]:
        key = re.sub(r"\.\d+$", "", mat.get("name", ""))
        if key in effects and "baseColorTexture" not in mat.get("pbrMetallicRoughness", {}):
            lost.add(key)
    if lost:
        result[path.parent.name] = sorted(lost)
        print(path.parent.name, len(lost))
(root / "src/viewer/map-missing-vfx.json").write_text(
    json.dumps(result, indent=2) + "\n", encoding="utf8")
