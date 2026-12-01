#!/usr/bin/env node
// Each vehicle's modules load when the vehicle is chosen, not with the page.
//
// The workbench, the renderer and the catalogs (the shared modules) draw every vehicle, so they
// import functions and part lists from vehicle modules such as g500-exhaust.js or fleet-sea.js.
// Imported directly, those imports made the first visit fetch and run all 40 vehicles before it
// could show one. This tool writes three files and rewrites those imports:
//
// - garage/vehicle-stubs.js stands in for every vehicle module a shared module imports. A function
//   there calls the real one once its module has loaded; a part list or other value there becomes the
//   real value (an ES module live binding). Shared modules import vehicle code from it, under the
//   name `<export>$<module>`, for example `drawG500Exhaust$g500_exhaust as drawG500Exhaust`.
// - garage/vehicle-loader.js has loadVehicle(id): it imports the vehicle's modules, hands them to
//   the stand-ins and adds the vehicle's exhibits to FLEET. app.js awaits it before it shows a vehicle.
// - garage/fleet-index.js keeps what the picker, the catalog and saved builds need for every
//   exhibit (name, year, domain, type, supplier listings), so it is there before the exhibit loads.
//
// Run `node tools/vehicle-modules.mjs` after adding a vehicle module, after importing one from a
// shared module, or after changing an exhibit's name, year, type or supplier listings.
// `--check` changes nothing and fails if a file is out of date (tests/vehicle-loading.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const GARAGE = path.join(ROOT, 'garage');
const STUBS = 'vehicle-stubs.js', LOADER = 'vehicle-loader.js', INDEX = 'fleet-index.js';
// The pages' own scripts. Everything they reach without passing into a vehicle module loads with the page.
const ENTRIES = ['app.js', 'priorities.js'];

// A vehicle's modules: every module whose file name matches one of its families. A module can belong
// to more than one family (the BMW lighting serves both BMWs).
export const FAMILIES = {
  g500: /^(g500-|exterior-g500\.js$)/,
  f350: /^f350-/,
  c63: /^c63-/,
  hrv: /^hrv-/,
  e46: /^(bmw-|e46-|exterior-bmw\.js$)/,
  e90: /^(bmw-|e90-|exterior-e90\.js$)/,
  'road-exhibits': /^(fleet-road|fleet-porsche|fleet-bike|fleet-ignition|porsche|p99[236]-|s1000rr-|k67-|bike-)/,
  sl550: /^sl550/,
  // The tanks' sections sit with the early aircraft's in heritage-sections.js.
  tracked: /^(fleet-tracked\.js|heritage-sections\.js)$/,
  air: /^(air-|civil-|fleet-air\.js$|heritage-)/,
  // civil-service-studies.js holds the service studies of aircraft, spacecraft and ships alike.
  space: /^(apollo-|saturn-|space-|fleet-space\.js$|lm-cabin|lrv-drive|perseverance-|civil-service-studies\.js$)/,
  sea: /^(sea-|marine-|fleet-sea\.js$|civil-service-studies\.js$)/,
};
// The modules that list exhibits, and the exports that hold them (an exhibit or a list of exhibits).
export const EXHIBITS = {
  'fleet-road.js': {family: 'road-exhibits', exports: ['roadModels']},
  'sl550.js': {family: 'sl550', exports: ['sl550']},
  'fleet-tracked.js': {family: 'tracked', exports: ['trackedModels']},
  'fleet-air.js': {family: 'air', exports: ['airModels']},
  'fleet-space.js': {family: 'space', exports: ['spaceModels']},
  'fleet-sea.js': {family: 'sea', exports: ['seaModels']},
};
// The vehicles that are not exhibits, and their families. Exhibits take the family of their module.
const ROAD_VEHICLES = {g500: ['g500'], f350: ['f350'], c63: ['c63'], hrv: ['hrv'], hrvlx: ['hrv'], bmw325ci: ['e46'], bmw328xi: ['e90']};
// Vehicle modules that shared modules read while they load, or that shared code needs for every
// vehicle (saved builds, wheel and roof choices): they stay with the page. All are small.
export const SHARED = new Set([
  'e46-wheel-specs.js', 'e90-wheel-specs.js', 'c63-wheel-specs.js', 'g500-wheel-specs.js',
  'porsche-roof-state.js', 'sl550-controls.js',
  // Accessory listings for the catalog and saved builds.
  'g500-field-options.js', 'e90-accessory-options.js', 'sl550-accessories.js',
  // Read by road-service-data.js and engine-data.js as they load.
  'porsche993-layout.js', 'porsche992-layout.js', 'porsche-boxer-layout.js', 'g500-fluid-refs.js', 'g500-filter-geometry.js', 'bmw-m54-bay.js',
]);
// Lookups that shared code puts to every vehicle. Until its module loads, such a function answers
// null and such a table reads as empty, as they do for a vehicle they don't describe.
export const OPTIONAL = new Set([
  'sl550AccessoryOffsets', 'e90AccessoryOffsets', 'p996AccessoryOffsets',
  'civilSections', 'marineSections', 'heritageSections', 'marineSubsections',
  'isWorkbenchPorsche', 'isFleetPlug',
]);
// Every vehicle function these modules import is such a lookup: detail-catalog.js asks each part
// study in turn whether it describes a part.
const OPTIONAL_IMPORTERS = new Set(['detail-catalog.js']);

