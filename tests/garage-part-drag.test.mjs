import assert from 'node:assert/strict';
import test from 'node:test';
import {GarageRenderer} from '../garage/render.js';
import {bindViewerInput} from '../garage/viewer-input.js';
import {canDragFast} from '../garage/drag-frame.js';
import {gpuWorldRender} from '../garage/surface-materials.js';
import {allowedTravel,slidingTravel,intersects,displaced} from '../garage/exploded-layout.js';
import {faceTriangles} from '../garage/mesh-triangles.js';
import {sanitizeBuild} from '../garage/model.js';

const ctx={save(){},restore(){},translate(){},scale(){},setTransform(){},clearRect(){},fillRect(){},fillText(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fill(){},
  drawImage(){},createRadialGradient:()=>({addColorStop(){}})};
const near=(a,b,eps=1e-6)=>Math.abs(a-b)<eps;

test('pointer moves between display frames add up to one part move, and letting go lands the rest exactly',()=>{
  const frames=[];let next=1;
  globalThis.requestAnimationFrame=f=>{frames.push({id:next,f});return next++;};
  globalThis.cancelAnimationFrame=id=>{const i=frames.findIndex(frame=>frame.id===id);if(i>=0)frames.splice(i,1);};
  const run=()=>{for(const {f} of frames.splice(0))f(0);};
  try{
    const handlers=new Map(),moves=[];let began=0,ended=0;
    const canvas={addEventListener(type,f){handlers.set(type,f);},focus(){},setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:600,height:400})};
    const r={canvas,drag:null,hitTest:()=>({assembly:'body',part:'body.hood',motionKey:'hood'}),
      beginPartDrag(){began++;return 'hood';},movePart(key,dx,dy){moves.push([key,dx,dy]);return true;},endPartDrag(){ended++;}};
    bindViewerInput(r);
    const event=(type,x,y)=>handlers.get(type)({clientX:x,clientY:y,pointerId:3,button:0,isPrimary:true,pointerType:'mouse',timeStamp:0});
    event('pointerdown',100,100);
    for(const [x,y] of [[104,100],[110,96],[118,90],[121,85]])event('pointermove',x,y);
    assert.equal(began,1);assert.equal(moves.length,0,'nothing moves before the frame');
    run();
    assert.deepEqual(moves,[['hood',21,-15]],'one move per frame, the sum of the pointer moves');
    event('pointermove',130,80);event('pointermove',140,70);run();
    assert.deepEqual(moves.at(-1),['hood',19,-15]);
    event('pointermove',150,66);event('pointerup',150,66);
    assert.deepEqual(moves.at(-1),['hood',10,-4],'release lands the pending move');
    assert.equal(ended,1);assert.equal(r.drag,null);
    run();assert.equal(moves.length,3,'no frame is left behind');
    const total=moves.reduce((sum,[,dx,dy])=>[sum[0]+dx,sum[1]+dy],[0,0]);
    assert.deepEqual(total,[50,-34],'the part travels exactly as far as the pointer after the start threshold');
    event('pointerdown',100,100);event('pointermove',120,100);handlers.get('pointercancel')({pointerId:3});
    assert.deepEqual(moves.at(-1),['hood',20,0],'a cancelled drag keeps its last move');assert.equal(ended,2);
  }finally{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;}
});

test('a dragged box slides along the face it meets and never enters it, while a return still stops',()=>{
  const box={min:[0,0,0],max:[1,1,1]},wall={min:[1.5,-5,-5],max:[2,5,5]};
  const stopped=allowedTravel(box,[2,2,0],[wall],0);
  assert(near(stopped[0],.5,1e-4)&&near(stopped[1],.5,1e-4),'a return stops at the first contact');
  const slid=slidingTravel(box,[2,2,0],[wall],0);
  assert(near(slid[0],.5,1e-4),'held at the wall');assert(near(slid[1],2,1e-9),'and carried along it');assert.equal(slid[2],0);
  assert(!intersects(displaced(box,slid),wall));
  const floor={min:[-5,1.5,-5],max:[5,2,5]},corner=slidingTravel(box,[2,2,0],[wall,floor],0);
  assert(near(corner[0],.5,1e-4)&&near(corner[1],.5,1e-4),'a corner holds both axes');
  assert.deepEqual(slidingTravel(box,[-3,-1,.5],[wall],.1),[-3,-1,.5],'nothing in the way: the whole move');
  assert.deepEqual(slidingTravel(box,[2,0,0],[{min:[.5,.5,.5],max:[3,3,3]}],0),[2,0,0],'a box it already overlaps does not hold it');
  const thin={min:[3,0,0],max:[3.01,1,1]};
  assert(slidingTravel(box,[10,0,0],[thin],0)[0]<2,'a fast move does not skip a thin part');
});

