import test from 'node:test';
import assert from 'node:assert/strict';
import {GarageRenderer} from '../garage/render.js';

// A hand-run animation frame queue: the test decides when the next frame happens.
let queue=[],now=0;
globalThis.document={hidden:false};
globalThis.requestAnimationFrame=callback=>{queue.push(callback);return queue.length;};
function step(ms=16){now+=ms;const run=queue;queue=[];for(const callback of run)callback(now);}
function renderer(){
  const r=Object.create(GarageRenderer.prototype);
  Object.assign(r,{angle:0,drawn:0,draw(){this.drawn++;}});
  return r;
}

test('an idle garage asks for no frames',()=>{
  queue=[];
  const r=renderer();
  r.spin=false;r.mechanismPlaying=false;r.drag=null;
  assert.equal(queue.length,0);
  r.wake();
  assert.equal(queue.length,0);
});

test('Rotate runs the loop and stopping it lets the loop rest',()=>{
  queue=[];
  const r=renderer();
  r.spin=true;
  assert.equal(queue.length,1);
  step();step();step();
  assert.ok(r.angle>0,'the view turns');
  assert.equal(r.drawn,3);
  r.spin=false;
  step();
  assert.equal(queue.length,0,'no frame is requested once nothing moves');
});

test('the loop rests while the canvas is off screen and resumes without a jump',()=>{
  queue=[];
  const r=renderer();
  r.spin=true;step();step();
  const drawn=r.drawn,angle=r.angle;
  r.offscreen=true;
  step(16);
  assert.equal(queue.length,0,'off screen, no further frames');
  assert.equal(r.drawn,drawn);
  now+=5000;
  r.offscreen=false;r.wake();
  step(16);
  assert.equal(r.angle,angle,'the first frame back has no time step');
  step(16);
  assert.ok(r.angle>angle&&r.angle-angle<.01,'then it turns at the normal rate');
});

test('a hidden tab rests the loop',()=>{
  queue=[];
  const r=renderer();
  r.mechanismPlaying=true;
  document.hidden=true;
  step();
  assert.equal(queue.length,0);
  document.hidden=false;r.wake();
  assert.equal(queue.length,1);
  r.mechanismPlaying=false;step();
});

test('dragging pauses Rotate and Play motion, and releasing the part resumes them',()=>{
  queue=[];
  const r=renderer();
  r.spin=true;
  r.drag={move:true};
  step();
  assert.equal(queue.length,0,'nothing animates while a part is carried');
  r.drag=null;
  assert.equal(queue.length,1,'ending the drag wakes the loop');
  r.spin=false;step();
});

test('an exploded view travels to its end and then stops asking for frames',()=>{
  queue=[];
  const r=renderer();
  r.onPositionsChange=()=>{r.settled=true;};
  r.motion={from:0,to:1,start:now,duration:50};
  for(let i=0;i<6;i++)step(16);
  assert.equal(r.progress,1);
  assert.ok(r.settled);
  assert.equal(queue.length,0);
});