const STATEMENT = /^[ \t]*(import|export)[ \t]*(\*[ \t]*as[ \t]+[\w$]+|\*|[\w$]+(?:[ \t]*,[ \t]*\{[^}]*\})?|\{[^}]*\})[ \t]*from[ \t]*(['"])\.\/([\w.-]+\.js)\3[ \t]*;?/gm;
const ident = file => file.slice(0, -3).replace(/-/g, '_');
const fileOf = id => id.replace(/_/g, '-') + '.js';
// An export `name` of `file` is `name$<file>` in the stand-ins; a namespace import is `$$<file>`.
const stubName = (file, name) => (name === '*' ? '$$' : name + '$') + ident(file);
function unstub(name) {
  if (name.startsWith('$$')) return {file: fileOf(name.slice(2)), name: '*'};
  const at = name.lastIndexOf('$');
  return {file: fileOf(name.slice(at + 1)), name: name.slice(0, at)};
}

// One import or re-export statement: what it brings in, from which module, under which local names.
function parse(file, source) {
  const statements = [];
  for (const match of source.matchAll(STATEMENT)) {
    const [text, kind, clause, , target] = match;
    const bindings = [];
    if (clause.startsWith('*')) bindings.push({name: '*', local: clause.split(/\s+as\s+/)[1]?.trim()});
    else {
      const def = clause.match(/^[\w$]+/);
      if (def) bindings.push({name: 'default', local: def[0]});
      const braces = clause.match(/\{([^}]*)\}/);
      if (braces) for (const item of braces[1].split(',').map(s => s.trim()).filter(Boolean)) {
        const [name, local = name] = item.split(/\s+as\s+/).map(s => s.trim());
        bindings.push({name, local});
      }
    }
    // Imports from the stand-ins are read back as imports from the vehicle modules they stand for.
    const logical = target === STUBS
      ? bindings.map(b => ({...unstub(b.name), local: b.local}))
      : bindings.map(b => ({file: target, name: b.name, local: b.local}));
    statements.push({file, kind, text, index: match.index, target, logical});
  }
  return statements;
}

function frozenData(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (['string', 'boolean'].includes(typeof value)) return true;
  if (!value || typeof value !== 'object' || !Object.isFrozen(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.values(value).every(v => typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' || typeof v === 'boolean');
}

function families(file) {
  return Object.entries(FAMILIES).filter(([, pattern]) => pattern.test(file)).map(([name]) => name);
}

export async function plan() {
  const files = fs.readdirSync(GARAGE).filter(f => f.endsWith('.js') && f !== STUBS && f !== LOADER && f !== INDEX).sort();
  const sources = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(GARAGE, f), 'utf8')]));
  const statements = files.flatMap(f => parse(f, sources[f]));
  const lazy = new Set(files.filter(f => families(f).length && !SHARED.has(f)));
  for (const f of Object.keys(EXHIBITS)) if (!lazy.has(f)) throw Error(`${f} lists exhibits, so it has to load on demand`);
  const graph = new Map(files.map(f => [f, new Set()]));
  for (const s of statements) for (const b of s.logical) graph.get(s.file)?.add(b.file);
  // The page's modules: the entries and everything they reach without entering a vehicle module.
  const eager = new Set(), stack = [...ENTRIES];
  while (stack.length) {
    const f = stack.pop();
    if (eager.has(f) || lazy.has(f) || !graph.has(f)) continue;
    eager.add(f);
    stack.push(...graph.get(f));
  }
  // Every binding a page module takes from a vehicle module goes through a stand-in.
  const crossing = new Map(); // vehicle module -> names
  const optional = new Set(OPTIONAL);
  for (const s of statements) if (eager.has(s.file)) for (const b of s.logical) if (lazy.has(b.file)) {
    if (!crossing.has(b.file)) crossing.set(b.file, new Set());
    crossing.get(b.file).add(b.name);
    if (OPTIONAL_IMPORTERS.has(s.file)) optional.add(b.name);
  }
  // What each stand-in becomes: a forwarding function, or a live binding to a value.
  const kinds = new Map();
  for (const [file, names] of crossing) {
    const ns = await import(pathToFileURL(path.join(GARAGE, file)).href);
    for (const name of names) {
      if (name === '*') { kinds.set(stubName(file, name), {file, name, kind: 'namespace'}); continue; }
      if (!(name in ns)) throw Error(`${file} has no export ${name}`);
      const value = ns[name];
      const callable = typeof value === 'function' && !/^class\b/.test(Function.prototype.toString.call(value)) && !Object.keys(value).length;
      // A number, a string or frozen plain data is written into the stand-ins as it is; --check
      // notices when it changes.
      if (!callable && frozenData(value)) {
        kinds.set(stubName(file, name), {file, name, kind: 'literal', value});
        continue;
      }
      if (!callable && (value === null || !['object', 'function'].includes(typeof value)))
        throw Error(`A shared module imports ${name} from ${file}, which is ${value}. Add ${file} to SHARED in tools/vehicle-modules.mjs.`);
      kinds.set(stubName(file, name), {file, name, kind: callable ? 'function' : Array.isArray(value) ? 'array' : typeof value === 'function' ? 'function-value' : 'object'});
    }
  }
  // A vehicle family's modules for the stand-ins: those of its own, and any it imports in turn.
  const provided = {};
  for (const name of Object.keys(FAMILIES)) {
    const roots = [...crossing.keys()].filter(f => families(f).includes(name));
    for (const [f, e] of Object.entries(EXHIBITS)) if (e.family === name) roots.push(f);
    const reach = new Set(), work = [...roots];
    while (work.length) {
      const f = work.pop();
      if (reach.has(f) || !graph.has(f)) continue;
      reach.add(f);
      work.push(...[...graph.get(f)].filter(t => lazy.has(t)));
    }
    provided[name] = [...reach].filter(f => crossing.has(f)).sort();
  }
  return {files, sources, statements, lazy, eager, crossing, kinds, provided, optional};
}