function renderer(vehicle='bmw325ci',width=520,height=400){
  const rect={width,height,left:0,top:0};
  const canvas={width,height,clientWidth:width,dataset:{},getBoundingClientRect:()=>rect,focus(){},setPointerCapture(){},addEventListener(){}};
  const r=Object.assign(Object.create(GarageRenderer.prototype),{build:sanitizeBuild({vehicle}),canvas,ctx,inspection:{},
    angle:-.58,elevation:.24,zoom:1,partPositions:new Map(),depthRender(){},reducedMotion:{matches:true},cacheDraws:true});
  r.setInspection({assembly:null});
  return {r,rect};
}
const webgl=r=>{
  const gl={isContextLost:()=>false};
  Object.assign(r,{gl,checkedDepthContext:gl,depthBufferBits:24});r.canvas.dataset.renderer='webgl-depth';
};

test('a drag frame keeps its face list, holds the camera and places the part exactly where the full frame would',()=>{
  globalThis.window={devicePixelRatio:1};
  try{
    const {r}=renderer();
    r.setInspection({assembly:null,part:'body.hood'});
    const key=r.selectedMoveKey();assert(key);
    r.clipMove=(_key,from,d)=>from.map((v,i)=>v+d[i]);
    r.drag={id:1,move:true,moved:true,key};r.draw();
    const camera=r.lastCamera,full=r.project;
    webgl(r);
    let built=0;const buildMesh=r.buildMesh;r.buildMesh=function(){built++;return buildMesh.call(this);};
    r.completedFrame=null;r.draw();
    assert(r.dragScene&&r.orbitTransform&&r.hitFacesStale,'the drag path drew the frame');
    const faces=r.faces,hood=faces.find(f=>f.motionKey===key).points[0];
    for(const face of faces.slice(0,3000))for(const p of face.points){
      const a=full(p),b=r.project(p);
      assert(near(a.x,b.x)&&near(a.y,b.y)&&near(a.depth,b.depth,1e-9));
    }
    const before=r.project(hood);
    for(const [dx,dy] of [[30,-20],[45,-60],[400,-300]])assert(r.movePart(key,dx,dy));
    assert.equal(built,0,'no face list is rebuilt while the part moves');assert.equal(r.faces,faces);
    assert.deepEqual(r.lastCamera,camera,'the camera holds');
    const offset=r.dragMotion.offset;assert.deepEqual(offset,r.partPositions.get(key));
    const carried=r.project(hood.map((v,i)=>v+offset[i]));
    assert(near(carried.x-before.x,475)&&near(carried.y-before.y,-380),'the part follows the pointer');
    // The full frame of the same moment, drawn without the drag path, agrees.
    r.gl=null;r.completedFrame=null;r.draw();
    const fullCarried=r.project(hood.map((v,i)=>v+r.partPositions.get(key)[i]));
    assert(near(fullCarried.x,carried.x)&&near(fullCarried.y,carried.y));
    // Letting go draws one full frame: picking and the part's screen bounds are current again.
    webgl(r);r.completedFrame=null;r.draw();assert(r.hitFacesStale);
    r.drag=null;r.endPartDrag();
    assert.equal(r.hitFacesStale,false);assert.equal(r.dragScene,null);
    const bounds=r.partFrames.get(key),moved=r.hitFaces.find(f=>f.motionKey===key).projected;
    assert(moved.every(q=>q.x>=bounds.left-1e-9&&q.x<=bounds.right+1e-9));
    assert(near(r.project(hood.map((v,i)=>v+r.partPositions.get(key)[i])).x,carried.x));
  }finally{delete globalThis.window;}
});

test('only a moved part drag on a 24-bit WebGL view takes the drag path',()=>{
  const gl={isContextLost:()=>false};
  const base={gl,checkedDepthContext:gl,depthBufferBits:24,canvas:{dataset:{renderer:'webgl-depth'}},
    drag:{move:true,moved:true,key:'hood'},lastCamera:{ratio:1,cx:0,cy:0}};
  assert.equal(canDragFast(base,'scene'),true);
  assert.equal(canDragFast(base,null),false);
  for(const [change,why] of [[{depthBufferBits:16},'a 16-bit depth buffer'],[{canvas:{dataset:{renderer:'software-depth'}}},'the software renderer'],
    [{gl:null},'no WebGL'],[{sectionPlane:{axis:0,percent:50}},'a cross-section'],[{focusPan:{}},'a camera pan'],[{motion:{}},'a spread animation'],
    [{returnMotion:{}},'a return animation'],[{drag:{move:false,moved:true,key:'hood'}},'an orbit'],[{drag:{move:true,moved:false,key:'hood'}},'a press that has not moved'],
    [{lastCamera:null},'no camera yet']])
    assert.equal(canDragFast({...base,...change},'scene'),false,why);
});

