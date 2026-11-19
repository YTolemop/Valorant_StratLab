"""Run with the bundled Blender. Rebuild Hush's bindings from the game asset.

FModel exports the embedded SkeletalMesh_2 geometry but loses/reorders bindings.
The main TP_Paprika_S0_Skelmesh has the same section topology. Its UI-exported
properties are retained in work/hush-mesh-properties.json for verification.
"""
import bpy
import bmesh
import json
import re
import os
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'work/map-extraction/fmodel-current/Output/Exports/ShooterGame/Content/Characters'
MODEL = BASE / 'Paprika/S0/3P/Models/TP_Paprika_S0_Skelmesh/SkeletalMesh_2.usda'
CORRECTED = MODEL.with_name('Hush_Bindings.usda')
props = json.loads((ROOT / 'work/hush-mesh-properties.json').read_text(encoding='utf-8'))
embedded, primary = props[0], props[2]
assert embedded['LODModels'][0]['NumVertices'] == primary['LODModels'][0]['NumVertices']
def static_sections(mesh):
    return [{k: v for k, v in section.items() if k != 'CorrespondClothAssetIndex'}
            for section in mesh['LODModels'][0]['Sections']]
assert static_sections(embedded) == static_sections(primary), 'Topology differs; re-export instead of guessing'

materials = {
    'Body': BASE / 'Paprika/S0/3P/Materials/TP_Paprika_S0_MI.usda',
    'Hair': BASE / 'Paprika/S0/3P/Materials/TP_Paprika_S0_Hair_MI.usda',
    'Beads': BASE / 'Paprika/S0/Ability_4/1P/Materials/AB_Paprika_S0_4_Beads_MI.usda',
}
scope = '    def Scope "Materials"\n    {\n'
for key, path in materials.items():
    assert path.exists()
    relative = Path(os.path.relpath(path, MODEL.parent)).as_posix()
    scope += f'        def Material "{key}" (prepend references = @{relative}@) {{}}\n'
scope += '        def Material "Hidden" {}\n        def Material "Grenade" {}\n        def Material "Liquid" {}\n    }\n    '
text = MODEL.read_text(encoding='utf-8')
text = re.sub(r'    def Scope "Materials".*?(?=    def Mesh)', lambda _: scope, text, count=1, flags=re.S)
# The eye section is the translucent shared corneal overlay; the painted eyes
# are part of Body. Omit this engine-specific overlay along with sim/invis parts.
bindings = ['Body', 'Hidden', 'Hidden', 'Grenade', 'Liquid', 'Hair', 'Hidden', 'Body', 'Beads', 'Hidden', 'Hair']
def bind(match):
    section = match.group(0)
    i = int(match.group(1))
    section = re.sub(r'\n\s*rel material:binding = [^\n]+', '', section)
    return section.rsplit('}', 1)[0] + f'    rel material:binding = </SkeletalMesh_2/Materials/{bindings[i]}>\n        }}'
text, count = re.subn(r'def GeomSubset "Section_(\d+)".*?\n        \}', bind, text, flags=re.S)
assert count == 11
CORRECTED.write_text(text, encoding='utf-8')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.wm.usd_import(filepath=str(CORRECTED), import_materials=True, import_cameras=False, import_lights=False, apply_unit_conversion_scale=True)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
assert meshes
removed = 0
for obj in meshes:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    faces = [f for f in bm.faces if obj.data.materials[f.material_index].name.startswith('Hidden')]
    removed += len(faces)
    bmesh.ops.delete(bm, geom=faces, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    # UE vertex colors are shader masks, not a tint for glTF base color.
    for attribute in list(obj.data.color_attributes):
        obj.data.color_attributes.remove(attribute)

def shader(mat):
    mat.use_nodes = True
    return next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

grenade = bpy.data.materials.get('Grenade')
bs = shader(grenade)
image_path = BASE / 'Paprika/S0/Ability_Q/1P/Materials/AB_Paprika_S0_Q_RedirectFlash_DF.png'
assert image_path.exists()
tex = grenade.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = bpy.data.images.load(str(image_path))
grenade.node_tree.links.new(tex.outputs['Color'], bs.inputs['Base Color'])
# The small liquid insert uses an animated game shader; its static pink tint
# is an approximation, while mesh and diffuse/normal maps remain original.
shader(bpy.data.materials.get('Liquid')).inputs['Base Color'].default_value = (0.4, 0.025, 0.16, 1)
for mat in bpy.data.materials:
    bs = shader(mat)
    for name, value in [('Metallic', 0), ('Roughness', .8)]:
        for link in list(bs.inputs[name].links):
            mat.node_tree.links.remove(link)
        bs.inputs[name].default_value = value
    mat.use_backface_culling = False

bounds = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
minz, maxz = min(v.z for v in bounds), max(v.z for v in bounds)
for obj in bpy.context.scene.objects:
    if obj.parent is None:
        obj.location.z -= minz
out = ROOT / 'public/models/agents/hush.glb'
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_animations=False, export_yup=True, export_cameras=False, export_lights=False)
entry = {'url': '/models/agents/hush.glb', 'source': str(CORRECTED.relative_to(ROOT)), 'height': maxz-minz, 'pose': 'authored bind pose; no gameplay animation', 'materialStatus': 'native-textures'}
registry = ROOT / 'src/agent-models.json'
data = json.loads(registry.read_text(encoding='utf-8'))
data['Hush'] = entry
registry.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
report = {**entry, 'vertices': sum(len(o.data.vertices) for o in meshes), 'triangles': sum(len(o.data.polygons) for o in meshes), 'removedHiddenTriangles': removed, 'materialNotes': 'Original body/hair/beads/grenade diffuse and body/hair normals. Static liquid tint approximated; engine corneal overlay omitted.'}
(ROOT / 'work/hush-conversion.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print('HUSH', json.dumps(report), flush=True)

# A reproducible isolated preview, without changing game geometry or pose.
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.render.resolution_x = 900
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100
scene.world.color = (.18, .18, .18)
bpy.ops.object.camera_add(location=(3.8, -5.5, 2.7))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, 0, 1.05))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.6
scene.camera = camera
for location, power, size in [((2,-3,5),450,4),((-3,-1,3),280,3),((1,3,4),450,3)]:
    bpy.ops.object.light_add(type='AREA', location=location)
    light = bpy.context.object
    light.data.energy = power
    light.data.shape = 'DISK'
    light.data.size = size
    light.rotation_euler = (Vector((0,0,1))-light.location).to_track_quat('-Z','Y').to_euler()
scene.render.filepath = str(ROOT / 'outputs/Hush-原始模型.png')
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'work/hush-preview.blend'))
bpy.ops.render.render(write_still=True)
