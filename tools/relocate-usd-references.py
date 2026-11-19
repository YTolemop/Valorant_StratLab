"""Use project-relative asset references in the consolidated USD files."""
from pathlib import Path
import json, os, re

root = Path(__file__).resolve().parents[1]
mappings = [
    ('C:/Users/user/Documents/Codex/work/valmap-1022', root / 'work/valmap-1022'),
    ('C:/Users/user/Documents/Codex/2026-10-22/referenced-chatgpt-conversation-this-is-an', root),
]
def long(path): return '\\\\?\\' + str(path.resolve())
changed = []
for directory, _, files in os.walk(long(root / 'work')):
    for name in files:
        if not name.endswith('.usda'):
            continue
        path = Path(directory[4:]) / name
        source = Path(long(path)).read_text(encoding='utf-8-sig')
        def update(match):
            value = match[1].replace('\\', '/')
            for prefix, target in mappings:
                if value.lower().startswith(prefix.lower() + '/'):
                    absolute = target / value[len(prefix) + 1:]
                    return '@' + Path(os.path.relpath(absolute, path.parent)).as_posix() + '@'
            return match[0]
        result = re.sub(r'@([^@\r\n]+)@', update, source)
        if source != result:
            Path(long(path)).write_text(result, encoding='utf-8')
            changed.append(str(path.relative_to(root)))

seen = set()
missing = []
def inspect(path):
    path = path.resolve()
    if path in seen:
        return
    seen.add(path)
    text = Path(long(path)).read_text(encoding='utf-8-sig')
    for value in re.findall(r'@([^@\r\n]+)@', text):
        dependency = (path.parent / value).resolve()
        if not os.path.isfile(long(dependency)):
            missing.append({'file': str(path.relative_to(root)), 'asset': value})
        elif dependency.suffix == '.usda':
            inspect(dependency)
inspect(root / 'work/map-extraction/ascent-visible.usda')
report = {'rewritten': changed, 'verifiedUsdFiles': len(seen), 'missingReferences': missing}
(root / 'diagnostics/project-usd-relocation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'rewritten': len(changed), 'verifiedUsdFiles': len(seen), 'missing': len(missing)}))