// Rewrite page modules' imports: from vehicle modules through the stand-ins, and back to direct
// imports where a module no longer belongs to the page (or a vehicle module has become shared).
function rewrite({sources, statements, lazy, eager}) {
  const changed = {};
  for (const [file, source] of Object.entries(sources)) {
    const own = statements.filter(s => s.file === file);
    let text = source, offset = 0;
    for (const s of own) {
      const throughStubs = eager.has(file);
      let replacement;
      if (s.target === STUBS || (throughStubs && lazy.has(s.target))) {
        const direct = s.logical.filter(b => !(throughStubs && lazy.has(b.file)));
        const stubbed = s.logical.filter(b => throughStubs && lazy.has(b.file));
        const lines = [];
        const byFile = new Map();
        for (const b of direct) byFile.set(b.file, [...(byFile.get(b.file) || []), b]);
        for (const [target, bs] of byFile) lines.push(clause(s.kind, bs, target));
        if (stubbed.length) lines.push(`${s.kind} {${stubbed.map(b => `${stubName(b.file, b.name)} as ${b.local}`).join(',')}} from './${STUBS}';`);
        replacement = lines.join('\n');
      } else continue;
      const indent = s.text.match(/^[ \t]*/)[0];
      replacement = replacement.split('\n').map(line => indent + line).join('\n');
      if (replacement === s.text.replace(/;?$/, ';') || replacement === s.text) continue;
      text = text.slice(0, s.index + offset) + replacement + text.slice(s.index + offset + s.text.length);
      offset += replacement.length - s.text.length;
    }
    if (text !== source) changed[file] = text;
  }
  return changed;
}
function clause(kind, bindings, target) {
  const ns = bindings.find(b => b.name === '*'), def = bindings.find(b => b.name === 'default');
  const named = bindings.filter(b => b.name !== '*' && b.name !== 'default');
  if (ns) return `${kind} * as ${ns.local} from './${target}';`;
  const list = named.length ? `{${named.map(b => b.name === b.local ? b.name : `${b.name} as ${b.local}`).join(',')}}` : '';
  return `${kind} ${[def?.local, list].filter(Boolean).join(',')} from './${target}';`;
}

