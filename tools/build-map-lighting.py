"""Read the primary sun from each map's standard-mode USD lighting layer."""
import json
import math
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
EXTRACT = ROOT / 'work/map-extraction'
MAPS = EXTRACT / 'standard-maps/ShooterGame/Content/Maps'
ASCENT = EXTRACT / 'fmodel-current/Output/Exports/ShooterGame/Content/Maps/Ascent'


def vector(text, name):
    return tuple(map(float,re.search(re.escape(name)+r' = \(([^)]+)\)',text)[1].split(',')))


def lights_from(layer):
    candidates = []
    for block in re.split(r'(?m)^    def Scope ',layer.read_text(encoding='utf-8-sig'))[1:]:
        name = block.split('"',2)[1]
        if not re.fullmatch(r'(?:DirectionalLight_)?Sun(?:Gray|\d+)?|Light_Source|DirectionalLight_Aurora_FillLight',name):
            continue
        light = re.search(r'def DistantLight "[^"]+"\s*\{([^}]+)\}',block)
        if light:
            candidates.append((name, light[1]))
    if len([name for name,_ in candidates if 'FillLight' not in name])!=1:
        raise ValueError(f'Expected exactly one primary light in {layer}: {len(candidates)}')
    lights = []
    for name,light in candidates:
        w,x,y,z = vector(light,'xformOp:orient')
        length = math.sqrt(w*w+x*x+y*y+z*z)
        w,x,y,z = (v/length for v in (w,x,y,z))
        # USD lights emit along local -Z. Three's light position points toward
        # the source, so rotate +Z and transform Z-up into Y-up.
        direction = (2*(x*z+w*y), 1-2*(x*x+y*y), -2*(y*z-w*x))
        intensity = float(re.search(r'float inputs:intensity = (\S+)',light)[1])
        color = vector(light,'inputs:color')
        assert intensity>0 and all(v>=0 for v in color), (layer,name)
        lights.append({'actor':name,'layer':layer.name,'direction':[round(v,9) for v in direction],
                       'color':list(color),'sourceIntensity':intensity})
    return lights


alignment = json.loads((EXTRACT/'map-verification/alignment.json').read_text(encoding='utf-8-sig'))
lighting = {}
for row in alignment:
    native = row['nativeRoot']
    layer = (ASCENT if native=='Ascent' else MAPS/native)/f'{native}_Lighting.usda'
    lighting[row['map'].lower()] = lights_from(layer)
(ROOT/'src/viewer/map-lighting.json').write_text(json.dumps(lighting,indent=2)+'\n',encoding='utf-8')
print('Primary lights:',', '.join(lighting))

# The recorded Bind A Bath reference exposes the original warm area light.
bind_layer = MAPS/'Duality/Duality_Lighting.usda'
source = bind_layer.read_text(encoding='utf-8-sig')
rect = re.search(r'def Scope "RectLight20"\s*\{\s*def RectLight "[^"]+"\s*\{([^}]+)\}', source)[1]
position = vector(rect,'xformOp:translate')
rot = vector(rect,'xformOp:orient')
local_lights = {'bind': [{
    'name':'RectLight20',
    'position':[position[0]/100, position[2]/100, -position[1]/100],
    'orientation':list(rot),
    'color':list(vector(rect,'inputs:color')),
    'sourceIntensity':float(re.search(r'float inputs:intensity = (\S+)',rect)[1]),
    'width':float(re.search(r'float inputs:width = (\S+)',rect)[1])/100,
    'height':float(re.search(r'float inputs:height = (\S+)',rect)[1])/100,
}]}
(ROOT/'src/viewer/map-area-lights.json').write_text(
    json.dumps(local_lights,indent=2)+'\n',encoding='utf-8'
)
