"""Resample authored pawn exclusion volumes for the fine contact survey."""
import json, re, os
from pathlib import Path
import bpy
from importlib.util import spec_from_file_location,module_from_spec
root=Path(__file__).resolve().parents[1]
spec=spec_from_file_location("prep",root/"tools/prepare-map-release.py")
prep=module_from_spec(spec)
spec.loader.exec_module(prep)
out=root/os.getenv("STRATLAB_SURVEY_DIR","work/point-fix")
for slug,anchors in json.loads((out/"anchors.json").read_bytes()).items():
    ref=json.loads((prep.CHECK/slug/"reference.json").read_bytes())["en"]
    native=ref["assetPath"].split("/")[-2]
    folder=(root/"work/valmap-1022/usd" if slug=="ascent" else prep.EXTRACT/"standard-maps")/"ShooterGame/Content/Maps"/native
    path,=[p for p in folder.glob("*.usda") if re.fullmatch(native+r"_BV_?Pawn",p.stem,re.I)]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    prep.load_usd(path,visible=False,materials=False)
    entries=[]
    for obj in bpy.data.objects:
        if obj.type!="MESH":continue
        names=tuple(prep.ancestry(obj))
        if any(prep.COLLISION["unwalkable"].search(n) for n in names):
            entries.append((obj,obj.matrix_world.copy(),names))
    tree,_=prep.build_tree(entries,(-500,500,-500,500,-100,100),volumes=True)
    fields=json.loads((out/f"{slug}-field.json").read_bytes())
    masks=[]
    for anchor,field in zip(anchors,fields):
        pos=anchor["best"]
        blocked=[]
        if tree:
            for i,y in enumerate(field):
                x=pos["x"]+(i%61-30)/20
                z=pos["z"]+(i//61-30)/20
                if prep.surface.inside_unwalkable(tree,x,y/100 if isinstance(y,int) else pos["y"],z):
                    blocked.append(i)
        masks.append(blocked)
    print("VOLUMES",slug,len(entries),sum(map(len,masks)),flush=True)
    (out/f"{slug}-volumes.json").write_text(json.dumps(masks))
