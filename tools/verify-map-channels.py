"""Check embedded GLB channels against local PNG sources. Requires Pillow."""
from collections import defaultdict
from io import BytesIO
import json
from pathlib import Path
import struct
import sys

from PIL import Image, ImageStat


def mean(source):
    with Image.open(source) as image:
        return ImageStat.Stat(image.convert("RGB")).mean


def packed_images(path):
    with path.open("rb") as stream:
        stream.seek(12)
        size, tag = struct.unpack("<I4s", stream.read(8))
        if tag != b"JSON":
            raise ValueError(path)
        scene = json.loads(stream.read(size))
        start = size + 28
        seen = set()
        for material in scene["materials"]:
            pbr = material.get("pbrMetallicRoughness", {})
            if "metallicRoughnessTexture" not in pbr:
                continue
            texture = scene["textures"][pbr["metallicRoughnessTexture"]["index"]]
            image = scene["images"][texture["source"]]
            name = texture.get("name", image.get("name"))
            key = (name, image["bufferView"])
            if key in seen:
                continue
            seen.add(key)
            view = scene["bufferViews"][image["bufferView"]]
            stream.seek(start + view.get("byteOffset", 0))
            yield name, mean(BytesIO(stream.read(view["byteLength"])))


def verify():
    sources = defaultdict(list)
    for file in Path("work/map-extraction/standard-maps").rglob("*.png"):
        sources[file.stem].append(file)
    cache = {}
    verified = {}
    unknown = set()
    scenes = sorted(Path("public/maps").glob("*/scene.glb"))
    if len(scenes) != 12:
        raise ValueError("Expected 12 local GLBs, excluding Ascent")
    for path in scenes:
        matched = total = 0
        for name, packed in packed_images(path):
            total += 1
            if len(sources[name]) == 1 and name not in cache:
                cache[name] = mean(sources[name][0])
            original = cache.get(name)
            # The exporter swapped G and B and discarded R. Require agreement
            # for every occurrence before estimating metalness from source R.
            if (original and abs(packed[2] - original[1]) < 4
                    and abs(packed[1] - original[2]) < 4):
                verified[name] = round(original[0] / 255, 4)
                matched += 1
            else:
                unknown.add(name)
        print(path.parent.name, matched, "/", total, flush=True)
    return {k: v for k, v in sorted(verified.items()) if k not in unknown}


if __name__ == "__main__":
    values = verify()
    target = Path("src/viewer/map-metalness.json")
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(values, indent=2) + "\n", encoding="utf8")
    elif values != json.loads(target.read_bytes()):
        sys.exit("Channel table differs from local sources")
    print(len(values), "verified names")
