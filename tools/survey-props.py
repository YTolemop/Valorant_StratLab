"""Measure sub-cell clearance around confirmed side contacts on uneven support."""
import json
from mathutils import Vector

# Horizontal bounds of the two props, and the affected walking layer in metres.
PATCHES = {
    "bind": (3, 4, .5, 1.5, -1.59, "Rocks_1_M0_MediumChunk_MI"),
    "pearl": (-5.75, -4.75, -4.25, -3.25, 10.91, "Sign_0_M0_MuseumCb_MI"),
}

def bake(slug, prep, entries, folder, classify):
    if slug == "bind":
        # The fixed-height field misses the upper face after climbing the first step.
        tree,tags=prep.build_tree(entries,(.9,4.6,-.1,3.6,-2.5,2),classify_face=classify)
        banned=set(json.loads((folder.parent/"point-fix/bind-excluded.json").read_bytes())[6])
        rows=[]
        for index in range(61*61):
            if index in banned:continue
            iz,ix=divmod(index,61)
            iz+=5
            ix+=25
            hit,n,k,_=tree.ray_cast(Vector((ix/20,-.4,iz/20)),Vector((0,-1,0)),1.6)
            if hit is None or n.y<.64 or tags[k].split('.')[0]!=PATCHES[slug][-1]:continue
            if tree.ray_cast(hit+Vector((0,.01,0)),Vector((0,1,0)),1.99)[0] is not None:continue
            if any(tree.ray_cast(hit+Vector((0,h,0)),d,.30999)[0] is not None
                   for h in (.43,.95,1.5,1.85) for d in prep.surface.DIRECTIONS):continue
            cm=round(hit.y*100)
            if rows and rows[-1][0]==iz and rows[-1][2]==ix-1 and rows[-1][3]==cm:
                rows[-1][2]=ix
            else:rows.append([iz,ix,ix,cm,3])
        (folder/"bind-treads.json").write_text(json.dumps(rows))
        print("TREADS",len(rows),flush=True)
    patches = [PATCHES[slug]]
    if slug == "pearl":
        patches.append((48.25,49.25,3,4,8,"Door_0_M0_MidDoorB_MI"))
    if slug == "bind":
        patches.append((1.5,2.25,1.25,2.25,-1.28,PATCHES[slug][-1]))
    runs=[]
    for patch in patches:
        runs.extend(scan(prep, entries, patch))
    (folder/f"{slug}-detail.json").write_text(json.dumps(runs))
    print("CONTACT",slug,len(runs),flush=True)

def scan(prep, entries, patch):
    x0,x1,z0,z1,y,material = patch
    tree,_=prep.build_tree(entries,(x0-.4,x1+.4,z0-.4,z1+.4,y,y+2),
        classify_face=lambda obj,name: name if name.split('.')[0]==material else None)
    assert tree
    runs=[]
    # Cover the half diagonal of each 1 cm cell (7.1 mm) in addition to body radius.
    # Probe the body at the walking height, not at the tip of the prop below it.
    for iz in range(round(z0*100),round(z1*100)+1):
        for ix in range(round(x0*100),round(x1*100)+1):
            if not any(tree.ray_cast(Vector((ix/100,y+h,iz/100)),d,.3171)[0] is not None
                       for h in (.43,.95,1.5,1.85) for d in prep.surface.DIRECTIONS):
                continue
            if runs and runs[-1][0]==iz and runs[-1][2]==ix-1:
                runs[-1][2]=ix
            else:
                runs.append([iz,ix,ix,round(y*100),1])
    assert runs
    return runs
