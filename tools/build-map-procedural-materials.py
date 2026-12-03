"""Read authored settings where procedural shaders exported as solid gray surfaces."""
import json
from pathlib import Path
import re
import struct


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'work/map-extraction/standard-maps/ShooterGame/Content'
RECIPES = {
    'abyss': {
        'M_Flat_CapsuleGlow': None,
        'M_Infinity_Water_Pools': 'Color and Opacity',
        'M_Infinity_Water_PoolsMainWaterfall': 'Color and Opacity',
    },
    'breeze': {
        'M_Flat_CapsuleGlow': None,
        'M_Foxtrot_Caustics_Pitwall': None,
        'M_Foxtrot_Caustics_Pyramids': None,
        'M_Foxtrot_Water_Pyramid': 'Water Color and Opacity Sunlight',
    },
    'corrode': {'M_Flat_CapsuleGlow': None},
    'icebox': {'M_Flat_CapsuleGlow': None},
    'lotus': {
        'M_Jam_SpriteStack_DustMotes': None,
        'M_Jam_Water_BSiteFountain_Caustics': None,
        'M_Jam_Water_CBConnector_LightOverlay': None,
        'M_Jam_Water_Canal_Stream_Shadow': None,
        'M_Jam_Water_Csite_BackWall_Caustics_Update': None,
        'M_Jam_Water_DefVista_ShadowOverlay': None,
        'M_Jam_Water_ElephantFountain_Caustics': None,
    },
    'pearl': {
        'M_Flat_CapsuleGlow': None,
        'M_Foxtrot_Dustmotes_Cylinder_Inst': None,
        'M_Pitt_Caustics_Box': None,
        'M_Pitt_Dome_Glass': 'FogWaterColor',
    },
    'summit': {
        'M_Flat_CapsuleGlow': None,
        'M_Flat_CapsuleGlow_SingleSided': None,
        'M_Plummet_AtkSpawn_Pond_WaterSurface': 'Water Color and Opacity Shade',
        'M_Plummet_Medbay_Water_Surface': 'Water Color and Opacity Shade',
        'M_Plummet_Water_BSite_ContainerSurface': 'Water Surface Color and Opacity',
    },
    'sunset': {'M_Flat_CapsuleGlow': None, 'M_Juliett_Water_Caustics': None},
}


def build():
    names = {name for recipes in RECIPES.values() for name in recipes}
    sources = {}
    for path in SOURCE.rglob('*.json'):
        if path.stem in names:
            assert path.stem not in sources, path
            sources[path.stem] = json.loads(path.read_text(encoding='utf-8-sig'))

    result = {}
    for slug, recipes in RECIPES.items():
        path = ROOT/'public/maps'/slug/'scene.glb'
        with path.open('rb') as model:
            magic, version, _, length, chunk = struct.unpack('<4s4I', model.read(20))
            assert magic == b'glTF' and version == 2 and chunk == 0x4e4f534a, path
            scene = json.loads(model.read(length))
        defaults = set()
        for material in scene['materials']:
            name = re.sub(r'\.\d+$', '', material.get('name', ''))
            pbr = material.get('pbrMetallicRoughness', {})
            if (name in recipes and 'baseColorTexture' not in pbr
                and material.get('alphaMode','OPAQUE') == 'OPAQUE'):
                defaults.add(name)
        assert defaults == set(recipes), (slug, defaults)
        preview = {}
        for name, color in recipes.items():
            source = sources[name]
            assert source['BlendMode'] in (2, 3, 4, 5), name
            if color is None:
                assert source['BlendMode'] == 4 or (
                    source['IsNull'] and not source['Textures']
                ), name
                preview[name] = None
            else:
                rgba = source['Colors'][color]
                preview[name] = {'color':[rgba[c] for c in 'RGB']}
                if color == 'FogWaterColor':
                    assert source['Scalars']['Density'] > 0, name
                    preview[name]['extinctionPerMeter'] = source['Scalars']['Density']*100
                else:
                    assert 0 < rgba['A'] < 1, name
                    preview[name]['opacity'] = rgba['A']
        result[slug] = preview
    (ROOT/'src/viewer/map-procedural-materials.json').write_text(
        json.dumps(result, indent=2)+'\n', encoding='utf-8'
    )
    print('Procedural material previews:', ', '.join(result))


if __name__ == '__main__':
    build()
