"""Optimize glTF-exported images without substituting Unreal packed textures."""
from pathlib import Path
import json
from PIL import Image

root = Path(__file__).resolve().parents[1] / 'public/maps/ascent'
gltf = json.loads((root / 'ascent-source.gltf').read_text())
color_images = set()
def collect_colors(value):
    if not isinstance(value, dict):
        return
    for key, child in value.items():
        if key in {'baseColorTexture', 'emissiveTexture', 'specularColorTexture', 'sheenColorTexture'}:
            source = gltf['textures'][child['index']].get('source')
            if source is not None:
                color_images.add(source)
        if isinstance(child, dict):
            collect_colors(child)
for material in gltf['materials']:
    collect_colors(material)

out = root / 'optimized-gltf-textures'
out.mkdir(exist_ok=True)
delivery = {'version': 1, 'images': {}}
before = after = 0
for index, image in enumerate(gltf['images']):
    uri = image.get('uri')
    if not uri:
        continue
    source = root / uri
    cap = 512 if index in color_images else 256
    with Image.open(source) as opened:
        rgba = opened.convert('RGBA')
        ratio = min(1, cap / max(rgba.size))
        size = tuple(max(1, round(d * ratio)) for d in rgba.size)
        # Resize channels independently: alpha can contain packed material data.
        result = Image.merge('RGBA', tuple(c.resize(size, Image.Resampling.LANCZOS) for c in rgba.split()))
        target = out / Path(uri).name
        result.save(target, optimize=True)
    before += source.stat().st_size
    if target.stat().st_size < source.stat().st_size:
        after += target.stat().st_size
        delivery['images'][uri] = {'uri': target.relative_to(root).as_posix(), 'size': list(size)}
    else:
        after += source.stat().st_size
(root / 'gltf-texture-delivery.json').write_text(json.dumps(delivery, separators=(',', ':')))
report = {'sourceImages': len(gltf['images']), 'optimizedImages': len(delivery['images']),
          'originalFileMiB': round(before / 1048576, 2), 'deliveredFileMiB': round(after / 1048576, 2),
          'policy': {'colorMax': 512, 'dataMax': 256},
          'note': 'Input is the glTF-exported PNG, preserving its converted channel layout. Original images remain available as fallback.'}
(root / 'gltf-texture-optimization-report.json').write_text(json.dumps(report, indent=2))
print(json.dumps(report))
