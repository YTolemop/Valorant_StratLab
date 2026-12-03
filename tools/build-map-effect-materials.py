"""Select authored color and opacity-mask inputs for flow-map preview materials."""
import hashlib
import json
from pathlib import Path
import shutil


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'work/map-extraction/standard-maps/ShooterGame/Content'
DEST = ROOT / 'public/map-materials'
MANIFEST = ROOT / 'src/viewer/map-effect-materials.json'

# The USD preview sets these materials' flow vectors as diffuse RGB. Their
# exported parameter lists also contain the original effect mask and tint.
EFFECTS = {
    'M_Infinity_Vent_Directional': ('Noise_01_TEX', 'Color'),
    'M_Infinity_Water_AttackPathB_Waterfall_Mist_Overlay': ('Noise_01_TEX', 'Color'),
    '_0_SmokeRoof': ('CloudSharp_TEX_HR', 'Color'),
    'M_Jam_Water_Mist_Overlay_Flat': ('Noise_01_TEX', 'Color'),
    'M_Port_ArmorPodDark_DryIce': ('Noise_01_TEX', 'color'),
    'M_Port_Aurora': ('T_Port_Aurora_Mask', None),
    'M_Port_Clouds': ('Noise_01_TEX', 'Clouds Color'),
    'M_Port_FrostyGlass_Updated': ('T_Noise_Cloudy_PuffClumps_Grayscale', 'Frost Color'),
    'M_Port_Radianite_Smoke': ('CloudSharp_TEX_HR', 'Color'),
    'M_Canyon_Vent': ('Noise_01_TEX', None),
    'ReactorSteam_M': ('T_Foxtrot_CaveWater', 'Color'),
    'TerrariumMister_M': ('T_Foxtrot_CaveWater', 'Color'),
    'M_Rook_Steam': ('Noise_01_TEX', 'Color'),
    'M_Rook_SupercellCloudsTop_Static': ('T_Mask_Cloudy_Medium_Detail_Contrast_Low_Grayscale', 'ColorA'),
    'M_Rook_SupercellCloudsTop_Static_DepthFade': ('T_Mask_Cloudy_Medium_Detail_Contrast_Low_Grayscale', 'ColorA'),
    'M_Rook_SupercellSmoke_08_DetailsBottom': ('T_Mask_Cloudy_Medium_Detail_Contrast_Low_Grayscale', 'ColorA'),
    'M_Rook_Supercell_SaucerRim': ('wraith_dissolve_good90_blur_Grayscale', 'ColorA'),
    'M_Rook_Supercell_Wisps': ('Wraith_Scroll2_Grayscale', 'ColorA'),
    'M_Rook_Supercell_Wisps_Dark': ('T_Noise_WaterFoam_Grayscale', 'ColorA'),
    'M_SaltStreaksGround_Inst': ('Wraith_4Xtile90_blur_Grayscale', 'Emissive'),
    'M_SaltStreaksGround_Intense_Inst': ('Wraith_4Xtile90_blur_Grayscale', 'Emissive'),
}


def unchanged_source(paths, name):
    matches = paths.get(name, [])
    if not matches:
        raise ValueError(f'Missing source asset: {name}')
    if len({hashlib.sha256(p.read_bytes()).digest() for p in matches})!=1:
        raise ValueError(f'Ambiguous source asset: {name}')
    return matches[0]


def build():
    wanted = {name.lstrip('_')+'.json' for name in EFFECTS}
    wanted |= {name+'.png' for name,_ in EFFECTS.values()}
    assets = {}
    for path in SOURCE.rglob('*'):
        if path.name in wanted and path.is_file():
            assets.setdefault(path.name, []).append(path)
    manifest = {}
    DEST.mkdir(parents=True, exist_ok=True)
    for name,(mask,color) in sorted(EFFECTS.items()):
        source = unchanged_source(assets,name.lstrip('_')+'.json')
        instance = json.loads(source.read_text(encoding='utf-8-sig'))
        texture_names = {
            (t.get('ObjectPath') or t.get('AssetPathName') or '').rsplit('/',1)[-1].split('.')[0]
            for t in instance['Textures'].values() if isinstance(t,dict)
        }
        if mask not in texture_names or not any(n.startswith('FlowMap_') for n in texture_names):
            raise ValueError(f'Material source changed: {source.name}')
        png = unchanged_source(assets,mask+'.png')
        target = DEST / png.name
        if not target.is_file() or target.read_bytes()!=png.read_bytes():
            shutil.copyfile(png,target)
        raw_color = instance.get('Colors',{}).get(color) if color else None
        if color and not raw_color:
            raise ValueError(f'Missing authored color {color}: {source.name}')
        manifest[name] = {
            'mask':png.name,
            'color':[raw_color[c] for c in 'RGB'] if raw_color else None,
            'additive':instance['BlendMode']==3,
        }
    MANIFEST.write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
    print(len(manifest),'authored effect materials')


if __name__=='__main__':
    build()