function stubsSource({kinds, optional}) {
  const files = [...new Set([...kinds.values()].map(k => k.file))].sort();
  const lines = [
    '// Generated by tools/vehicle-modules.mjs. Do not edit; run `node tools/vehicle-modules.mjs`.',
    '// Stand-ins for the vehicle modules that shared garage modules import. A vehicle\'s modules load',
    '// when the vehicle is chosen (vehicle-loader.js), and then hand themselves to provideVehicleModule.',
    '// Until then a function here throws, and a value here is a placeholder that throws when it is read.',
    '// Under Node (tests and tools) a vehicle module is loaded the first time it is needed.',
    'const loaded=Object.create(null);',
    `const optional=new Set(${JSON.stringify([...optional].sort())});`,
    'const node=typeof process===\'object\'&&typeof process.getBuiltinModule===\'function\';',
    'const strict=!node||process.env.GARAGE_STRICT_VEHICLES===\'1\';',
    'function module(file){',
    ' if(loaded[file])return loaded[file];',
    ' if(strict)throw new Error(\'The garage used \'+file+\' before its vehicle loaded.\');',
    ' provideVehicleModule(file,process.getBuiltinModule(\'module\').createRequire(import.meta.url)(\'./\'+file));',
    ' return loaded[file];',
    '}',
    'function call(file,name,self,args){',
    ' if(!loaded[file]&&strict&&optional.has(name))return null;',
    ' return module(file)[name].apply(self,args);',
    '}',
    'function placeholder(file,name,target){',
    ' // An optional table reads as empty until its module loads.',
    ' const real=()=>!loaded[file]&&strict&&optional.has(name)?Object.create(null):name===\'*\'?module(file):module(file)[name];',
    ' return new Proxy(target,{get:(_,key)=>Reflect.get(real(),key),has:(_,key)=>Reflect.has(real(),key),',
    '  ownKeys:()=>[...new Set([...Reflect.ownKeys(real()),...Reflect.ownKeys(target).filter(key=>!Reflect.getOwnPropertyDescriptor(target,key).configurable)])],',
    '  getOwnPropertyDescriptor:(_,key)=>{',
    '   const own=Reflect.getOwnPropertyDescriptor(target,key);if(own&&!own.configurable)return own;',
    '   const d=Reflect.getOwnPropertyDescriptor(real(),key);if(d)d.configurable=true;return d;',
    '  },',
    '  apply:(_,self,args)=>Reflect.apply(real(),self,args)});',
    '}',
    'export function provideVehicleModule(file,ns){',
    ' if(loaded[file])return;',
    ' loaded[file]=ns;fill[file]?.(ns);',
    '}',
    'export function vehicleModuleLoaded(file){return Boolean(loaded[file]);}',
  ];
  const fills = Object.fromEntries(files.map(f => [f, []]));
  for (const [stub, {file, name, kind, value}] of [...kinds].sort(([a], [b]) => a.localeCompare(b))) {
    if (kind === 'function') lines.push(`export function ${stub}(){return call('${file}','${name}',this,arguments);}`);
    else if (kind === 'literal') lines.push(`export const ${stub}=${typeof value === 'object' ? `Object.freeze(${JSON.stringify(value)})` : JSON.stringify(value)};`);
    else {
      const target = kind === 'array' ? '[]' : kind === 'function-value' ? 'function(){}' : '{}';
      lines.push(`export let ${stub}=placeholder('${file}','${name}',${target});`);
      fills[file].push(`${stub}=${name === '*' ? 'ns' : `ns.${name}`};`);
    }
  }
  lines.push('const fill={');
  for (const f of files) if (fills[f].length) lines.push(` '${f}':ns=>{${fills[f].join('')}},`);
  lines.push('};', '');
  return lines.join('\n');
}

