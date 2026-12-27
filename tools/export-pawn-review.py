"""Export world-space pawn triangles for offline route checks (Blender)."""
import bpy,json,re
from pathlib import Path
from importlib.util import spec_from_file_location,module_from_spec
root=Path(__file__).resolve().parents[1]
spec=spec_from_file_location("prep",root/"tools/prepare-map-release.py")
prep=module_from_spec(spec)
spec.loader.exec_module(prep)
out=root/'work/pawn-review'
out.mkdir(exist_ok=True)
for slug in json.loads((root/'work/point-fix/anchors.json').read_bytes()):
    ref=json.loads((prep.CHECK/slug/"reference.json").read_bytes())["en"]
    native=ref["assetPath"].split("/")[-2]
    folder=(root/"work/valmap-1022/usd" if slug=="ascent" else prep.EXTRACT/"standard-maps")/"ShooterGame/Content/Maps"/native
    path,=[p for p in folder.glob("*.usda") if re.fullmatch(native+r"_BV_?Pawn",p.stem,re.I)]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    prep.load_usd(path,visible=False,materials=True)
    items=[]
    for obj in bpy.data.objects:
        if obj.type!="MESH" or not obj.data.polygons:continue
        vertices=[obj.matrix_world@v.co for v in obj.data.vertices]
        items.append(dict(name='/'.join(prep.ancestry(obj)),mat=[s.name for s in obj.material_slots],
            pts=[[round(v.x,5),round(v.z,5),round(-v.y,5)] for v in vertices],
            faces=[list(f.vertices) for f in obj.data.polygons]))
    print(slug,len(items),items[0]['name'],items[0]['mat'],flush=True)
    (out/(slug+'.json')).write_text(json.dumps(items))
