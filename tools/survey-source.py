"""Sample exported USD geometry independently of the web placement grid."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import json, math, os, re, sys
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1]
out = root / os.getenv("STRATLAB_SURVEY_DIR", "work/point-fix")
spec = spec_from_file_location("prep", root / "tools/prepare-map-release.py")
prep = module_from_spec(spec)
spec.loader.exec_module(prep)
if os.getenv("STRATLAB_DIRECTION_AUDIT"):
    out.mkdir(parents=True,exist_ok=True)
    anchors = json.loads((root/"work/label-review/anchors.json").read_bytes())
else:
    anchors = json.loads((out / "anchors.json").read_bytes())
effects = json.loads((root / "src/viewer/map-procedural-materials.json").read_bytes())
up = Vector((0, 1, 0))
sides = [Vector(v) for v in [(1,0,0),(-1,0,0),(0,0,1),(0,0,-1)]]

def survey(slug):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = prep.EXTRACT / "ascent-visible.usda" if slug == "ascent" else prep.CHECK / slug / f"{slug}-visible.usda"
    prep.load_usd(path)
    points = [p["best"] for p in anchors[slug]]
    if os.getenv("STRATLAB_DIRECTION_AUDIT"):
        points.extend(a["best"] for a in json.loads((out.parent/"point-fix/anchors.json").read_bytes())[slug])
    bounds = tuple(v for k in "xzy" for v in (min(p[k] for p in points)-4,max(p[k] for p in points)+4))
    if os.getenv("STRATLAB_REVIEW"):
        bounds=(-250,250,-250,250,-40,40)
    def classify(obj, name):
        if (name.startswith(("M_Plummet_FloorSymbol_Glow","M_Flat_RadialGlow")) or prep.surface.decorative(name) or re.match(r"^(M_SuperGrid_|Callout_Volume_Material|Alt5_P_W_Inst|Rook_HeadHeightRef_MAT)",name,re.I)
            or re.sub(r"\.\d+$","",name) in effects.get(slug,{})):
            return None
        return name
    # The published Icebox omits the wind planes (repair-release-helpers.py).
    entries = [entry for entry in prep.visual_entries()
               if not any(n.startswith("VFX_WindStreaks_") for n in entry[2])]
    if os.getenv("STRATLAB_DUAL"):
        import runpy
        runpy.run_path(str(root/"tools/survey-dual.py"))["run"](slug,prep,entries,out,classify)
        return
    if os.getenv("STRATLAB_CONTACT"):
        import runpy
        runpy.run_path(str(root/"tools/survey-contact.py"))["check"](slug,prep,entries,out,anchors[slug],classify)
        return
    if os.getenv("STRATLAB_PROPS"):
        import runpy
        runpy.run_path(str(root/"tools/survey-props.py"))["bake"](slug,prep,entries,out,classify)
        return
    tree, tags = prep.build_tree(entries,bounds,classify_face=classify)
    assert tree
    if os.getenv("STRATLAB_REVIEW"):
        import runpy
        runpy.run_path(str(root/"tools/review-routes.py"))["review"](slug,tree,tags,prep,out,anchors[slug])
        return
    def supporting_layer(hit,n,index,x,y,z,step):
        # On a gravel cluster a steep pebble face can hide a level face
        # a few centimetres below it. Never look through a wall or a stair.
        if hit is not None and 0 < n.y < .65 and tags[index].startswith("Gravel_0_M0_PebblesRocks_MI"):
            for pt,normal,face in prep.surface.hits(tree,(x,hit.y-.008,z),-up,.072):
                if normal.y>=.65 and abs(pt.y-y)<=step:
                    return pt,normal,face
        return hit,n,index

    def sample(x,y,z,step):
        hit,n,index,_ = tree.ray_cast(Vector((x,y+step,z)),-up,step*2)
        hit,n,index=supporting_layer(hit,n,index,x,y,z,step)
        if hit is None or abs(n.y)<.65:
            return None, "floor"
        base = Vector((x,hit.y,z))
        if tree.ray_cast(base+up*.09,up,1.91)[0] is not None:
            return hit.y, "ceiling"
        for h in (.5,1,1.68):
            if any(tree.ray_cast(base+up*h,d,.21)[0] is not None for d in sides):
                return hit.y, "side"
        return hit.y, "ok"
    if slug == "summit":
        # Plummet_VFX.usda places a translucent sprite stack at (10.4,59).
        # Only replace the stack height where an actual support exists below.
        grid = json.loads((root/"public/maps/summit/placement.json").read_bytes())
        edits = []
        for key, heights in grid["cells"].items():
            if 216 not in heights:
                continue
            iz, ix = divmod(int(key), grid["width"])
            x = grid["x0"] + ix*grid["step"]
            z = grid["z0"] + iz*grid["step"]
            if abs(x-10.4)>1.9 or abs(z-59)>1.9:
                continue
            h, reason = sample(x,2,z,.1)
            if reason=="ok":
                edits.append(dict(x=x,z=z,unsupportedCm=[216],supportedCm=round(h*100)))
        (out/"summit-floor.json").write_text(json.dumps(edits))
        for point in points:
            for edit in edits:
                if point["x"]==edit["x"] and point["z"]==edit["z"] and point["y"]==2.16:
                    point["y"]=edit["supportedCm"]/100
    # Independent high resolution footprint scan around map landmarks.
    def footprint(x, y, z, details=False):
        hit, n, index, _ = tree.ray_cast(Vector((x,y+.44,z)),-up,.88)
        hit,n,index=supporting_layer(hit,n,index,x,y,z,.44)
        if hit is None or n.y < .64 or prep.surface.UNSUITABLE_SUPPORT.search(tags[index]):
            return None
        h = hit.y
        if tree.ray_cast(Vector((x,h+.06,z)),up,1.94)[0] is not None:
            return ("head",round(h*100)) if details else "head"
        for dy in (.43,.95,1.5,1.85):
            pos = Vector((x,h+dy,z))
            for d in prep.surface.DIRECTIONS:
                if tree.ray_cast(pos,d,.30999)[0] is not None:
                    return ("side",round(h*100)) if details else "side"
        return round(h*100)
    if os.getenv("STRATLAB_DIRECTION_AUDIT"):
        import runpy
        runpy.run_path(str(root/"tools/survey-directions.py"))["run"](
            slug, out, tree, tags, prep.surface, footprint, supporting_layer)
        return
    levels = []
    fields = []
    rows = []
    for p in points:
        x,y,z = (p[k] for k in "xyz")
        height,status = sample(x,y,z,.15)
        ground,_,idx,_ = tree.ray_cast(Vector((x,y+1.6,z)),-up,4)
        center,_,ci,_ = tree.ray_cast(Vector((x,y+1.6,z)),Vector((.5,-math.sqrt(.75),0)),5)
        field = [footprint(x+dx/20,y,z+dz/20,True) for dz in range(-30,31) for dx in range(-30,31)]
        levels.append({i:v[1] for i,v in enumerate(field) if isinstance(v,tuple)})
        fields.append([v[0] if isinstance(v,tuple) else v for v in field])
        routes = []
        capsule = []
        for angle in range(0,360,45):
            a = math.radians(angle)
            capsule.append(all(isinstance(footprint(x+i*math.cos(a)/40,y,z+i*math.sin(a)/40), int)
                               for i in range(41)))
            h = y
            for i in range(1,9):
                h,reason = sample(x+i*math.cos(a)/8,h,z+i*math.sin(a)/8,.431)
                if reason != "ok":
                    break
            routes.append(reason)
        rows.append(dict(capsule=capsule,height=height,status=status,routes=routes,
            ground=tags[idx] if idx is not None else None,
            center=tags[ci] if ci is not None else None,
            centerY=center.y if center is not None else None))
    (out / f"{slug}-levels.json").write_text(json.dumps(levels))
    (out / f"{slug}-field.json").write_text(json.dumps(fields))
    (out / f"{slug}-usd.json").write_text(json.dumps(rows),encoding="utf8")
    print("SURVEY",slug,len(rows),flush=True)

for slug in sys.argv[sys.argv.index("--")+1:] or anchors:
    if os.getenv("STRATLAB_DIRECTION_AUDIT") or os.getenv("STRATLAB_DUAL") or os.getenv("STRATLAB_CONTACT") or os.getenv("STRATLAB_PROPS") or os.getenv("STRATLAB_REVIEW") or os.getenv("STRATLAB_RESCAN") or not (out / f"{slug}-levels.json").exists():
        survey(slug)