function loaderSource({provided}) {
  const all = [...new Set([...Object.values(provided).flat(), ...Object.keys(EXHIBITS)])].sort();
  const vehicles = {...ROAD_VEHICLES};
  return [
    '// Generated by tools/vehicle-modules.mjs. Do not edit; run `node tools/vehicle-modules.mjs`.',
    '// loadVehicle(id) loads the modules a vehicle needs, hands them to the stand-ins in vehicle-stubs.js',
    '// and adds its exhibits to FLEET. Each module is named in full so the site can version its address.',
    'import {provideVehicleModule} from \'./vehicle-stubs.js\';',
    'import {addExhibits} from \'./fleet.js\';',
    'import {FLEET_INDEX} from \'./fleet-index.js\';',
    'const modules={',
    ...all.map(f => ` '${f}':()=>import('./${f}'),`),
    '};',
    `const families=${JSON.stringify(Object.fromEntries(Object.entries(provided).map(([name, files]) => [name, {modules: files, exhibits: Object.entries(EXHIBITS).filter(([, e]) => e.family === name).map(([f, e]) => [f, e.exports])}])))};`,
    `const roadVehicles=${JSON.stringify(vehicles)};`,
    'const pending=new Map(),loaded=new Set();',
    'function loadFamily(name){',
    ' if(!pending.has(name)){',
    '  const {modules:files,exhibits}=families[name];',
    '  pending.set(name,Promise.all([...files,...exhibits.map(([file])=>file)].map(file=>modules[file]().then(ns=>[file,ns]))).then(list=>{',
    '   const byFile=new Map(list);',
    '   for(const file of files)provideVehicleModule(file,byFile.get(file));',
    '   for(const [file,names] of exhibits)addExhibits(names.map(name=>byFile.get(file)[name]));',
    '   loaded.add(name);',
    '  }).catch(error=>{pending.delete(name);throw error;}));',
    ' }',
    ' return pending.get(name);',
    '}',
    'function familiesOf(id){return roadVehicles[id]||(FLEET_INDEX[id]?[FLEET_INDEX[id].family]:[]);}',
    '/** Load everything vehicle `id` needs. Resolves once it can be drawn, inspected and searched. */',
    'export function loadVehicle(id){return Promise.all(familiesOf(id).map(loadFamily)).then(()=>{});}',
    '/** True once loadVehicle(id) has finished. */',
    'export function vehicleLoaded(id){const names=familiesOf(id);return names.length>0&&names.every(name=>loaded.has(name));}',
    '/** Load every vehicle at once, as the priorities board needs. */',
    'export function loadAllVehicles(){return Promise.all(Object.keys(families).map(loadFamily)).then(()=>{});}',
    '// The next moment the page is idle and the tab is visible: a hidden tab holds the background loading.',
    'function idle(){',
    ' return new Promise(resolve=>{',
    '  const next=()=>typeof requestIdleCallback===\'function\'?requestIdleCallback(()=>resolve(),{timeout:4000}):setTimeout(resolve,250);',
    '  if(typeof document===\'undefined\'||!document.hidden){next();return;}',
    '  document.addEventListener(\'visibilitychange\',function shown(){',
    '   if(document.hidden)return;',
    '   document.removeEventListener(\'visibilitychange\',shown);next();',
    '  });',
    ' });',
    '}',
    '/** Load every other vehicle in the background, one family at a time (the modules of one or two',
    ' *  vehicles; the aircraft, spacecraft, ships and the Porsche/S 1000 RR list share theirs), each when',
    ' *  the page is idle and visible. A vehicle chosen meanwhile loads at once, beside the current batch. */',
    'export async function warmVehicles(){',
    ' for(const name of Object.keys(families)){',
    '  if(loaded.has(name))continue;',
    '  await idle();',
    '  await loadFamily(name);',
    ' }',
    '}',
    '',
  ].join('\n');
}

