import {$$g500_additions as g500} from './vehicle-stubs.js';
import {$$e46_additions as bmw325ci} from './vehicle-stubs.js';
import {$$s1000rr_additions as bmws1000rr} from './vehicle-stubs.js';
import {$$porsche992_additions as porsche992scab} from './vehicle-stubs.js';
import {$$porsche993_additions as porsche993cab} from './vehicle-stubs.js';
import {getG500ComfortAssemblies$g500_comfort as getG500ComfortAssemblies,getG500ComfortDetail$g500_comfort as getG500ComfortDetail,drawG500Comfort$g500_comfort as drawG500Comfort} from './vehicle-stubs.js';
import {g500ExhaustGroup$g500_exhaust as g500ExhaustGroup,drawG500Exhaust$g500_exhaust as drawG500Exhaust,getG500ExhaustDetail$g500_exhaust as getG500ExhaustDetail} from './vehicle-stubs.js';
import {g500FlowGroups$g500_flow as g500FlowGroups,drawG500InductionCircuit$g500_flow as drawG500InductionCircuit,drawG500CoolingCircuit$g500_flow as drawG500CoolingCircuit} from './vehicle-stubs.js';
import {getG500FlowDetail$g500_flow_studies as getG500FlowDetail} from './vehicle-stubs.js';
import {getG500ServiceAssemblies$g500_service_systems as getG500ServiceAssemblies,getG500ServiceDetail$g500_service_systems as getG500ServiceDetail,drawG500ServiceAssembly$g500_service_systems as drawG500ServiceAssembly} from './vehicle-stubs.js';
import {getRoadServiceAssemblies,getRoadServiceDetail,drawRoadServiceAssembly} from './road-service-systems.js';

// Keep the renderer, assembly menu and deep links on the same installed groups. A vehicle's groups
// are gathered the first time they are asked for, since its modules load with it.
const additions={g500:()=>g500,bmw325ci:()=>bmw325ci,bmws1000rr:()=>bmws1000rr,porsche993cab:()=>porsche993cab,porsche992scab:()=>porsche992scab};
const addition=vehicle=>Object.hasOwn(additions,vehicle)?additions[vehicle]():null;
let comfort;
const comfortGroups=()=>comfort??=getG500ComfortAssemblies('g500');
const installed=new Map();
function installedGroups(vehicle){
 if(!installed.has(vehicle)){
  const module=addition(vehicle);
  const base=!module?null:vehicle==='g500'?[...getG500ServiceAssemblies('g500'),g500ExhaustGroup,...g500FlowGroups,...comfortGroups()]:getRoadServiceAssemblies(vehicle);
  installed.set(vehicle,module?[...base,...module.groups]:null);
 }
 return installed.get(vehicle);
}
export function vehicleServiceAssemblies(vehicle){
 return installedGroups(vehicle)||getRoadServiceAssemblies(vehicle);
}
export function addedServiceGroups(vehicle){
 return addition(vehicle)?.groups||[];
}
export function vehicleServiceDetail(vehicle,part){
 const extra=addition(vehicle)?.detailFor(part);
 if(extra)return extra;
 return vehicle==='g500'?(getG500ComfortDetail(vehicle,part)||getG500FlowDetail(vehicle,part)||getG500ExhaustDetail(part)||getG500ServiceDetail(vehicle,part)):getRoadServiceDetail(vehicle,part);
}
export function drawVehicleService(r,vehicle,group,paint,engineOwnsM54Rail=false){
 const extra=addition(vehicle);
 if(extra?.groups.some(g=>g.id===group)){
  extra.drawGroup(r,group,paint);
  return;
 }
 if(vehicle==='g500'){
  if(group==='intake'){if(r.inspection?.assembly!=='powertrain')drawG500InductionCircuit(r);}
  else if(group==='cooling')drawG500CoolingCircuit(r);
  else if(group==='exhaust')drawG500Exhaust(r);
  else if(comfortGroups().some(g=>g.id===group))drawG500Comfort(r,vehicle,group);
  else drawG500ServiceAssembly(r,vehicle,group,paint);
 }
 else drawRoadServiceAssembly(r,vehicle,group,engineOwnsM54Rail);
}
