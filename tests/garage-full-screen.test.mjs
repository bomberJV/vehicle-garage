import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FULL_LAYOUT,FULL_PANELS,PANEL_SOURCES,SHEET_QUERY,availablePanels,choosePanel,escapeAction,fullScreenApi,relocate,wantsFullScreen} from '../garage/full-screen.js';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const html=read('../garage/index.html'),css=read('../garage/app.css'),app=read('../garage/app.js');

// A minimal tree with the DOM methods relocate() uses.
class FakeNode{
  constructor(name){this.name=name;this.childNodes=[];this.parentNode=null;}
  insertBefore(node,ref){
    node.remove();
    const index=ref?this.childNodes.indexOf(ref):this.childNodes.length;
    assert.ok(index>=0,'reference node is a child');
    this.childNodes.splice(index,0,node);node.parentNode=this;return node;
  }
  appendChild(node){return this.insertBefore(node,null);}
  remove(){
    if(!this.parentNode)return;
    const siblings=this.parentNode.childNodes;siblings.splice(siblings.indexOf(this),1);this.parentNode=null;
  }
}
const fakeDoc={createComment:text=>new FakeNode('#comment '+text)};
const tree=(name,...children)=>{const node=new FakeNode(name);for(const child of children)node.appendChild(child);return node;};
const shape=node=>node.childNodes.length?`${node.name}(${node.childNodes.map(shape).join(',')})`:node.name;

function page(){
  const selection=tree('selection-tools'),inspector=tree('inspector',tree('tabs'),tree('inspect-panel',selection,tree('search')));
  const controls=tree('studio-controls'),visual=tree('visual-column',tree('studio',tree('canvas-frame'),controls),tree('section-tools'),tree('legend'));
  const picker=tree('collection-picker'),parts=tree('parts-section'),saved=tree('saved-section');
  const workbench=tree('workbench',visual,inspector);
  const main=tree('main',tree('opening'),picker,workbench,tree('exhibit-facts'),parts,saved);
  return {main,workbench,visual,inspector,selection,controls,picker,parts,saved};
}

test('every page section moves into full screen and returns to its exact place',()=>{
  const p=page(),before=shape(p.main);
  const dock=tree('dock'),drawer=tree('drawer'),notes=tree('notes');
  p.visual.appendChild(dock);p.workbench.appendChild(drawer);p.inspector.appendChild(notes);
  const restore=relocate(fakeDoc,[[p.selection,dock],[p.controls,dock],[p.inspector,drawer],[p.picker,drawer],[p.parts,drawer],[p.saved,drawer]]);
  assert.equal(p.selection.parentNode,dock);assert.equal(p.inspector.parentNode,drawer);
  assert.equal(shape(drawer),'drawer(inspector(tabs,inspect-panel(#comment full-screen,search),notes),collection-picker,parts-section,saved-section)');
  dock.remove();drawer.remove();restore();notes.remove();
  assert.equal(shape(p.main),before);
  // Restoring twice changes nothing.
  restore();
  assert.equal(shape(p.main),before);
});

test('a node moved inside another moved node still finds its way home',()=>{
  // The selection tools leave the inspector, then the inspector itself moves, carrying the marker.
  for(const order of [['selection','inspector'],['inspector','selection']]){
    const p=page(),before=shape(p.main),dock=tree('dock'),drawer=tree('drawer');
    const moves={selection:[p.selection,dock],inspector:[p.inspector,drawer]};
    relocate(fakeDoc,order.map(key=>moves[key]))();
    assert.equal(shape(p.main),before,order.join(' then '));
  }
});

test('missing nodes and targets are skipped, and repeated cycles stay exact',()=>{
  const p=page(),before=shape(p.main),drawer=tree('drawer');
  const restore=relocate(fakeDoc,[[null,drawer],[p.picker,null],[p.parts,drawer]]);
  assert.equal(p.picker.parentNode,p.main);assert.equal(p.parts.parentNode,drawer);
  restore();assert.equal(shape(p.main),before);
  for(let i=0;i<3;i++)relocate(fakeDoc,[[p.picker,drawer],[p.saved,drawer],[p.selection,drawer]])();
  assert.equal(shape(p.main),before);
});

test('Escape keeps a form field and a dialog, deselects first, then leaves full screen',()=>{
  assert.equal(escapeAction({selected:true}),'deselect');
  assert.equal(escapeAction({}),'exit');
  assert.equal(escapeAction({field:true,selected:true}),'none');
  assert.equal(escapeAction({dialog:true}),'none');
  // The workbench's own Escape handler already deselected the part.
  assert.equal(escapeAction({handled:true,selected:true}),'none');
});

test('panels follow the sections the page shows for the vehicle',()=>{
  assert.deepEqual(FULL_PANELS.map(([id])=>id),['inspector','vehicles','build','parts','saved']);
  assert.deepEqual(availablePanels({}),['inspector','vehicles','build','parts','saved']);
  const exhibit={'.appearance-section':true,'.build-plan-panel':true,'#parts-section':true,'#saved-section':true};
  assert.deepEqual(availablePanels(exhibit),['inspector','vehicles']);
  assert.deepEqual(availablePanels({...exhibit,'#saved-section':false}),['inspector','vehicles','saved']);
  assert.equal(choosePanel('parts',['inspector','vehicles']),'inspector');
  assert.equal(choosePanel('vehicles',['inspector','vehicles']),'vehicles');
  for(const selectors of Object.values(PANEL_SOURCES))for(const selector of selectors)
    assert.ok(FULL_LAYOUT.some(([s])=>s===selector),selector+' moves into a panel');
});

