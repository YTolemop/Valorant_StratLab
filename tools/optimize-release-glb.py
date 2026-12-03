"""Apply Ascent's texture size caps to embedded PNGs without repacking mask channels."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
import json
import os
import struct
import sys

from PIL import Image


def glb(path):
    with path.open("rb") as f:
        magic, version, size, metadata_length, tag = struct.unpack("<4s4I", f.read(20))
        assert magic == b"glTF" and version == 2 and size == path.stat().st_size and tag == 0x4e4f534a
        doc = json.loads(f.read(metadata_length))
        length, tag = struct.unpack("<II", f.read(8))
        assert tag == 0x4e4942
        binary = f.read(length)
        assert len(binary) == length and not f.read(1)
    return doc, binary


def optimize(folder):
    path = folder / "scene.glb"
    certificate = folder / "optimization.json"
    previous = json.loads(certificate.read_text()) if certificate.is_file() else None
    if previous and "hiddenTargetingPrimitives" in previous:
        return
    before = path.stat().st_size
    data, binary = glb(path)
    assert len(data["buffers"]) == 1 and "uri" not in data["buffers"][0]
    # The same target-only floor meshes are hidden by Ascent's visual pipeline.
    hidden = 0
    keep = {}
    for index, mesh in enumerate(data["meshes"]):
        prims = mesh["primitives"]
        mesh["primitives"] = [
            p for p in prims
            if "material" not in p or "OmenFunLand" not in data["materials"][p["material"]].get("name", "")
        ]
        hidden += len(prims) - len(mesh["primitives"])
        if mesh["primitives"]:
            keep[index] = len(keep)
    for node in data["nodes"]:
        if "mesh" not in node:
            continue
        index = node["mesh"]
        if index in keep:
            node["mesh"] = keep[index]
        else:
            del node["mesh"]
            node.get("extensions", {}).pop("EXT_mesh_gpu_instancing", None)
    data["meshes"] = [data["meshes"][index] for index in keep]
    image_views = {}
    color_slots = {"baseColorTexture", "emissiveTexture", "specularColorTexture", "sheenColorTexture"}
    color_images = set()
    def collect(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key in color_slots:
                    source = data["textures"][child["index"]].get("source")
                    if source is not None:
                        color_images.add(source)
                collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)
    collect(data["materials"])
    for index, image in enumerate(data.get("images", [])):
        if "bufferView" in image and image.get("mimeType") == "image/png":
            view = image["bufferView"]
            image_views[view] = max(image_views.get(view, 0), 512 if index in color_images else 256)

    def resize(item):
        index, cap = item
        view = data["bufferViews"][index]
        start = view.get("byteOffset", 0)
        source = binary[start:start+view["byteLength"]]
        with Image.open(BytesIO(source)) as image:
            image.load()
            ratio = min(1, cap/max(image.size))
            if ratio == 1:
                return index, None
            channels = image.convert("RGBA") if image.mode in ("P", "RGBA", "LA") or "transparency" in image.info else image.convert("RGB")
            size = tuple(max(1, round(d*ratio)) for d in image.size)
            result = Image.merge(channels.mode, tuple(c.resize(size, Image.Resampling.LANCZOS) for c in channels.split()))
            encoded = BytesIO()
            result.save(encoded, format="PNG", optimize=True)
            if encoded.tell() >= len(source):
                return index,None
            return index, encoded.getvalue()

    with ThreadPoolExecutor(max_workers=5) as pool:
        replace = {index: payload for index, payload in pool.map(resize, image_views.items()) if payload}
    new_binary = bytearray()
    for index, view in enumerate(data["bufferViews"]):
        assert view["buffer"] == 0 and "extensions" not in view
        start, length = view.get("byteOffset",0),view["byteLength"]
        payload = replace.get(index, memoryview(binary)[start:start+length])
        assert payload
        view["byteOffset"] = len(new_binary)
        view["byteLength"] = len(payload)
        new_binary.extend(payload)
        new_binary.extend(b"\0"*((-len(new_binary))%4))
    data["buffers"][0]["byteLength"] = len(new_binary)
    doc = json.dumps(data,ensure_ascii=False,separators=(",",":")).encode()
    doc += b" "*((-len(doc))%4)
    target = folder / "scene.optimizing.glb"
    try:
        with target.open("xb") as f:
            f.write(struct.pack("<4s4I",b"glTF",2,28+len(doc)+len(new_binary),len(doc),0x4e4f534a))
            f.write(doc)
            f.write(struct.pack("<II",len(new_binary),0x4e4942))
            f.write(new_binary)
        glb(target)
        assert target.stat().st_size <= before, (folder, target.stat().st_size,before)
        os.replace(target,path)
    finally:
        target.unlink(missing_ok=True)
    record = {"originalBytes":previous["originalBytes"] if previous else before,
              "bytes":path.stat().st_size,
              "optimizedImages":len(replace)+(previous["optimizedImages"] if previous else 0),
              "hiddenTargetingPrimitives":hidden}
    certificate.write_text(json.dumps(record),encoding="utf-8")
    print("OPTIMIZED",folder.name,record,flush=True)


root = Path(__file__).resolve().parents[1] / "work/map-extraction/web-release-staging"
for slug in sys.argv[1:]:
    optimize(root / slug)
