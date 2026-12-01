import assert from 'node:assert/strict';
import test from 'node:test';
import {ON,LIVE,pages,switched} from '../tools/narration-switch.mjs';

test('every page follows the narration switch',()=>{
  const all=pages();
  assert.ok(all.length>=2);
  for(const [path,text] of all){
    assert.equal(switched(text),text,`${path} does not match ON=${ON}`);
    if(!ON)assert.equal(text.match(LIVE),null,path);
  }
});

test('turning narration off and on restores the same page',()=>{
  const tag='<script type="module" data-narration="garage" src="../shared/narration.js"></script>';
  const page=`<p>Text</p>${tag}\n`;
  const off=switched(page,false);
  assert.ok(!off.includes(`</p>${tag}`));
  assert.equal(switched(off,false),off);
  assert.equal(switched(off,true),page);
});
