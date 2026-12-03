"""Read the exported shading model for the skyboxes used by the map viewer."""
import json
from pathlib import Path
import re
import struct


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'work/map-extraction/standard-maps/ShooterGame/Content'
SUFFIX = re.compile(r'\.\d+$')


def build():
    native = {}
    for path in (SOURCE/'Environment').rglob('Skybox*.json'):
        material = json.loads(path.read_text(encoding='utf-8-sig'))
        override = material.get('Properties', {}).get('BasePropertyOverrides', {})
        diffuse = material.get('Textures', {}).get('Diffuse', {}).get('ObjectPath')
        if not diffuse or material['BlendMode'] != 0:
            continue
        if override.get('ShadingModel') != 'EMaterialShadingModel::MSM_Unlit':
            continue
        key = path.stem + '|' + diffuse.rsplit('/', 1)[-1].split('.')[0]
        scale = material.get('Scalars', {}).get('Brightness', 1)
        assert key not in native or native[key] == scale, (path, key)
        native[key] = scale

    maps = {}
    for path in sorted((ROOT/'public/maps').glob('*/scene.glb')):
        with path.open('rb') as source:
            magic, version, _, length, chunk = struct.unpack('<4s4I', source.read(20))
            assert magic == b'glTF' and version == 2 and chunk == 0x4e4f534a, path
            doc = json.loads(source.read(length))
        sky = {}
        for material in doc['materials']:
            name = SUFFIX.sub('', material.get('name', ''))
            if not name.startswith('Skybox') or material.get('alphaMode', 'OPAQUE') != 'OPAQUE':
                continue
            pbr = material.get('pbrMetallicRoughness', {})
            texture_id = pbr.get('baseColorTexture', {}).get('index')
            if texture_id is None:
                continue
            texture = doc['images'][doc['textures'][texture_id]['source']].get('name', '')
            key = name + '|' + SUFFIX.sub('', texture)
            if key in native:
                sky[key] = native[key]
        if sky:
            maps[path.parent.name] = sky
    (ROOT/'src/viewer/map-sky-materials.json').write_text(
        json.dumps(maps, indent=2)+'\n', encoding='utf-8'
    )
    print('Original unlit skies:', ', '.join(maps))


if __name__ == '__main__':
    build()
