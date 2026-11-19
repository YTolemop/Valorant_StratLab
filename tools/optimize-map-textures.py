from pathlib import Path
import json,re,time
from PIL import Image
root=Path(__file__).resolve().parents[1]/'public/maps/ascent'
m=json.loads((root/'material-shaders.json').read_text());g=json.loads((root/'ascent-source.gltf').read_text())
materials={re.sub(r'\.\d+$','',g['materials'][p['material']]['name']) for mesh in g['meshes'] for p in mesh['primitives'] if 'material' in p}
names=set()
for name in materials:
 d=m['materials'].get(name)
 if d:names.update(v for k,v in d['images'].items() if k in m['templates'][d['group']]['texture_slots'])
out=root/'optimized-textures';out.mkdir(exist_ok=True);delivery={'version':1,'images':{}};before=after=origbytes=newbytes=0
for n in sorted(names):
 info=m['images'][n];src=root/info['uri'];color=info['colorspace']=='sRGB';cap=512 if color else 256
 with Image.open(src) as im:
  w,h=im.size;before+=w*h*4*4/3;origbytes+=src.stat().st_size
  im=im.convert('RGBA')
  ratio=min(1,cap/max(im.size));size=(max(1,round(im.width*ratio)),max(1,round(im.height*ratio)))
  # All four channels may be packed data even on a color texture. Avoid premultiplication.
  im=Image.merge('RGBA',tuple(channel.resize(size,Image.Resampling.LANCZOS) for channel in im.split()))
  dst=out/(Path(n).stem+'.png')
  im.save(dst,optimize=True)
  after+=im.width*im.height*4*4/3;newbytes+=dst.stat().st_size
  delivery['images'][n]={'uri':dst.relative_to(root).as_posix(),'size':list(im.size)}
(root/'texture-delivery.json').write_text(json.dumps(delivery,separators=(',',':')))
report={'activeImages':len(names),'originalRgbaMipMiB':round(before/1048576,1),'optimizedRgbaMipMiB':round(after/1048576,1),'originalFileMiB':round(origbytes/1048576,1),'optimizedFileMiB':round(newbytes/1048576,1),'policy':{'colorMax':512,'dataMax':256},'note':'GPU bytes estimate RGBA8 plus full mip chain; excludes characters and other buffers'}
(root/'texture-optimization-report.json').write_text(json.dumps(report,indent=2));print(report,flush=True)