// A recording WebGL context: every draw notes the view matrix, depth test and blending it ran with.
function recordingGL(){
  const state={view:null,depth:'LESS',blend:false,mask:true},draws=[],uploads=[];
  const gl=new Proxy({},{get:(_,name)=>{
    if(typeof name!=='string')return undefined;
    if(/^[A-Z][A-Z0-9_]*$/.test(name))return name;
    return (...a)=>{
      if(name==='uniformMatrix4fv')state.view=Array.from(a[2]);
      else if(name==='depthFunc')state.depth=a[0];
      else if(name==='depthMask')state.mask=a[0];
      else if(name==='enable'&&a[0]==='BLEND')state.blend=true;
      else if(name==='disable'&&a[0]==='BLEND')state.blend=false;
      else if(name==='bufferData')uploads.push(a[1]);
      else if(name==='drawArrays')draws.push({first:a[1],count:a[2],...state});
      else if(name==='getAttribLocation')return {position:0,color:1}[a[1]]??-1;
      else if(name==='createBuffer')return {};
      else if(name==='isContextLost')return false;
    };
  }});
  return {gl,draws,uploads};
}
function box(x0,y0,z0,x1,y1,z1,motionKey,extra={}){
  const p=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
  return [[0,1,5,4],[3,7,6,2],[0,4,7,3],[1,2,6,5],[4,5,6,7],[0,3,2,1]].map(f=>{
    const points=f.map(n=>p[n]);return {points,triangles:faceTriangles(points),color:'#808080',part:'bench.'+motionKey,motionKey,...extra};
  });
}

test('the GPU draws a carried part with its own offset, last, with a faint copy where it is hidden',()=>{
  const {gl,draws,uploads}=recordingGL();
  const pane={points:[[2,-.1,0],[2.4,-.1,0],[2.4,-.1,.4],[2,-.1,.4]],color:'#aabbcc',opacity:.3,part:'bench.window',motionKey:'carried'};
  pane.triangles=faceTriangles(pane.points);
  const faces=[...box(2,0,0,2.4,.4,.4,'carried'),pane,...box(0,0,0,1,1,1,'still')];
  const r={gl,faces,build:{vehicle:'bmw325ci'},canvas:{dataset:{}},surface:{width:0,height:0},ctx:{drawImage(){}},program:{},
    viewUniform:'view',eyeUniform:'eye',clipUniform:'clip',shadeAttribute:2,buffer:{},deferredSection:null,dragMotion:null};
  const transform={X:[100,0,0],X3:200,Y:[0,0,-100],Y3:150,N:[0,1,0]};
  const project=p=>({x:100*p[0]+200,y:-100*p[2]+150,depth:p[1]});
  // An orbit frame: the whole opaque list at once.
  gpuWorldRender(r,400,300,1,project,transform);
  assert.deepEqual(draws.map(d=>[d.first,d.count]),[[0,72],[0,6]]);
  const world=draws[0].view;
  // A drag frame: the carried box is drawn last, with world · translate(offset).
  draws.length=0;uploads.length=0;
  r.dragMotion={key:'carried',offset:[-.5,2,.25]};
  gpuWorldRender(r,400,300,1,project,transform);
  const positions=uploads[0];
  for(let v=36;v<72;v++)assert(positions[v*3]>=2,'the carried triangles come last, at their own coordinates');
  const [still,ghost,carried,glass]=draws;
  assert.equal(draws.length,4);
  assert.deepEqual([still.first,still.count,still.depth,still.blend],[0,36,'LESS',false]);
  assert.deepEqual([ghost.first,ghost.count,ghost.depth,ghost.blend,ghost.mask],[36,36,'GREATER',true,false],'the hidden part shows faintly');
  assert.deepEqual([carried.first,carried.count,carried.depth,carried.blend,carried.mask],[36,36,'LESS',false,true]);
  assert.deepEqual(ghost.view,carried.view);
  assert.deepEqual([glass.first,glass.count],[0,6]);assert.deepEqual(glass.view,carried.view,'the carried pane moves with its part');
  assert.deepEqual(still.view.slice(0,12),carried.view.slice(0,12));
  // The translation column gains world · offset: x by -0.5 m · 100 px/m of the 400 px view, y by 0.25 m · 100 px/m of 300 px.
  assert(near(carried.view[12]-still.view[12],-.25)&&near(carried.view[13]-still.view[13],.25*200/300));
  // The depth range takes in the carried part where it now is (2 m nearer).
  for(const x of [2,2.4])for(const y of [0,.4])for(const z of [0,.4]){
    const v=carried.view,depth=v[2]*x+v[6]*y+v[10]*z+v[14];
    assert(depth>=-1&&depth<=1,'inside the clip range');
  }
  assert.notDeepEqual(still.view,world);
});

test('an expanded assembly frames a part carried out of view again at the next orbit',()=>{
  globalThis.window={devicePixelRatio:1};
  try{
    const {r}=renderer('bmw325ci',480,360);
    r.setInspection({assembly:'wheels',expanded:true,part:'wheels.rim',instance:'front-left'});
    r.draw();
    const key=r.selectedMoveKey(),camera=r.lastCamera;assert(key);
    r.clipMove=(_key,from,d)=>from.map((v,i)=>v+d[i]);
    assert(r.moveSelected(2400,-1500));
    const area=r.placementArea,away=r.partFrames.get(key);
    assert(away.left>area.right,'carried out of view');assert.deepEqual(r.lastCamera,camera);
    r.angle+=.05;r.completedFrame=null;r.draw();
    const b=r.partFrames.get(key);
    assert(b.left>=area.left-1e-6&&b.right<=area.right+1e-6&&b.top>=area.top-1e-6&&b.bottom<=area.bottom+1e-6,'back in view');
  }finally{delete globalThis.window;}
});
