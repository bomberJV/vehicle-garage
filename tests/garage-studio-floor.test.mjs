import assert from 'node:assert/strict';
import test from 'node:test';
import {GarageRenderer,cameraBasis} from '../garage/render.js';
import {sanitizeBuild} from '../garage/model.js';
import {floorVisibility,FLOOR_FADE} from '../garage/studio-floor.js';

globalThis.window ??= {devicePixelRatio: 1};

// A 2D context that records each stroked path and each fill with the alpha it was drawn at.
function recorder(){
  const log={strokes:[],fills:[]};let path=[];
  const ctx={globalAlpha:1,save(){},restore(){},translate(){},scale(){},transform(){},setTransform(){},clearRect(){},fillRect(){},fillText(){},
    beginPath(){path=[];},moveTo(x,y){path.push([x,y]);},lineTo(x,y){path.push([x,y]);},arc(){},
    stroke(){log.strokes.push({points:path,alpha:this.globalAlpha});},
    fill(){log.fills.push({alpha:this.globalAlpha});},
    createRadialGradient:()=>({addColorStop(){}})};
  return {ctx,log};
}
function renderer(vehicle){
  const rect={width:520,height:400,left:0,top:0};
  const canvas={width:520,height:400,clientWidth:520,dataset:{},getBoundingClientRect:()=>rect,focus(){},setPointerCapture(){},addEventListener(){}};
  const r=Object.assign(Object.create(GarageRenderer.prototype),{build:sanitizeBuild({vehicle}),canvas,ctx:recorder().ctx,inspection:{},
    angle:-.58,elevation:.24,zoom:1,partPositions:new Map(),depthRender(){},reducedMotion:{matches:true}});
  r.setInspection({assembly:null});
  return r;
}
// The floor as one frame draws it: settled, or on the orbit path used while the camera moves.
function drawFloor(r,camera,orbit=false){
  const {ctx,log}=recorder();
  Object.assign(r,camera,{ctx,interacting:false});
  if(orbit){const gl={isContextLost:()=>false};Object.assign(r,{gl,checkedDepthContext:gl,depthBufferBits:24,interacting:true});}
  r.draw();
  assert.equal(Boolean(r.orbitTransform),orbit,'drawn on the intended path');
  assert.equal(ctx.globalAlpha,1,'the frame leaves the context opaque');
  r.gl=null;r.interacting=false;
  return {...log,project:r.project};
}

test('the floor is drawn in full at every preset view and not at all from eye level down', () => {
  for (const angle of [-.86, -.58, 0, 1.9, Math.PI]) {
    const at = elevation => floorVisibility(cameraBasis('g500', null, angle, elevation).near);
    // Side, studio hero, front, hero, rear, sea, assembly openings, planes, top and the highest orbit.
    for (const e of [.12, .155, .18, .24, .25, .36, .37, .46, .49, 1.28, 1.48]) assert.equal(at(e), 1, `elevation ${e}`);
    for (const e of [0, -.01, -.1, -.4, -.6, -.92]) assert.equal(at(e), 0, `elevation ${e}`);
    let last = 0;
    for (let e = .005; Math.sin(e) < FLOOR_FADE; e += .005) {
      const v = at(e);
      assert.ok(v > last && v < 1, `fades in smoothly at ${e}`);
      last = v;
    }
  }
});

test('the grid and contact shadow fade toward eye level, vanish from below, and match on the orbit path', () => {
  // A generic shadow, the studio footprint shadow, and a non-car exhibit.
  for (const [vehicle, shadows] of [['g500', 1], ['sl550', 5], ['bmws1000rr', 1]]) {
    const r = renderer(vehicle);
    for (const [angle, elevation, zoom] of [[-.58, .24, 1], [0, .12, 1], [-.58, .05, 2.2], [2.3, .02, .6], [-.58, 0, 1], [-.58, -.4, 1], [2.3, -.92, .6]]) {
      const camera = {angle, elevation, zoom}, label = `${vehicle} at ${elevation}`;
      const expected = floorVisibility(cameraBasis(vehicle, null, angle, elevation).near);
      const settled = drawFloor(r, camera), orbit = drawFloor(r, camera, true);
      for (const frame of [settled, orbit]) {
        if (expected === 0) {
          assert.equal(frame.strokes.length, 0, `${label}: no grid from below`);
          assert.equal(frame.fills.length, 0, `${label}: no shadow from below`);
          continue;
        }
        assert.equal(frame.strokes.length, 34, label);
        assert.equal(frame.fills.length, shadows, label);
        for (const mark of [...frame.strokes, ...frame.fills]) assert.equal(mark.alpha, expected, label);
        // Every line stays inside the outline of the 16 m floor it belongs to: nothing streaks.
        const floor = r.meshCache.groundZ || 0;
        const corners = [[-8, -8], [8, -8], [8, 8], [-8, 8]].map(([x, y]) => frame.project([x, y, floor]));
        const xs = corners.map(p => p.x), ys = corners.map(p => p.y);
        for (const {points} of frame.strokes) for (const [x, y] of points) {
          assert.ok(Number.isFinite(x) && Number.isFinite(y), label);
          assert.ok(x >= Math.min(...xs) - 1e-6 && x <= Math.max(...xs) + 1e-6 && y >= Math.min(...ys) - 1e-6 && y <= Math.max(...ys) + 1e-6, label);
        }
      }
      // Letting go of the orbit must not move or re-weight a single line.
      assert.equal(orbit.strokes.length, settled.strokes.length, label);
      settled.strokes.forEach((line, i) => line.points.forEach(([x, y], k) => {
        const [ox, oy] = orbit.strokes[i].points[k];
        assert.ok(Math.abs(x - ox) < 1e-6 && Math.abs(y - oy) < 1e-6, `${label}: line ${i}`);
      }));
    }
  }
});
