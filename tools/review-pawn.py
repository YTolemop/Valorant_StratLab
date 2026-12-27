"""Intersect each route with the exported player-only volumes, independent of render meshes."""
import csv, math, json
from pathlib import Path
from collections import Counter
BASE=Path(__file__).resolve().parents[1]
def load(p):return json.loads((BASE/p).read_bytes())
def clip(poly,y,sign):
    out=[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        if sign*(a[1]-y)>=0:out.append(a)
        if (a[1]<y)!=(b[1]<y):
            t=(y-a[1])/(b[1]-a[1])
            out.append(tuple(l+t*(r-l) for l,r in zip(a,b)))
    return out

def distance(poly,x,z):
    best=math.inf
    inside=False
    for (u,_,v),(a,_,b) in zip(poly,poly[1:]+poly[:1]):
        if (v>z)!=(b>z) and x<u+(a-u)*(z-v)/(b-v):inside=not inside
        dx,dz=a-u,b-v
        t=max(0,min(1,((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz or 1)))
        best=min(best,math.hypot(x-u-t*dx,z-v-t*dz))
    return 0 if inside else best

def volumes(slug):
    for m in load('work/pawn-review/'+slug+'.json'):
        if not any('BlockingVolumeMaterial' in t for t in m['mat']):continue
        bounds=[(min(coords),max(coords)) for coords in zip(*m['pts'])]
        yield (m['name'].split('/')[1],bounds,[[m['pts'][i] for i in f] for f in m['faces']],m['mat'][0])

def contact(objs,x,y,z):
    for name,((l,r),(bot,top),(p,q)),faces,mat in objs:
        if top<=y+.4301 or bot>=y+1.999 or not(l-.31<x<r+.31 and p-.31<z<q+.31):continue
        # Detect containment as well as edge contacts. Cast a vertical ray at the torso.
        cuts=set()
        for f in faces:
            a,b,c=f[:3]
            dx,dz=b[0]-a[0],b[2]-a[2]
            ux,uz=c[0]-a[0],c[2]-a[2]
            det=dx*uz-dz*ux
            if abs(det)>1e-8:
                h=((x-a[0])*uz-(z-a[2])*ux)/det
                j=((z-a[2])*dx-(x-a[0])*dz)/det
                if min(h,j,1-h-j)>=-1e-7:
                    height=a[1]+h*(b[1]-a[1])+j*(c[1]-a[1])
                    if height>y+1:cuts.add(round(height,4))
        if len(cuts)%2:
            yield name,0
            continue
        dist=min(distance(clip(clip(f,y+.4301,1),y+1.999,-1),x,z) for f in faces)
        if dist<.30999:yield name,dist

def main():
    with open(BASE/'outputs/direction-audit.csv',encoding='utf-8-sig') as f:
        rows=[r for r in csv.DictReader(f) if r['walk']!=r['recastPass']]
    results=[]
    for slug in sorted(set(r['map'] for r in rows)):
        obj=list(volumes(slug))
        for group in ('point-fix','label-review'):
            anchors=load('work/'+group+'/anchors.json')[slug]
            walks=load(f'work/{group}/{slug}-walk.json')
            for r in rows:
                if r['map']!=slug or r['group']!=group:continue
                i=next(i for i,a in enumerate(anchors) if a['name']==r['name'])
                x,y,z=anchors[i]['best'].values()
                local=[o for o in obj if all(l-2.5<=p<=h+2.5 for (l,h),p in zip(o[1],(x,y,z)))]
                angle=math.radians(int(r['heading']))
                dx,dz=math.cos(angle),math.sin(angle)
                path=[[x,y,z]]+walks[i]['routes'][int(r['heading'])//45]['path']
                def hits(path):
                    return [(n,v,round(d*100,3)) for n,pos in enumerate(path) for v,d in contact(local,*pos)]
                live=hits(path)
                line=[]
                for n in range(41):
                    yy=min(path,key=lambda pt:abs((pt[0]-x)*dx+(pt[2]-z)*dz-n/40))[1]
                    line.append((x+n*dx/40,yy,z+n*dz/40))
                straight=hits(line)
                names=' / '.join(sorted(set(v for n,v,d in live+straight)))
                results.append(dict(map=slug,group=group,name=r['name'],heading=r['heading'],start=r['newXYZ'],
                    targetXZ=f'{x+dx:.4f} / {z+dz:.4f}',walk=r['walk'],body=names,liveHits=len(set(t[0] for t in live)),
                    firstCm=straight[0][0]*2.5 if straight else '',minClearanceCm=min((t[2] for t in live),default=''),
                    straightHits=len(set(t[0] for t in straight)),video=r['video']))
    assert len(results)==179
    with open(BASE/'outputs/pawn-review.csv','w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=results[0]);w.writeheader();w.writerows(results)
    print(Counter((r['walk'],bool(r['liveHits']),bool(r['straightHits'])) for r in results))
if __name__=='__main__':main()
