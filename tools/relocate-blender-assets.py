"""Relink a copied .blend to project-local assets and verify its image dependencies."""
from pathlib import Path
import bpy, json, os

root = Path(__file__).resolve().parents[1]
old = Path('C:/Users/user/Documents/Codex/2026-10-22/referenced-chatgpt-conversation-this-is-an')
blend = Path(bpy.data.filepath)
old_blend = old / blend.relative_to(root)
mappings = [
    ('C:/Users/user/Documents/Codex/work/valmap-1022', str(root / 'work/valmap-1022')),
    (str(old), str(root)),
]

def normalize(value):
    return value.replace('\\', '/')

def relocate(value):
    normalized = normalize(value)
    for source, target in mappings:
        source = normalize(source)
        if normalized.lower().startswith(source.lower() + '/'):
            return normalize(target) + normalized[len(source):]
    return normalized

def exists(path): return os.path.isfile('\\\\?\\' + str(path.resolve()))
changed = 0
missing = []
outside = []
for collection in (bpy.data.images, bpy.data.libraries, bpy.data.movieclips, bpy.data.sounds, bpy.data.cache_files):
    for item in collection:
        value = getattr(item, 'filepath', '')
        if not value or value.startswith('<'):
            continue
        current = Path(bpy.path.abspath(value))
        if value.startswith('//'):
            original = Path(os.path.normpath(str(old_blend.parent / value[2:])))
            target = Path(relocate(str(original)))
            # A second run should retain already-correct project-relative paths.
            if exists(current) and current.is_relative_to(root):
                target = current
        else:
            target = Path(relocate(value))
        if exists(target):
            relative = bpy.path.relpath(str(target), start=str(blend.parent))
            if relative != value:
                item.filepath = relative
                changed += 1
            if not target.is_relative_to(root):
                outside.append(str(target))
        elif not getattr(item, 'packed_file', None) and getattr(item, 'source', '') not in {'GENERATED', 'VIEWER'}:
            missing.append({'name': item.name, 'path': str(target)})

# Retain the copied historical .blend1 snapshots instead of overwriting them.
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(blend), check_existing=False)
report = {'file': str(blend.relative_to(root)), 'images': len(bpy.data.images),
          'objects': len(bpy.context.scene.objects), 'relinked': changed,
          'missing': missing, 'outsideProject': outside}
output = root / 'diagnostics' / (blend.stem + '-relocation.json')
output.write_text(json.dumps(report, indent=2), encoding='utf-8')
print('BLEND_RELOCATION', json.dumps({'file': report['file'], 'objects': report['objects'], 'images': report['images'], 'relinked': changed, 'missing': len(missing), 'outsideProject': len(outside)}), flush=True)
