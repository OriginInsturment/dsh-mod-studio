import test from 'node:test'
import assert from 'node:assert/strict'
import {orbDetail} from '../src/shell/orbs.mjs'
test('independent focus modifiers and explicit channels for a non-random orb',()=>{
 const d=orbDetail({design:{details:{passive:{focus:true},evoke:{focus:false},channels:['Torch','Beacon']}},files:[{path:'A.cs',text:'public override bool IncludeInRandomPool => false;'}]})
 assert.deepEqual([d.passive.focus,d.evoke.focus],[true,false]);assert.equal(d.randomPool,false)
 assert.equal(d.channels.length,2);assert.equal(orbDetail({}).passive.focus,null)
 assert.equal(orbDetail({files:[{path:'X.cs',text:'// IncludeInRandomPool => false;'}]}).randomPool,null)
})
