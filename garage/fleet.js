import {FLEET_INDEX} from './fleet-index.js';
import {roadSuppliers} from './road-suppliers.js';

// An exhibit's geometry loads when the exhibit is chosen (vehicle-loader.js adds it here). FLEET_INDEX
// keeps every exhibit's name, domain, type and supplier listings, so the picker, the catalog and saved
// builds have them before then.
export const FLEET = {};

export function addExhibits(exhibits) {
  for (const exhibit of exhibits.flat()) {
    const groups = exhibit.groups.map(group => ({source: exhibit.source, ...group}));
    FLEET[exhibit.id] = {
      ...exhibit,
      groups,
      parts: exhibitParts(exhibit.id, exhibit.parts),
      componentIndex: new Map(groups.flatMap(group => group.parts.map(part => [part.id, part]))),
    };
  }
  // The fleet keeps its own order, whichever exhibit loaded first.
  const entries = Object.keys(FLEET_INDEX).filter(id => Object.hasOwn(FLEET, id)).map(id => [id, FLEET[id]]);
  for (const [id] of entries) delete FLEET[id];
  for (const [id, exhibit] of entries) FLEET[id] = exhibit;
}

export function exhibitParts(id, listings = FLEET_INDEX[id]?.parts) {
  return [...(listings || []), ...(roadSuppliers[id] || [])];
}

export const ROAD_TYPES = {g500:'SUVs', hrv:'SUVs', hrvlx:'SUVs', f350:'Trucks', c63:'Cars', bmw325ci:'Cars', bmw328xi:'Cars'};

export function vehicleDomain(id) { return FLEET_INDEX[id]?.domain || 'Land'; }
export function vehicleType(id) { return FLEET_INDEX[id]?.type || ROAD_TYPES[id]; }
export function hasBuildPlan(id) { return !FLEET_INDEX[id] || Boolean(exhibitParts(id).length); }
