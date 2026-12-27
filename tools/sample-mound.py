import runpy,json
m=runpy.run_path('tools/review-pawn.py')
for n,b,f,t in m['volumes']('lotus'):
 if n!='BP_BlockingVolume34':continue
 heights=[]
 for iz in range(45):
  row=[]
  for ix in range(41):
   x,z=36+ix*.25,-30+iz*.25
   vals=[]
   for a,u,v in f:
    dx,dz=u[0]-a[0],u[2]-a[2];ux,uz=v[0]-a[0],v[2]-a[2];det=dx*uz-dz*ux
    if abs(det)<1e-7:continue
    h=((x-a[0])*uz-(z-a[2])*ux)/det;j=((z-a[2])*dx-(x-a[0])*dz)/det
    if min(h,j,1-h-j)>=-1e-7:vals.append(a[1]+h*(u[1]-a[1])+j*(v[1]-a[1]))
   row.append(round(max(vals)*100) if vals else 0)
  heights.append(row)
 open('src/lotus-mound-heights.json','w').write(json.dumps(heights,separators=(',',':'))+'\n')
