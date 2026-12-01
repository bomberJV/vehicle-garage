// A summary of everything the garage shows for one vehicle: its meshes (assembled, each assembly
// isolated, each wheel design, with every accessory, each part study), its assemblies,
// part studies, search index, systems, drivetrain, references, engine and dimensions.
// tests/vehicle-loading.test.mjs compares it with only that vehicle's modules loaded against the
// whole fleet loaded, so a vehicle that loads on its own looks and behaves the same.
// `node tests/vehicle-fingerprint.mjs <id> [--load]` prints it; --load loads the vehicle first.
import {GarageRenderer} from '../garage/render.js';
import {getAssemblies} from '../garage/assemblies.js';
import {getDetail} from '../garage/detail-catalog.js';
import {findInVehicle} from '../garage/inspection-search.js';
import {vehicleServiceAssemblies} from '../garage/vehicle-service.js';
import {getRoadDrivetrain} from '../garage/road-mechanisms.js';
import {getCabinFloor} from '../garage/floor-trim.js';
import {getEngineDefinition} from '../garage/engine-data.js';
import {getVehicleReferences} from '../garage/reference-ledger.js';
import {systemsFor} from '../garage/system-index.js';
import {DEFAULT_BUILD,sanitizeBuild,availableParts,togglePart} from '../garage/model.js';
import {wheelOptions} from '../garage/wheel-designs.js';
import {liftOptions} from '../garage/lift-options.js';
import {dimensionStudies} from '../garage/factory-dimensions.js';
import {FLEET} from '../garage/fleet.js';
import {VEHICLES} from '../garage/catalog.js';
import {loadVehicle} from '../garage/vehicle-loader.js';

// FNV-1a over text, so a summary stays short.
function hash(text){let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193);}return (h>>>0).toString(16);}
const round=v=>Math.round(v*1e5);
function meshSummary(faces){
  const tags=new Set();let text='';
  for(const f of faces){
    tags.add(f.part);
    text+=[f.part,f.color,f.stroke,f.instance??'',f.rigid?.name??''].join('|')+'|'+(f.points||[]).map(p=>Array.isArray(p)?p.map(round).join(','):[p.x,p.y,p.z].map(round).join(',')).join(';')+'\n';
  }
  return {faces:faces.length,parts:tags.size,hash:hash(text)};
}
// One renderer per build, so a state that draws the same mesh is built once (the renderer's own cache).
const renderers=new Map();
function mesh(build,inspection={},options={}){
  const key=JSON.stringify(build);
  if(!renderers.has(key))renderers.set(key,Object.assign(Object.create(GarageRenderer.prototype),{build,faces:[],lights:true,schematic:true}));
  const r=Object.assign(renderers.get(key),{inspection,isolate:false,mechanismPhase:0,...options});
  r.buildMesh();
  return meshSummary(r.meshCache.faces);
}
const ids=list=>list.map(item=>item.id);
const detailSummary=detail=>detail&&{id:detail.id,name:detail.name,groups:detail.groups.map(g=>[g.id,ids(g.parts)])};

export function fingerprint(vehicle){
  const build=sanitizeBuild({...DEFAULT_BUILD,vehicle});
  const out={vehicle,assembled:mesh(build)};
  const assemblies=getAssemblies(vehicle,build.parts);
  out.assemblies=assemblies.map(a=>[a.id,a.name,ids(a.parts)]);
  out.isolated={};
  for(const a of assemblies){
    out.isolated[a.id]=mesh(build,{assembly:a.id},{isolate:true});
  }
  // Every part study reachable from the assemblies, and its own drawing.
  out.studies={};
  const seen=new Set();
  const visit=(assembly,parts,depth)=>{
    for(const p of parts){
      const detail=getDetail(vehicle,p.id);
      if(!detail||seen.has(detail.id+'@'+p.id))continue;
      seen.add(detail.id+'@'+p.id);
      out.studies[assembly+'/'+p.id]={...detailSummary(detail),mesh:mesh(build,{assembly,part:p.id,detailView:detail},{mechanismPhase:.35})};
      if(depth<3)visit(assembly,[...detail.componentIndex.values()],depth+1);
    }
  };
  for(const a of assemblies)visit(a.id,a.parts,0);
  out.search=findInVehicle(vehicle,'e',100000).map(item=>[item.assembly,item.path.join('>'),item.part,item.detailName||'']).sort().map(row=>row.join('|'));
  out.services=vehicleServiceAssemblies(vehicle).map(g=>[g.id,ids(g.parts)]);
  out.drivetrain=getRoadDrivetrain(vehicle)&&ids(getRoadDrivetrain(vehicle).parts);
  out.floor=getCabinFloor(vehicle)&&ids(getCabinFloor(vehicle).parts);
  const engine=getEngineDefinition(vehicle);
  out.engine=engine&&{summary:engine.summary,components:ids(engine.components||[]),systems:(engine.systems||[]).map(s=>s.id)};
  out.references=getVehicleReferences(vehicle).map(r=>r.url);
  out.systems=JSON.stringify(systemsFor?.(vehicle)??null);
  out.dimensions=JSON.stringify(dimensionStudies[vehicle]??null);
  out.wheels=wheelOptions(vehicle).map(w=>[w.id,mesh(sanitizeBuild({...build,wheelDesign:w.id}))]);
  out.lift=liftOptions(vehicle).map(l=>[l.id||l.mode,mesh(sanitizeBuild({...build,lift:{mode:l.id||l.mode}}))]);
  // Every accessory on its own, then all that can be fitted together.
  const parts=availableParts(vehicle).filter(p=>!p.liftMode&&!p.designId);
  out.parts=ids(parts);
  let all=build;
  for(const p of parts){if(!all.parts.includes(p.id))all=togglePart(all,p.id);}
  out.accessories=mesh(all);
  if(build.roofPosition)out.roof=mesh(sanitizeBuild({...all,roofPosition:build.roofPosition==='up'?'down':'up'}));
  const exhibit=FLEET[vehicle];
  out.exhibit=exhibit&&{groups:exhibit.groups.map(g=>[g.id,ids(g.parts)]),specs:exhibit.specs,motion:exhibit.motion?.name||null};
  if(exhibit?.motion)out.motion=mesh(build,{assembly:exhibit.motion.assembly||null},{mechanismPhase:.4});
  out.catalog=VEHICLES[vehicle].name;
  return out;
}

if(process.argv[1]===new URL(import.meta.url).pathname){
  const [vehicle,flag]=process.argv.slice(2);
  if(flag==='--load')await loadVehicle(vehicle);
  process.stdout.write(JSON.stringify(fingerprint(vehicle)));
}
