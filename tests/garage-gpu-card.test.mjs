import test from 'node:test';
import assert from 'node:assert/strict';
import {openDepthSurface,gpuDepthRender,gpuWorldRender} from '../garage/surface-materials.js';
import {shellTarget} from '../garage/shell-depth.js';
import {fullRows,setFullRows,setCardOn,fullDetail,cardOn,FULL_ROWS} from '../garage/gpu-detail.js';
import {drawG500EngineOilPart} from '../garage/g500-oil-circuits.js';
import {drawH4,h4Components} from '../garage/g500-halogen-bulbs.js';

// A WebGL stand-in that records what the garage asks of it.
const CONSTANTS={DEPTH_BITS:3414,LESS:513,TEXTURE_2D:3553,TEXTURE0:33984,TEXTURE1:33985,TEXTURE2:33986,RGBA:6408,UNSIGNED_BYTE:5121,
  DEPTH_COMPONENT:6402,DEPTH_COMPONENT24:33190,UNSIGNED_INT:5125,FRAMEBUFFER:36160,FRAMEBUFFER_COMPLETE:36053,COLOR_ATTACHMENT0:36064,
  DEPTH_ATTACHMENT:36096,LINK_STATUS:35714,VERTEX_SHADER:35633,FRAGMENT_SHADER:35632,HIGH_FLOAT:36338,FLOAT:5126,ARRAY_BUFFER:34962};
function recordingGl(Base=Object){
  const calls=[],attributes={position:0,color:1,shade:2};
  const gl=new Base();
  return new Proxy(gl,{get(target,name){
    if(name==='calls')return calls;
    if(name in CONSTANTS)return CONSTANTS[name];
    if(name==='getParameter')return which=>which===CONSTANTS.DEPTH_BITS?24:0;
    if(name==='isContextLost')return ()=>false;
    if(name==='getProgramParameter')return ()=>true;
    if(name==='getShaderPrecisionFormat')return ()=>({precision:23});
    if(name==='checkFramebufferStatus')return ()=>CONSTANTS.FRAMEBUFFER_COMPLETE;
    if(name==='getExtension')return ()=>null;
    if(name==='getAttribLocation')return (_,attribute)=>attributes[attribute]??3;
    if(name==='getUniformLocation')return (_,uniform)=>uniform;
    if(typeof name==='symbol'||name==='then')return undefined;
    return (...args)=>{calls.push([name,...args]);return {};};
  }});
}
function fakeDocument(contexts){
  globalThis.document={createElement:()=>({width:0,height:0,getContext:(type,options)=>{contexts.push([type,options]);return contexts.gl||null;}})};
}
const panel=(color,y,extra={})=>({part:color,color,points:[[-1,y,1],[1,y,1],[1,y,-1],[-1,y,-1]],...extra});
const project=([x,y,z])=>({x:40+x*24,y:40-z*24,depth:y});
function holder(gl){
  const r={gl,program:{},surface:{width:80,height:80},canvas:{dataset:{}},ctx:{drawImage(){}},faces:[],lightUniform:'lightMode',
    eyeFragmentUniform:'eyeF',viewUniform:'view',shadeAttribute:2,buffer:{},softwareRender(){throw new Error('processor drawing');}};
  return r;
}
const uploaded=gl=>gl.calls.filter(c=>c[0]==='bufferData').map(c=>Array.from(c[2]));

test('the garage opens its surface through studioCard when the module is there, and draws on the processor when it says no',()=>{
  const contexts=[];fakeDocument(contexts);
  try{
    globalThis.studioCard={context:()=>null};
    const holderNo={};
    assert.equal(openDepthSurface(holderNo),false);assert.equal(holderNo.gl,null);
    assert.deepEqual(contexts,[],'no WebGL 1 fallback behind the module\'s no');
    delete globalThis.studioCard;
    openDepthSurface({});assert.equal(contexts[0][0],'webgl','without the module the garage keeps its own WebGL 1 context');
  }finally{delete globalThis.studioCard;delete globalThis.document;}
});

test('the module is asked for depth, the garage\'s name and its callbacks',()=>{
  fakeDocument([]);
  try{
    let seen,hits=[];
    globalThis.studioCard={context:(canvas,options)=>{seen=options;return null;}};
    const lost=()=>hits.push('lost'),restored=()=>hits.push('restored');
    const target={};
    openDepthSurface(target,{smooth:false,lost,restored});
    assert.equal(seen.name,'garage');assert.equal(seen.smooth,false);assert.equal(seen.options.depth,true);
    // The callbacks speak only for the current surface; an earlier one's events are ignored.
    seen.lost();seen.restored();assert.deepEqual(hits,['lost','restored']);
    const stale=seen;target.surface={};stale.lost();assert.deepEqual(hits,['lost','restored']);
  }finally{delete globalThis.studioCard;delete globalThis.document;}
});

