"""Compare a locked-height ray with the same ray at simulated feet and a support disk."""
import json, math
from mathutils import Vector

def run(slug, out, tree, tags, surface, footprint, layer):
    read=lambda p:json.loads(p.read_bytes())
    up=Vector((0,1,0))
    def support(x,y,z):
        for radius in (0,5,10,15,20,25,30,31):
            for i in range(16 if radius else 1):
                a=i*math.pi/8
                xx=x+radius*.01*math.cos(a)
                zz=z+radius*.01*math.sin(a)
                h,n,k,_=tree.ray_cast(Vector((xx,y+.15,zz)),-up,.30)
                if h is not None and n.y>=.64 and not surface.UNSUITABLE_SUPPORT.search(tags[k]):
                    return radius
        return None

    def check(x,y,z):
        p,n,k,_=tree.ray_cast(Vector((x,y+.44,z)),-up,.88)
        first=(p,n,k)
        p,n,k=layer(p,n,k,x,y,z,.44)
        if p is None:return ['gap',None,None,'']
        info=[round(p.y,5),round(n.y,5),tags[k]]
        if first[0] is not p:
            info.append(dict(rawY=round(first[0].y,5),rawNy=round(first[1].y,5),rawMaterial=tags[first[2]]))
        if n.y<.64:return ['back' if n.y<0 else 'steep',*info]
        if surface.UNSUITABLE_SUPPORT.search(tags[k]):return ['decor',*info]
        h,_,idx,_=tree.ray_cast(Vector((x,p.y+.06,z)),up,1.94)
        if h is not None:return ['head',*info,tags[idx],round(h.y-p.y,4)]
        for dy in (.43,.95,1.5,1.85):
            for d in surface.DIRECTIONS:
                h,_,idx,dist=tree.ray_cast(Vector((x,p.y+dy,z)),d,.30999)
                if h is not None:return ['side',*info,tags[idx],round(dist,4)]
        return ['ok',*info]

    results=[]
    for group in ('point-fix','label-review'):
        base=out.parent/group
        walk=read(base/f'{slug}-walk.json')
        source=read(base/f'{slug}-usd.json')
        for i,a in enumerate(read(base/'anchors.json')[slug]):
            x,y,z=[a['best'][c] for c in 'xyz']
            for j,w in enumerate(walk[i]['routes']):
                if w['pass']==source[i]['capsule'][j]:continue
                dx,dz=math.cos(j*math.pi/4),math.sin(j*math.pi/4)
                path=[[x,y,z]]+w['path']
                travel=[(u-x)*dx+(v-z)*dz for u,_,v in path]
                samples=[]
                for m in range(41):
                    t=m/40
                    xx,zz=x+t*dx,z+t*dz
                    fixed=check(xx,y,zz)
                    assert (fixed[0]=='ok')==isinstance(footprint(xx,y,zz),int)
                    b=min(range(len(path)),key=lambda k:abs(travel[k]-t))
                    yy=path[b][1]
                    samples.append([fixed,check(xx,yy,zz),support(xx,yy,zz),round(yy,5)])
                results.append(dict(group=group,i=i,j=j,name=a['name'],samples=samples))
    (out/f'{slug}.json').write_text(json.dumps(results))
    print('DIRECTIONS',slug,len(results),flush=True)
