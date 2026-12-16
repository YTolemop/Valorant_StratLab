import { readFileSync,writeFileSync,mkdirSync } from "node:fs";
import { join } from "node:path";
import { headingToYaw } from "../src/domain";
import { getPlacement, registerPlacement } from "../src/placement";
import { MAPS } from "../src/maps";
import { registerVision } from "../src/vision";
import { advancePovMotion,mapPovTerrain,POV_MOTION as M,startPovMotion } from "../src/viewer/pov-movement";
const [folder,mode,...ids]=process.argv.slice(2);
if (!folder || !["edge","all","stress","midpoints"].includes(mode)) throw Error("usage: output-directory edge|all|stress|midpoints [map-id ...]");
if (ids.some(id=>!MAPS.some(m=>m.id===id))) throw Error("Unknown map ID");
mkdirSync(folder,{recursive:true});
const read=(file:string)=>JSON.parse(readFileSync(file,"utf8"));
const dirs=Array.from({length:8},(_,i)=>({
 dx:Math.round(Math.cos(i*Math.PI/4)),dz:Math.round(Math.sin(i*Math.PI/4)),yaw:headingToYaw(i*45),heading:i*45,
}));
for(const {id,revision} of MAPS){
 if(ids.length&&!ids.includes(id))continue;
 const dir=join("public","maps",id);
 const clearance=read(join(dir,"pov-clearance.json"));
 if(clearance.revision!==revision)throw Error("Clearance revision mismatch: "+id);
 if(id!=="ascent"){
   registerPlacement(id,read(join(dir,"placement.json")));
   registerVision(id,read(join(dir,"vision.json")));
 }
 const g=getPlacement(id)!;
 const terrain=mapPovTerrain(id,clearance);
 const stats={map:id,revision,mode,step:g.step,columns:0,samples:0,standing:0,crouchOnly:0,contactOnly:0,
   directions:0,boundaryDirections:0,runs:0,ticks:0,jumps:0,walks:0,startedFall:0,lowerLandings:0,blocked:0,
   noCatch:0,resets:0,unstable:0,notFinite:0,largeDrop:0,failed:0};
 const failures:any[]=[],drops:any[]=[],unsafe:any[]=[];
 const close=(ys:number[],v:number)=>ys.some(h=>Math.abs(h-v)<.025);
 const floorAt=(x:number,z:number,crouch:boolean)=>terrain.floors(x,z,crouch);
 const contactAt=(x:number,z:number)=>terrain.contactFloors?.(x,z)??[];
 const high= (x:number,z:number,y:number,crouch:boolean) => {
   const vs=floorAt(x,z,crouch);
   for(const v of vs)if(Math.abs(v-y)<=M.stepHeight+1e-6)return true;
   return contactAt(x,z).some(h=>Math.abs(h-y)<=M.stepHeight+1e-6);
 };
 const isCatch=(x:number,z:number,y:number,c:boolean)=>{
  const ok=(h:number)=>h<=y+.026&&!terrain.hitsSolid?.(x,z,h,c?M.crouchingHeight:M.standingHeight);
  return floorAt(x,z,c).some(ok)||contactAt(x,z).some(ok);
 };
 function run(x:number,y:number,z:number,kind:string,d:typeof dirs[number],edge:boolean,jump=false,slow=false){
   const duck=kind==="crouchOnly", speed=duck?M.crouchSpeed:slow?M.walkSpeed:M.runSpeed;
   const state=startPovMotion({x,y,z}),k=Math.hypot(d.dx,d.dz);
   if(duck)state.crouch=1;
   state.vx=speed*d.dx/k;state.vz=speed*d.dz/k;
   const frames=Math.ceil(k*g.step/(M.tick*speed))+(jump?9:0);
   let missed=false,reset=false,invalid=false,air=false,low=y;
   let danger:number[]|null=null;
   const keys={forward:1,right:0,jump,crouch:duck,walk:slow};
   stats.runs++;if(jump)stats.jumps++;else if(slow)stats.walks++;
   for(let t=0;t<frames+600;t++){
     keys.forward=Number(t<frames);
     keys.jump=jump&&t===0;
     const before=state.feet;
     const {x:ox,y:oy,z:oz}=before;
     advancePovMotion(state,keys,d.yaw,terrain);
     stats.ticks++;
     const {x:px,y:py,z:pz}=state.feet;
     low=Math.min(low,py);
     if(!Number.isFinite(px+py+pz)){invalid=true;break;}
     if(before!==state.feet||Math.hypot(px-ox,pz-oz)>.065||py-oy>M.stepHeight*2+.03){reset=true;break;}
     if(!state.grounded){
       air=true;
       if(!missed&&!isCatch(px,pz,py,duck)){missed=true;danger=[t,px,py,pz];}
     }
     if(t+1>=frames && state.grounded && ((!edge&&!air&&!jump)||Math.hypot(state.vx,state.vz)<1e-7))break;
   }
   const fall=y-low;
   if(air)stats.startedFall++;
   if(Math.hypot(state.feet.x-x,state.feet.z-z)<g.step-.001)stats.blocked++;
   if(missed)stats.noCatch++;
   if(reset)stats.resets++;
   if(invalid)stats.notFinite++;
   if(!state.grounded)stats.unstable++;
   if(air&&state.grounded&&!reset&&y-state.feet.y>M.stepHeight)stats.lowerLandings++;
   if(fall>3.5){stats.largeDrop++;if(drops.length<150)drops.push([x,y,z,d.heading,low,state.feet.y]);}
   const failed=reset||invalid||!state.grounded;
   if(failed||missed){
     const row={x,y,z,kind,heading:d.heading,jump,slow,danger,low,end:{...state.feet},reset,grounded:state.grounded};
     if(failed){stats.failed++;failures.push(row);}
     else unsafe.push(row);
   }
 }
 function sample(x:number,y:number,z:number,kind:"standing"|"contactOnly"|"crouchOnly"){
   stats.samples++;stats[kind]++;
   let jumped=false;
   for(const d of dirs){
     stats.directions++;
     const tx=x+d.dx*g.step,tz=z+d.dz*g.step;
     const edge=!high(tx,tz,y,kind==="crouchOnly")||!high((x+tx)/2,(z+tz)/2,y,kind==="crouchOnly");
     if(edge)stats.boundaryDirections++;
     if(mode!=="all"&&!edge)continue;
     if(mode==="stress"){
        if(!jumped){run(x,y,z,kind,d,true,true);jumped=true;}
        if(kind!=="crouchOnly")run(x,y,z,kind,d,true,false,true);
     }else run(x,y,z,kind,d,edge);
   }
 }
 if(mode==="midpoints"){
   // Sample half-cell offsets on both axes, including both sides of height seams.
   // A deterministic heading between the eight grid rays avoids alignment bias.
   for(let iz=0;iz<2*(g.depth-1);iz++)for(let ix=0;ix<2*(g.width-1);ix++){
     if(!(ix%2||iz%2))continue;
     const x=g.x0+ix*g.step/2,z=g.z0+iz*g.step/2;
     const ys=floorAt(x,z,false);
     if(!ys.length)continue;
     stats.columns++;
     for(const y of new Set(ys)){
       const heading=((ix*13+iz*7)%8)*45+22.5;
       const d={heading,yaw:headingToYaw(heading),dx:Math.cos(heading*Math.PI/180),dz:Math.sin(heading*Math.PI/180)};
       stats.samples++;stats.standing++;stats.directions++;
       run(x,y,z,"standing",d,false,false,true);
     }
   }
 }else{
 const keys=new Set([...Object.keys(g.cells),...Object.keys(clearance.crouch)]);
 for(const key of keys){
   const x=g.x0+(+key%g.width)*g.step,z=g.z0+Math.floor(+key/g.width)*g.step;
   const ys=floorAt(x,z,false);
   stats.columns++;
   for(const y of new Set(ys))sample(x,y,z,"standing");
   if(clearance.crouch[key])for(const h of new Set(floorAt(x,z,true)))if(!close(ys,h))sample(x,h,z,"crouchOnly");
 }
 if(g.contact)for(const key of Object.keys(g.contact.cells)){
   const c=g.contact;
   const x=c.x0+(+key%c.width)*c.step,z=c.z0+Math.floor(+key/c.width)*c.step;
   const stood=floorAt(x,z,false);
   for(const y of new Set(contactAt(x,z))){
     if(terrain.hitsSolid?.(x,z,y,M.standingHeight))continue;
     if(close(stood,y)&&Math.abs((x-g.x0)/g.step-Math.round((x-g.x0)/g.step))<1e-6&&Math.abs((z-g.z0)/g.step-Math.round((z-g.z0)/g.step))<1e-6)continue;
     sample(x,y,z,"contactOnly");
   }
 }
 }
 writeFileSync(join(folder,id+"-"+mode+".json"),JSON.stringify({stats,failures,unsafe,drops}));
 console.log(JSON.stringify(stats));
 if(stats.failed||stats.noCatch)process.exitCode=1;
}
