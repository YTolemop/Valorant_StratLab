"""Inspect each mismatch at actual simulated foot heights, separately from the fixed straight probe."""
import json, math
from mathutils import Vector
def run(slug, prep, entries, out, classify):
    def face(o,name):
        if name.startswith("M_Flat_RadialGlow"):return None
        return classify(o,name)
    read=lambda p:json.loads(p.read_bytes())
    results=[]
    up=Vector((0,1,0))
    def probe(x,y,z):
        support=None
        for radius in (0,.05,.1,.15,.2,.25,.3,.31):
            for j in range(16 if radius else 1):
                a=math.pi*j/8
                pt=Vector((x+radius*math.cos(a),y+.15,z+radius*math.sin(a)))
                h,n,k,_=tree.ray_cast(pt,-up,.30)
                if h is not None and n.y>=.64 and not prep.surface.UNSUITABLE_SUPPORT.search(tags[k]):
                    support=[radius,round(h.y,4),tags[k]]
                    break
            if support:break
        obstacle=None
        for dy in (.43,.95,1.5,1.85):
            for d in prep.surface.DIRECTIONS:
                h,n,k,dist=tree.ray_cast(Vector((x,y+dy,z)),d,.30999)
                if h is not None and (not obstacle or dist<obstacle[0]):
                    obstacle=[round(dist,4),tags[k],dy]
        h,n,k,dist=tree.ray_cast(Vector((x,y+.15,z)),up,1.85)
        return [support,obstacle,[round(dist+.15,4),tags[k]] if h is not None else None]
    for group in ['point-fix','label-review']:
        anchors=read(out/group/'anchors.json')[slug]
        w=read(out/group/f'{slug}-walk.json')
        u=read(out.parent/group/f'{slug}-usd.json')
        baseline=out.parent/'dual-review'/group
        previous=read(baseline/f'{slug}-walk.json')
        source=read(baseline/f'{slug}-usd.json')
        for i,(a,r,s) in enumerate(zip(anchors,w,u,strict=True)):
            ids=[j for j,t in enumerate(r['routes']) if t['pass']!=s['capsule'][j]
                 or previous[i]['routes'][j]['pass']!=source[i]['capsule'][j]]
            if not ids and not (group=='label-review' and a['name'] in ('Mid Top','B Fence') and slug in ('icebox','breeze')):continue
            x,y,z=a['best'].values()
            tree,tags=prep.build_tree(entries,(x-3,x+3,z-6,z+6,y-3,y+5),classify_face=face)
            if group=='label-review' and slug=='icebox' and a['name']=='B Fence':
                scan=[]
                for dx in range(-8,9):
                    for dz in range(-12,81):
                        xx=x+dx*.25;zz=z+dz*.05
                        scan.append([xx,zz,*probe(xx,y,zz)])
                (out/'fence.json').write_text(json.dumps(scan))
            if group=='label-review' and slug=='breeze' and a['name']=='Mid Top':
                layers=[]
                for pt,n,k in prep.surface.hits(tree,(x,y+.3,z),-up,.6):
                    layers.append([round(pt.y,5),round(n.y,4),tags[k]])
                (out/'gravel.json').write_text(json.dumps(layers))
            for j in ids:
                t=r['routes'][j];angle=j*math.pi/4
                samples=[probe(*p) for p in t['path']]
                straight=[]
                for m in range(41):
                    xx=x+math.cos(angle)*m/40;zz=z+math.sin(angle)*m/40
                    pt,n,k,_=tree.ray_cast(Vector((xx,y+.44,zz)),-up,.88)
                    why='ok'
                    if pt is None:why='gap'
                    elif n.y<.64:why='steep'
                    elif prep.surface.UNSUITABLE_SUPPORT.search(tags[k]):why='decor'
                    else:
                        _,side,head=probe(xx,pt.y,zz)
                        if side:why='side'
                        elif head:why='head'
                    if why!='ok':straight.append([m*2.5,why,tags[k] if pt is not None else None])
                results.append(dict(group=group,i=i,j=j,name=a['name'],passed=t['pass'],samples=samples,straight=straight))
    (out/f'{slug}-dual.json').write_text(json.dumps(results))
    print('DUAL',slug,len(results),flush=True)
