import {civilSections$civil_sections as civilSections} from './vehicle-stubs.js';
import {marineSections$marine_sections as marineSections} from './vehicle-stubs.js';
import {marineSubsections$marine_subsections as marineSubsections} from './vehicle-stubs.js';

import {heritageSections$heritage_sections as heritageSections} from './vehicle-stubs.js';

// Each table is read when asked for: the air, sea and heritage sections load with their vehicles.
// A later table wins for a vehicle, and a subsection wins over a section, as when they were merged.
export function getFleetDetail(vehicleId,partId) {
  const sections=[heritageSections,marineSections,civilSections].find(table=>Object.hasOwn(table,vehicleId))?.[vehicleId];
  if(!sections)return null;
  const subsections=marineSubsections[vehicleId];
  if(subsections&&Object.hasOwn(subsections,partId))return subsections[partId]??null;
  return Object.hasOwn(sections,partId)?sections[partId]??null:null;
}
