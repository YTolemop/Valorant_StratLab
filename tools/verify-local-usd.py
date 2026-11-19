"""Import the project-local combined USD without saving over a working scene."""
from pathlib import Path
import bpy, json, time

root = Path(__file__).resolve().parents[1]
started = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
status = bpy.ops.wm.usd_import(
    filepath=str(root / 'work/map-extraction/ascent-visible.usda'),
    import_materials=False, import_cameras=False, import_lights=False,
    import_visible_only=True, apply_unit_conversion_scale=True,
    support_scene_instancing=True,
)
report = {
    'status': sorted(status),
    'objects': len(bpy.context.scene.objects),
    'meshObjects': sum(o.type == 'MESH' for o in bpy.context.scene.objects),
    'seconds': round(time.time() - started, 2),
}
(root / 'diagnostics/project-local-usd-import.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print('LOCAL_USD_IMPORT', json.dumps(report), flush=True)
assert status == {'FINISHED'} and report['objects'] == 17273, report
