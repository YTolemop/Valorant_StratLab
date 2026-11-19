import bpy,json,re,time,math
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
root=Path(__file__).resolve().parents[1];start=time.time()
verts=[];faces=[]
skip=re.compile(r'Floater|Decal|Vista|Cloud|Horizon|Terracotta|RoofTile|RoofVents|Foliage|Leaves|OmenFunLand|Rift_Bombsite|Mat_bomb',re.I)
def decorative(name):
 # Grass is also part of authored walkable floor names, not just vegetation cards.
 if skip.search(name):return True
 return bool(re.search('Grass',name,re.I) and not re.search('Floor|Ground|Terrain|Dirtblend',name,re.I))
for obj in bpy.context.scene.objects:
 if obj.type!='MESH' or not obj.visible_get():continue
 corners=[obj.matrix_world@Vector(c) for c in obj.bound_box]
 if max(v.z for v in corners)<-5 or min(v.z for v in corners)>22:continue
 if max(v.x for v in corners)<-62 or min(v.x for v in corners)>83:continue
 if max(v.y for v in corners)<-27 or min(v.y for v in corners)>117:continue
 allowed=[not decorative(s.material.name if s.material else '') for s in obj.material_slots]
 polygons=[p for p in obj.data.polygons if not allowed or (p.material_index<len(allowed) and allowed[p.material_index])]
 if not polygons:continue
 offset=len(verts)
 for v in obj.data.vertices:
  q=obj.matrix_world@v.co;verts.append((q.x,q.z,-q.y))
 flip=obj.matrix_world.determinant()<0
 faces.extend(tuple(offset+i for i in (reversed(p.vertices) if flip else p.vertices)) for p in polygons)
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
step=.25;x0=-62;z0=-117;width=581;depth=581;cells={};count=0
for iz in range(depth):
 z=z0+iz*step
 for ix in range(width):
  x=x0+ix*step;ys=[]
  for loc,n,_ in hits((x,19,z),(0,-1,0),24):
   y=loc.y
   if n.y<.65 or not -5<y<17 or any(abs(y-a)<.15 for a in ys):continue
   if valid(x,y,z):ys.append(round(y*100))
  if ys:cells[str(iz*width+ix)]=sorted(ys);count+=len(ys)
 if iz%60==0:print('GRID',iz,depth,'cells',len(cells),'sec',round(time.time()-start),flush=True)
report={'version':1,'source':'Ascent exported render mesh; not Riot collision data','materialPolicy':'Keep grass-blended floors; exclude decorative vegetation','step':step,'x0':x0,'z0':z0,'width':width,'depth':depth,'bodyRadius':.31,'bodyHeight':2.2,'units':'centimeters','cells':cells}
p=root/'src/ascent-surfaces.json';p.write_text(json.dumps(report,separators=(',',':')),encoding='utf-8')
print('COLLISION_DONE',len(cells),count,p.stat().st_size,'sec',time.time()-start,flush=True)
