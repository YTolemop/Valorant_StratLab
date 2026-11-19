import bpy,json,re,time,math
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
root=Path(__file__).resolve().parents[2];start=time.time()
verts=[];faces=[];tags=[]
skip=re.compile(r'(?!)')
for obj in bpy.context.scene.objects:
 if obj.type!='MESH' or not obj.visible_get():continue
 corners=[obj.matrix_world@Vector(c) for c in obj.bound_box]
 if max(v.z for v in corners)<-5 or min(v.z for v in corners)>22:continue
 if max(v.x for v in corners)<-62 or min(v.x for v in corners)>83:continue
 if max(v.y for v in corners)<-27 or min(v.y for v in corners)>117:continue
 allowed=[not skip.search(s.material.name if s.material else '') for s in obj.material_slots]
 polygons=[p for p in obj.data.polygons if not allowed or (p.material_index<len(allowed) and allowed[p.material_index])]
 if not polygons:continue
 offset=len(verts)
 for v in obj.data.vertices:
  q=obj.matrix_world@v.co;verts.append((q.x,q.z,-q.y))
 flip=obj.matrix_world.determinant()<0
 for p in polygons:
  faces.append(tuple(offset+i for i in (reversed(p.vertices) if flip else p.vertices)))
  mat=obj.material_slots[p.material_index].material if p.material_index<len(obj.material_slots) else None
  tags.append((obj.name,mat.name if mat else ''))
print('COLLISION_BUILD',len(verts),len(faces),flush=True)
bvh=BVHTree.FromPolygons(verts,faces,all_triangles=False,epsilon=0.00001)
del verts,faces
print('BVH_READY',time.time()-start,flush=True)
def hits(origin,direction,length):
 p=Vector(origin);d=Vector(direction);left=length
 for _ in range(30):
  loc,n,idx,dist=bvh.ray_cast(p,d,left)
  if loc is None:break
  yield loc,n,dist
  travel=dist+.015;left-=travel;p=loc+d*.015
  if left<=0:break

def valid(x,y,z):
 # Reject low ceilings, ramps crossing the body, and walls inside the standing capsule.
 hit=bvh.ray_cast(Vector((x,y+.08,z)),Vector((0,1,0)),2.12)
 if hit[0] is not None:return False
 for height in [.3,1,1.8]:
  exits=[]
  for dx,dz in [(1,0),(-1,0),(0,1),(0,-1)]:
   loc,n,idx,dist=bvh.ray_cast(Vector((x,y+height,z)),Vector((dx,0,dz)),25)
   if loc is not None and dist<.31:return False
   exits.append(loc is not None and n.dot(Vector((dx,0,dz)))>.35)
  if (exits[0] and exits[1]) or (exits[2] and exits[3]):return False
 return True

results=[]
def describe(hit):
 loc,n,idx,dist=hit
 return None if loc is None else {'distance':round(dist,4),'point':list(loc),'normal':list(n),'object':tags[idx][0],'material':tags[idx][1]}
for name,x,z,y in [('B Lobby',-14.905864,-13.899706,2),('B Main',-19.836713,-58.408125,1),('B Site',-23.44065,-75.48511,1),('Mid Courtyard',12.227029,-45.866,2),('Mid Bottom',11.222262,-59.51704,2),('A Garden',37.736653,-75.513535,5.7),('B Plaza',-20,-30,2),('B Plaza east',-10,-30,2),('B Plaza south',-20,-20,2)]:
 result={'name':name,'x':x,'z':z,'expectedY':y,'down':[],'head':describe(bvh.ray_cast(Vector((x,y+.08,z)),Vector((0,1,0)),2.12)),'sides':[]}
 for loc,n,dist in hits((x,19,z),(0,-1,0),24):
  near=bvh.ray_cast(loc+Vector((0,.001,0)),Vector((0,-1,0)),.01)
  result['down'].append({'y':round(loc.y,4),'normal':list(n),'surface':describe(near),'valid':valid(x,loc.y,z) if n.y>.65 else False})
 for h in [.3,1,1.8]:
  for dx,dz in [(1,0),(-1,0),(0,1),(0,-1)]:
   hit=bvh.ray_cast(Vector((x,y+h,z)),Vector((dx,0,dz)),25)
   result['sides'].append({'height':h,'direction':[dx,dz],'hit':describe(hit)})
 results.append(result)
Path(r'C:/Users/user/Desktop/VALORANT戰術工作室/diagnostics').mkdir(exist_ok=True)
Path(r'C:/Users/user/Desktop/VALORANT戰術工作室/diagnostics/ascent-placement-all-surfaces.json').write_text(json.dumps(results,indent=2))
for r in results: print(json.dumps(r),flush=True)