test('rows come from the switch list; a row needs the card',()=>{
  setFullRows('all');assert.deepEqual([...fullRows()].sort(),[...FULL_ROWS].sort());
  setCardOn(false);for(const row of FULL_ROWS)assert.equal(fullDetail(row),false,row+' off without the card');
  setCardOn(true);for(const row of FULL_ROWS)assert.equal(fullDetail(row),true,row);
  setFullRows(['pan','nonsense']);assert.deepEqual([...fullRows()],['pan']);assert.equal(fullDetail('bulbs'),false);
  setFullRows([]);setCardOn(false);assert.equal(cardOn(),false);
});

test('WebGL 2 shell textures use a sized 24-bit depth format; WebGL 1 keeps the unsized one',()=>{
  const two=class WebGL2{};globalThis.WebGL2RenderingContext=two;
  try{
    for(const [Base,expected] of [[two,CONSTANTS.DEPTH_COMPONENT24],[Object,CONSTANTS.DEPTH_COMPONENT]]){
      const gl=recordingGl(Base);
      gl.getExtension=()=>({});
      const r={gl,program:{}};
      const depth=gl.calls;
      const target=shellTarget(r,64,64);
      const sizes=gl.calls.filter(c=>c[0]==='texImage2D');
      if(Base===two){assert.ok(target);assert.equal(sizes.at(-1)[3],expected,'depth internal format');}
      else assert.equal(target,null,'the proxy has no WEBGL_depth_texture');
      assert.ok(depth);
    }
  }finally{delete globalThis.WebGL2RenderingContext;}
});

test('by default the frame is sent as before: 7 floats a vertex, no per-pixel lighting, no weave',()=>{
  setFullRows([]);setCardOn(true);
  const gl=recordingGl(),r=holder(gl);r.build={vehicle:'sl550'};
  r.faces=[panel('#c40000',0,{vertexColors:['#c40000','#c40000','#c40000','#c40000'],clearcoatNormals:[[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0]]})];
  gpuDepthRender(r,80,80,1,project);
  const [data]=uploaded(gl);assert.equal(data.length,6*7);
  assert.equal(gl.calls.some(c=>c[0]==='uniform1f'),false,'no light or weave uniform needed');
});

test('the light row sends each painted vertex\'s base color, normal and kind for the fragment shader',()=>{
  setFullRows(['light']);setCardOn(true);
  const gl=recordingGl(),r=holder(gl);r.build={vehicle:'g500'};
  r.faces=[panel('#c40000',0,{vertexColors:['#c40000','#c40000','#c40000','#c40000'],clearcoatNormals:[[0,-1,0],[0,-1,0],[0,-1,0],[0,-1,0]]})];
  gpuDepthRender(r,80,80,1,project);
  const [data]=uploaded(gl);assert.equal(data.length,6*11);
  assert.deepEqual(data.slice(7,11),[0,-1,0,1],'normal and the clear-coat kind');
  assert.ok(Math.abs(data[3]-196/255)<1e-6,'the base color, not a reflection');
  assert.ok(gl.calls.some(c=>c[0]==='uniform1f'&&c[1]==='lightMode'&&c[2]===1));
  assert.ok(gl.calls.some(c=>c[0]==='vertexAttribPointer'&&c[1]===2&&c[5]===44&&c[6]===28),'the shade stream');
  // Back to the default: the stream is disabled again and the frame is 7 floats a vertex.
  setFullRows([]);gpuDepthRender(r,80,80,1,project);
  assert.equal(uploaded(gl).at(-1).length,6*7);
  assert.ok(gl.calls.some(c=>c[0]==='uniform1f'&&c[1]==='lightMode'&&c[2]===0));
  assert.ok(gl.calls.some(c=>c[0]==='disableVertexAttribArray'&&c[1]===2));
  setCardOn(false);
});

