"""Recover color multipliers that the GLB exporter dropped from USD textures."""
from io import BytesIO
import json
import os
from pathlib import Path
import re
import struct

from PIL import Image, ImageChops, ImageStat


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'work/map-extraction/standard-maps/ShooterGame/Content'
SUFFIX = re.compile(r'(?:\.\d+)+$')
TOLERANCE = .0001


def source_key(material, texture):
    # Blender duplicate suffixes are incidental. Keep authored _1, _MI, etc.
    return tuple(SUFFIX.sub('', part).casefold() for part in (material, texture))


def average_image_error(a, b):
    return max(ImageStat.Stat(ImageChops.difference(a,b)).mean)


def preview_pixels(source):
    with Image.open(source) as image:
        return image.convert('RGB').resize((48,48), Image.Resampling.LANCZOS)


def original_tints(files):
    choices = {}
    sources = {}
    aliases = {}
    authored = set()
    for path in files:
        text = path.read_text(encoding='utf-8-sig')
        # USD override slots can append _1, _2, etc. Only follow explicit
        # references, since an authored name may itself end in a number.
        for alias, ref in re.findall(
            r'def Material "([^"]+_\d+)"\s*\(\s*prepend references = @([^@]+\.usda)@',
            text,
        ):
            if re.sub(r'_\d+$', '', alias).casefold() == Path(ref).stem.casefold():
                aliases.setdefault(alias.casefold(), set()).add(Path(os.path.normpath(path.parent / ref)))
        if 'def Material "' in text:
            authored.add(path.stem.casefold())
        connected = re.search(r'color3f inputs:diffuseColor\.connect = <[^>]+/([^/>]+)\.outputs:rgb>', text)
        if not connected:
            continue
        shader = re.search(r'def Shader "'+re.escape(connected[1])+r'"\s*\{([^}]+)\}', text)
        if not shader or 'UsdUVTexture' not in shader[1] or '"sRGB"' not in shader[1]:
            continue
        input_file = re.search(r'asset inputs:file = @([^@]+)@',shader[1])
        scale = re.search(r'float4 inputs:scale = \(([^)]+)\)',shader[1])
        if not input_file or not scale or 'inputs:bias' in shader[1]:
            continue
        color = tuple(map(float,scale[1].split(',')))[:3]
        if min(color)<0 or max(color)>8:
            continue
        target = (path.parent/input_file[1]).resolve()
        if target.is_relative_to(SOURCE) and target.is_file():
            key = source_key(path.stem, target.stem)
            choices.setdefault(key,{}).setdefault(color,set()).add(target)
            sources[path] = key
    for alias, paths in aliases.items():
        if alias in authored or len(paths) != 1:
            continue
        key = sources.get(next(iter(paths)))
        if key:
            choices[alias, key[1]] = choices[key]
    return choices


def collect_map(path, choices, previews):
    used, changed = {}, {}
    with path.open('rb') as f:
        magic,version,size,length,chunk=struct.unpack('<4s4I',f.read(20))
        assert magic==b'glTF' and version==2 and size==path.stat().st_size and chunk==0x4e4f534a, path
        doc=json.loads(f.read(length))
        buffer_start=28+length
        material_indices={p['material'] for node in doc['nodes'] if 'mesh' in node
                          for p in doc['meshes'][node['mesh']]['primitives'] if 'material' in p}
        for index in material_indices:
            material=doc['materials'][index]
            pbr=material.get('pbrMetallicRoughness',{})
            tex=pbr.get('baseColorTexture')
            color=pbr.get('baseColorFactor',[1,1,1,1])[:3]
            if not tex or any(abs(v-1)>TOLERANCE for v in color):
                continue
            image_index=doc['textures'][tex['index']]['source']
            image=doc['images'][image_index]
            name=SUFFIX.sub('',material.get('name',''))
            texture=SUFFIX.sub('',image.get('name',''))
            # Keep the exported spelling in the manifest for the GLTFLoader.
            values=choices.get(source_key(name,texture),{})
            if len(values)!=1:
                continue
            tint, originals=next(iter(values.items()))
            if all(abs(v-1)<=TOLERANCE for v in tint):
                continue
            if image_index not in used:
                view=doc['bufferViews'][image['bufferView']]
                f.seek(buffer_start+view.get('byteOffset',0))
                used[image_index]=preview_pixels(BytesIO(f.read(view['byteLength'])))
            for original in sorted(originals):
                if original not in previews:
                    previews[original]=preview_pixels(original)
                if average_image_error(previews[original],used[image_index])<=1.25:
                    changed[f'{name}|{texture}']=[round(v,6) for v in tint]
                    break
    return dict(sorted(changed.items()))


def build():
    choices=original_tints(SOURCE.rglob('*.usda'))
    if not choices:
        raise ValueError(f'No source tints found under {SOURCE}')
    previews={}
    result={path.parent.name:collect_map(path,choices,previews)
            for path in sorted((ROOT/'public/maps').glob('*/scene.glb'))}
    for map_id,tints in result.items():
        print(map_id,len(tints),flush=True)
    (ROOT/'src/viewer/map-surface-tints.json').write_text(json.dumps(result,separators=(',',':'))+'\n',encoding='utf-8')


if __name__=='__main__':
    build()
