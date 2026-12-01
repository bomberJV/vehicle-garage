import {getBmwLighting$bmw_light_studies as getBmwLighting} from './vehicle-stubs.js';
import {getBmwCabinDetail$bmw_cabin_closures as getBmwCabinDetail} from './vehicle-stubs.js';
import {getBmwFuelDetail$bmw_fuel_system as getBmwFuelDetail} from './vehicle-stubs.js';
import {getM54DisaDetail$bmw_disa_study as getM54DisaDetail} from './vehicle-stubs.js';
import {getCivilAirframeService$civil_airframe_services as getCivilAirframeService} from './vehicle-stubs.js';
import {getCivilServiceDetail$civil_service_studies as getCivilServiceDetail} from './vehicle-stubs.js';
import {getPorscheCrankcaseDetail$porsche_crankcase as getPorscheCrankcaseDetail} from './vehicle-stubs.js';
import {getG500LampDetail$g500_light_studies as getG500LampDetail} from './vehicle-stubs.js';
import {getBikeDetail$bike_studies as getBikeDetail} from './vehicle-stubs.js';
import {getRoadDetail} from './road-mechanisms.js';
import {getSaturnDetail$saturn_detail as getSaturnDetail} from './vehicle-stubs.js';
import {getSpaceEnvironment$space_environment as getSpaceEnvironment} from './vehicle-stubs.js';
import {getSpaceDetail$space_detail as getSpaceDetail} from './vehicle-stubs.js';
import {getFleetDetail} from './fleet-detail.js';
import {getPistonDetail} from './piston-study.js';
import {getRoadConstruction} from './road-construction.js';

import {getPorscheCoolingDetail$porsche_cooling as getPorscheCoolingDetail} from './vehicle-stubs.js';
import {getPorscheSpoilerDetail$porsche_spoilers as getPorscheSpoilerDetail} from './vehicle-stubs.js';
import {getMarinePropulsionDetail$marine_propulsion as getMarinePropulsionDetail} from './vehicle-stubs.js';
import {getDoorDetail} from './door-detail.js';
import {getFloorDetail} from './floor-trim.js';

import {getSLStudy$sl550_studies as getSLStudy} from './vehicle-stubs.js';
import {getG500M113Internals$g500_m113_internals as getG500M113Internals} from './vehicle-stubs.js';
import {getG500CatalogStudy$g500_catalog_studies as getG500CatalogStudy} from './vehicle-stubs.js';
import {getG500PackStudy$g500_packs as getG500PackStudy} from './vehicle-stubs.js';
import {getP992CatalogStudy$porsche992_catalog_studies as getP992CatalogStudy} from './vehicle-stubs.js';
import {getP992PackStudy$p992_packs as getP992PackStudy} from './vehicle-stubs.js';
const lookups=[getG500M113Internals,getG500CatalogStudy,getG500PackStudy,getSLStudy,getBmwLighting,getBmwCabinDetail,getBmwFuelDetail,
  getM54DisaDetail,
  getCivilAirframeService,getCivilServiceDetail,
  getPorscheCrankcaseDetail,getG500LampDetail,
  getPorscheCoolingDetail,getPorscheSpoilerDetail,getDoorDetail,getMarinePropulsionDetail,getFloorDetail,
  getBikeDetail,getRoadDetail,getSaturnDetail,getSpaceEnvironment,
  getSpaceDetail,getFleetDetail,getRoadConstruction,getPistonDetail
,getP992CatalogStudy,getP992PackStudy];
const cache=new Map();
export function getDetail(vehicle,part) {
  if(!vehicle||!part)return null;
  const key=vehicle+'/'+part;
  if(!cache.has(key)){
    let detail=null;
    for(const lookup of lookups){
      detail=lookup(vehicle,part);
      if(detail)break;
    }
    if(detail){
      const componentIndex=new Map(detail.groups.flatMap(group=>group.parts.map(p=>[p.id,p])));
      cache.set(key,{...detail,componentIndex});
    }else cache.set(key,null);
  }
  return cache.get(key);
}