test('the Fullscreen API is optional: iPhone Safari gets the full-window layout alone',()=>{
  const iphone={documentElement:{},fullscreenEnabled:undefined};
  assert.equal(fullScreenApi(iphone).enabled,false);
  const refused={documentElement:{requestFullscreen(){}},exitFullscreen(){},fullscreenEnabled:false};
  assert.equal(fullScreenApi(refused).enabled,false);
  const calls=[];
  const root={requestFullscreen(options){calls.push(['enter',this,options]);}};
  const desktop={documentElement:root,exitFullscreen(){calls.push(['leave',this]);},fullscreenEnabled:true,fullscreenElement:null};
  const api=fullScreenApi(desktop);
  assert.equal(api.enabled,true);assert.equal(api.element(),null);
  api.enter();api.leave();
  // The whole document goes full screen, so dialogs and page overlays keep working inside it.
  assert.equal(calls[0][1],root);assert.deepEqual(calls[0][2],{navigationUI:'hide'});assert.equal(calls[1][1],desktop);
  const ipad={documentElement:{webkitRequestFullscreen(){}},webkitExitFullscreen(){},webkitFullscreenEnabled:true,webkitFullscreenElement:root};
  assert.equal(fullScreenApi(ipad).enabled,true);assert.equal(fullScreenApi(ipad).element(),root);
  assert.deepEqual(fullScreenApi(ipad).events,['fullscreenchange','webkitfullscreenchange']);
});

test('a link with full=1 opens the garage in full screen',()=>{
  assert.equal(wantsFullScreen('https://example.com/garage/?vehicle=g500&full=1#workbench'),true);
  assert.equal(wantsFullScreen('https://example.com/garage/?vehicle=g500'),false);
  assert.equal(wantsFullScreen('https://example.com/garage/?full=0'),false);
});

// The direct children of an element in index.html, found by tag depth.
function children(selectorAttr){
  const voids=new Set(['input','br','img','meta','link','hr','source','wbr']);
  const tags=[...html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/g)];
  const start=tags.findIndex(m=>!m[1]&&selectorAttr(m[2],m[3]));
  assert.ok(start>=0,'parent found');
  const found=[];let depth=0;
  for(const m of tags.slice(start+1)){
    const [,closing,tag,attrs]=m;
    if(voids.has(tag))continue;
    if(closing){if(depth===0)break;depth--;continue;}
    if(depth===0)found.push({tag,id:attrs.match(/\bid="([^"]+)"/)?.[1],classes:(attrs.match(/\bclass="([^"]+)"/)?.[1]||'').split(/\s+/)});
    depth++;
  }
  return found;
}
const matches=(el,selector)=>{
  const [,tag,kind,name]=selector.match(/^([a-z]*)([.#])([\w-]+)$/);
  return (!tag||tag===el.tag)&&(kind==='#'?el.id===name:el.classes.includes(name));
};

test('everything on the garage page has a place in full screen',()=>{
  const placed=el=>FULL_LAYOUT.some(([selector])=>matches(el,selector));
  const main=children((tag)=>tag==='main');
  const sections=main.filter(el=>!el.classes.includes('opening')&&el.id!=='workbench');
  assert.ok(sections.length>=7);
  for(const el of sections)assert.ok(placed(el),`main > ${el.tag}${el.id?'#'+el.id:'.'+el.classes.join('.')} needs a place in FULL_LAYOUT`);
  const visual=children((tag,attrs)=>/class="visual-column"/.test(attrs));
  for(const el of visual.filter(el=>!el.classes.includes('studio')))
    assert.ok(placed(el),`.visual-column > ${el.tag}${el.id?'#'+el.id:'.'+el.classes.join('.')} needs a place in FULL_LAYOUT`);
  for(const [selector,place] of FULL_LAYOUT){
    const [,,kind,name]=selector.match(/^([a-z]*)([.#])([\w-]+)$/);
    const count=(html.match(kind==='#'?new RegExp(`\\bid="${name}"`,'g'):new RegExp(`class="(?:[^"]*\\s)?${name}(?:\\s[^"]*)?"`,'g'))||[]).length;
    assert.equal(count,1,`${selector} is on the page once`);
    assert.ok(['dock','toolbar','notes',...FULL_PANELS.map(([id])=>id)].includes(place),place);
  }
});

test('the stylesheet fills the screen, locks the page and pads the safe areas',()=>{
  const squash=text=>text.replace(/\s+/g,'');
  assert.ok(squash(css).includes('@media'+squash(SHEET_QUERY)+'{'),'app.css uses the bottom-sheet query from full-screen.js');
  assert.match(css,/html\.garage-full main>:not\(#workbench\)\{display:none\}/);
  assert.match(css,/@supports\(height:100dvh\)\{#workbench\.is-full\{bottom:auto;height:100dvh\}\}/);
  for(const side of ['top','right','bottom','left'])assert.ok(css.includes(`env(safe-area-inset-${side},0px)`),side);
  assert.match(css,/#workbench\.is-full #vehicle-canvas\{width:100%;height:100%/);
  assert.doesNotMatch(css,/\.workbench\.expanded|garage-expanded/);
});

test('the page wires the Full screen button to the full-screen garage',()=>{
  assert.match(html,/<button type="button" id="expand-view" aria-pressed="false" title="Fill the screen with the garage">Full screen<\/button>/);
  assert.match(app,/bindFullScreen\(\{workbench:\$\('workbench'\),button:\$\('expand-view'\)/);
  assert.match(app,/start:wantsFullScreen\(location\.href\)/);
  // A part picked in the view shows the inspector, wherever the drawer was.
  assert.match(app,/workbenchTools\.show\('inspect'\);fullScreen\?\.reveal\('inspector'\);selectComponent/);
  assert.doesNotMatch(app,/setGarageExpanded|fullWorkbench/);
});