async function indexSource() {
  const exhibits = [];
  // The fleet's own order: road exhibits, the SL, tracked, air, space, then sea.
  const order = ['fleet-road.js', 'sl550.js', 'fleet-tracked.js', 'fleet-air.js', 'fleet-space.js', 'fleet-sea.js'];
  for (const file of order) {
    const ns = await import(pathToFileURL(path.join(GARAGE, file)).href);
    for (const name of EXHIBITS[file].exports) for (const exhibit of [ns[name]].flat()) exhibits.push({exhibit, family: EXHIBITS[file].family});
  }
  const index = {};
  for (const {exhibit: e, family} of exhibits) {
    index[e.id] = {name: e.name, short: e.short, year: e.year, domain: e.domain, type: e.type, detail: e.detail,
      source: e.source, photoReference: e.photoReference, length: e.length, parts: e.parts || [], family};
  }
  return [
    '// Generated by tools/vehicle-modules.mjs from the exhibits. Do not edit; run `node tools/vehicle-modules.mjs`.',
    '// What the picker, the catalog and saved builds need for each exhibit before its geometry loads.',
    'export const FLEET_INDEX=' + JSON.stringify(index, null, 1) + ';',
    '',
  ].join('\n');
}

async function main() {
  const check = process.argv.includes('--check');
  // The catalogs read the index while they load, so a changed index is written first, and the rest
  // is worked out in a fresh process that loads it.
  const index = await indexSource();
  if (!check && fs.readFileSync(path.join(GARAGE, INDEX), 'utf8') !== index) {
    fs.writeFileSync(path.join(GARAGE, INDEX), index);
    const {status} = (await import('node:child_process')).spawnSync(process.execPath, process.argv.slice(1), {stdio: 'inherit'});
    process.exit(status);
  }
  const p = await plan();
  const outputs = {...rewrite(p), [STUBS]: stubsSource(p), [LOADER]: loaderSource(p), [INDEX]: index};
  const stale = Object.entries(outputs).filter(([file, text]) => {
    const target = path.join(GARAGE, file);
    return !fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== text;
  });
  if (check) {
    if (stale.length) {
      console.error(`Out of date: ${stale.map(([f]) => f).join(', ')}. Run node tools/vehicle-modules.mjs.`);
      process.exit(1);
    }
  } else for (const [file, text] of stale) fs.writeFileSync(path.join(GARAGE, file), text);
  const size = list => Math.round([...list].reduce((s, f) => s + fs.statSync(path.join(GARAGE, f)).size, 0) / 1024);
  console.log(`${p.eager.size} modules load with the page (${size(p.eager)} KB); ${p.lazy.size} vehicle modules (${size(p.lazy)} KB) load with their vehicle; ${p.kinds.size} stand-ins.${check ? '' : ` Wrote ${stale.length} file(s).`}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
