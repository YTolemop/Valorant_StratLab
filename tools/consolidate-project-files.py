from pathlib import Path
import shutil,hashlib,json,os,time
root=Path.cwd(); old=Path('C:/Users/user/Documents/Codex/2026-10-22/referenced-chatgpt-conversation-this-is-an')
jobs=[(old/'work',root/'work'),(Path('C:/Users/user/Documents/Codex/work/valmap-1022'),root/'work/valmap-1022'),(old/'outputs',root/'outputs'),(Path('C:/Users/user/.codex/visualizations/2026/10/28/01a18360-8d19-7840-b6ae-a49f50ca7d36/map-extraction-deck'),root/'presentations/map-extraction-deck')]
report={'copied':0,'bytes':0,'verified':0,'skipped':[],'conflicts':[],'sources':[]}; start=time.time()
def long(p): return '\\\\?\\'+str(p.resolve())
def digest(p):
 h=hashlib.sha256()
 with open(long(p),'rb') as f:
  for block in iter(lambda:f.read(1024*1024),b''):h.update(block)
 return h.hexdigest()
for source,target in jobs:
 report['sources'].append({'source':str(source),'target':str(target)})
 for base,dirs,files in os.walk(long(source)):
  rel=Path(base[4:]).relative_to(source)
  for d in list(dirs):
   if d in {'node_modules','.git'} or (source==old/'outputs' and rel==Path('.') and d=='tactical-board'):
    dirs.remove(d);report['skipped'].append(str(rel/d))
  destination=target/rel;os.makedirs(long(destination),exist_ok=True)
  for name in files:
   original=Path(base[4:])/name; result=destination/name
   if os.path.exists(long(result)) and digest(original)!=digest(result):
    report['conflicts'].append(str(result));continue
   if not os.path.exists(long(result)):shutil.copy2(long(original),long(result));report['copied']+=1;report['bytes']+=os.stat(long(original)).st_size
   if digest(original)!=digest(result):raise RuntimeError('Copy verification failed: '+str(result))
   report['verified']+=1
  if report['verified'] and report['verified']%1000<len(files):print('VERIFIED',report['verified'],flush=True)
(root/'diagnostics/project-consolidation-copy.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print(json.dumps({'copied':report['copied'],'verified':report['verified'],'GiB':round(report['bytes']/1024**3,2),'conflicts':report['conflicts'],'seconds':round(time.time()-start)}),flush=True)
