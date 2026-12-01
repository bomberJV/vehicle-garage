// Vehicles load on demand (tools/vehicle-modules.mjs). These checks keep that true:
// - the generated stand-ins, loader and fleet index match the modules;
// - every module that loads with the page evaluates before any vehicle has loaded;
// - each vehicle, loaded on its own, draws and describes itself exactly as with the whole fleet loaded.
// GARAGE_ALL_VEHICLES=1 checks every vehicle; otherwise one vehicle of each family.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {plan,FAMILIES} from '../tools/vehicle-modules.mjs';
import {FLEET_INDEX} from '../garage/fleet-index.js';
import {VEHICLES} from '../garage/catalog.js';
import {baseVehicle} from '../garage/vehicle-variants.js';

const run=promisify(execFile);
const root=path.resolve(import.meta.dirname,'..');
const strict={...process.env,GARAGE_STRICT_VEHICLES:'1'};
const node=(args,env=process.env)=>run(process.execPath,args,{cwd:root,env,maxBuffer:1<<28});

test('the stand-ins, loader and fleet index are up to date',async()=>{
  await node(['tools/vehicle-modules.mjs','--check']);
});

test('the page modules load before any vehicle does',async()=>{
  const {eager}=await plan();
  const pages=[...eager].filter(file=>!['app.js','priorities.js'].includes(file));
  const script=`for(const f of ${JSON.stringify(pages)})await import('./garage/'+f);`;
  await node(['--input-type=module','-e',script],strict);
});

test('every vehicle belongs to a family the loader knows',async()=>{
  const {loadVehicle}=await import('../garage/vehicle-loader.js');
  for(const id of Object.keys(VEHICLES))await assert.doesNotReject(loadVehicle(id),id);
  assert.deepEqual(Object.keys(FLEET_INDEX).filter(id=>!VEHICLES[id]),[]);
});

// A trim variant (the HR-V LX) loads the same modules as its base vehicle.
const families=new Map();
for(const id of Object.keys(VEHICLES)){const family=FLEET_INDEX[id]?.family||baseVehicle(id);families.set(family,[...(families.get(family)||[]),id]);}
const vehicles=process.env.GARAGE_ALL_VEHICLES==='1'?Object.keys(VEHICLES):[...families.values()].map(list=>list[0]);
for(const id of vehicles){
  test(`${id} looks and behaves the same loaded on its own`,async()=>{
    const [alone,fleet]=await Promise.all([
      node(['tests/vehicle-fingerprint.mjs',id,'--load'],strict),
      node(['--import','./tests/load-vehicles.mjs','tests/vehicle-fingerprint.mjs',id]),
    ]);
    assert.deepEqual(JSON.parse(alone.stdout),JSON.parse(fleet.stdout));
  });
}

test('background loading waits while the tab is hidden, then loads a family per idle moment',async()=>{
  const script=`
    let listeners=[],idle=0;
    globalThis.document={hidden:true,addEventListener:(type,f)=>listeners.push(f),removeEventListener:(type,f)=>{listeners=listeners.filter(x=>x!==f);}};
    globalThis.requestIdleCallback=f=>{idle++;setTimeout(f,0);};
    const {warmVehicles,vehicleLoaded}=await import('./garage/vehicle-loader.js');
    const {VEHICLES}=await import('./garage/catalog.js');
    const done=warmVehicles();
    await new Promise(resolve=>setTimeout(resolve,300));
    const whileHidden={idle,loaded:Object.keys(VEHICLES).filter(vehicleLoaded).length};
    document.hidden=false;for(const f of [...listeners])f();
    await done;
    console.log(JSON.stringify({whileHidden,idle,loaded:Object.keys(VEHICLES).filter(vehicleLoaded).length,total:Object.keys(VEHICLES).length}));`;
  const {stdout}=await node(['--input-type=module','-e',script]);
  const result=JSON.parse(stdout);
  assert.deepEqual(result.whileHidden,{idle:0,loaded:0},'nothing loads while the tab is hidden');
  assert.equal(result.loaded,result.total,'every vehicle is loaded afterwards');
  assert.equal(result.idle,Object.keys(FAMILIES).length,'one idle moment for each family');
});
