"""Track support under moving feet where a fixed-height centre probe fails."""
import json,math
from mathutils import Vector
def check(slug,prep,entries,out,anchors,filter_face):
    root=out.parent/'point-fix'
    read=lambda name:json.loads((root/f'{slug}-{name}.json').read_bytes())
    walks=read('walk')
    usd=read('usd')
    groups={}
    for i,(w,u) in enumerate(zip(walks,usd)):
        failing=[j for j,r in enumerate(w['routes']) if r['pass'] and not u['capsule'][j]]
        if not failing:continue
        x,y,z=anchors[i]['best'].values()
        def select(o,name):
            if name.startswith("M_Flat_RadialGlow"):return None
            return filter_face(o,name)
        tree,tags=prep.build_tree(entries,(x-2,x+2,z-2,z+2,y-2,y+3),classify_face=select)
        up=Vector((0,1,0))
        for j in failing:
            checked=[]
            for xx,yy,zz in w['routes'][j]['path']:
                nearest=None
                for radius in (0,.05,.10,.15,.20,.25,.30,.31):
                    for step in range(16 if radius else 1):
                        t=math.pi*step/8
                        q=Vector((xx+radius*math.cos(t),yy+.15,zz+radius*math.sin(t)))
                        hit,n,index,_=tree.ray_cast(q,-up,.30)
                        if hit is not None and n.y>=.64 and not prep.surface.UNSUITABLE_SUPPORT.search(tags[index]):
                            nearest=[radius,round(hit.y-yy,3),tags[index]]
                            break
                    if nearest:break
                checked.append(nearest)
            groups[f'{i}/{j*45}']=checked
    (out/f'{slug}-contact.json').write_text(json.dumps(groups))
    print('SUPPORT',slug,len(groups),flush=True)