test('the textile row gives the SL mesh its weave coordinates, wherever the sort cut it',()=>{
  setFullRows(['textile']);setCardOn(true);
  const gl=recordingGl(),r=holder(gl);r.build={vehicle:'sl550'};
  const uvs=[[-1,0],[1,0],[1,1],[-1,1]];
  r.faces=[panel('#3c3935',0,{opacity:.42,textile:{uvs}}),panel('#222222',-2)];
  gpuDepthRender(r,80,80,1,project);
  const [data]=uploaded(gl);
  const vertices=[];for(let i=0;i<data.length;i+=11)vertices.push(data.slice(i,i+11));
  const woven=vertices.filter(v=>v[10]===4);
  assert.equal(woven.length,6,'both triangles of the mesh');
  // The mesh's corners are (-1,1,-1,...) in x,z: u runs with x, v with z.
  const near=(a,b)=>Math.abs(a-b)<1e-6;
  const seen=new Set(woven.map(v=>v[7].toFixed(3)+','+v[8].toFixed(3)));
  assert.ok(seen.has('-1.000,0.000')||seen.has('-1.000,1.000'),[...seen].join(' '));
  assert.ok(woven.every(v=>near(v[9],0)));
  assert.equal(vertices.filter(v=>v[10]===0).length,6,'the other panel is not woven');
  assert.ok(gl.calls.some(c=>c[0]==='uniform1f'&&c[1]==='weaveOn'&&c[2]===1));
  assert.ok(gl.calls.some(c=>c[0]==='generateMipmap'),'the weave is mipmapped');
  setFullRows([]);setCardOn(false);
});

test('the orbit path streams the same weave coordinates with its glass',()=>{
  setFullRows(['textile']);setCardOn(true);
  const gl=recordingGl(),r=holder(gl);r.build={vehicle:'sl550'};
  r.faces=[panel('#3c3935',0,{opacity:.42,textile:{uvs:[[-1,0],[1,0],[1,1],[-1,1]]}}),panel('#aa0000',-2)];
  r.dragMotion=null;r.deferredSection=null;
  const transform={X:[24,0,0],X3:40,Y:[0,0,-24],Y3:40,N:[0,1,0]};
  gpuWorldRender(r,80,80,1,project,transform);
  const frame=uploaded(gl).at(-1);
  assert.equal(frame.length%11,0);
  assert.ok(frame.some((v,i)=>i%11===10&&v===4),'a vertex of kind textile');
  setFullRows([]);setCardOn(false);
});

test('the bulbs row restores the oil pump\'s sprockets and chain, and only then',()=>{
  const faces=row=>{
    setFullRows(row?['bulbs']:[]);setCardOn(true);
    let polygons=0;
    const r={polygon(){polygons++;},box(){polygons++;}};
    drawG500EngineOilPart(r,'oil-pump');
    setFullRows([]);setCardOn(false);
    return polygons;
  };
  const coarse=faces(false),full=faces(true);
  assert.ok(coarse>0&&full>coarse,'coarse '+coarse+' full '+full);
  assert.equal(faces(false),coarse,'the default is unchanged by a visit with the row');
});

test('the bulb drawing itself already holds its full counts: coarse is the only reduction',()=>{
  const tally=coarse=>{
    let polygons=0,rods=0;
    const r={polygon(){polygons++;},rod(){rods++;}};
    for(const key of h4Components)drawH4(r,(u,v,d)=>[u,v,d],key,coarse);
    return polygons+rods;
  };
  assert.ok(tally(false)>tally(true)*3,'full '+tally(false)+' against coarse '+tally(true));
});

import {GarageRenderer} from '../garage/render.js';
test('weak-card steps: smoothing off rebuilds the surface, half resolution halves it, and undoing a step restores it',()=>{
  const opened=[];
  const fake={gl:{isContextLost:()=>false},smooth:true,cardLevel:0,requestDraw(){this.drew=(this.drew||0)+1;},
    initDepthRenderer(smooth){opened.push(smooth);this.smooth=smooth;this.gl={isContextLost:()=>false};}};
  const step=level=>GarageRenderer.prototype.cardStep.call(fake,level);
  step(1);assert.deepEqual(opened,[false]);assert.equal(GarageRenderer.prototype.surfaceDensity.call(fake,1.5),1.5);
  step(2);assert.deepEqual(opened,[false],'half resolution keeps the context');
  assert.equal(GarageRenderer.prototype.surfaceDensity.call(fake,1.5),.75);
  step(1);assert.equal(GarageRenderer.prototype.surfaceDensity.call(fake,1.5),1.5);
  step(0);assert.deepEqual(opened,[false,true],'smoothing comes back with the first level');
  assert.equal(fake.completedFrame,null);
});
test('the canvas density is capped at 2 unless the density row is on the card',()=>{
  globalThis.window={devicePixelRatio:3};
  globalThis.studioCard={density:(w,h)=>3};
  try{
    const density=gl=>GarageRenderer.prototype.drawDensity.call({gl},800,500);
    setFullRows([]);setCardOn(true);assert.equal(density({}),2);
    setFullRows(['density']);assert.equal(density({}),3);
    assert.equal(density(null),2,'the processor drawing keeps the cap');
    setCardOn(false);assert.equal(density({}),2);
  }finally{delete globalThis.window;delete globalThis.studioCard;setFullRows([]);setCardOn(false);}
});
