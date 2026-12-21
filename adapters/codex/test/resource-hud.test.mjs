import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {checkedResource,defaultHud,nightResource} from '../src/shell/resource-model.mjs'
import {resourceCode} from '../src/resource-code.mjs'
import {hudBuilder} from '../src/resource-hud.mjs'

test('legacy t10 resources and explicit off preserve exact digests and old identifiers',()=>{
 for(const [lib,prefix,digest] of [
  ['base','Base','993eca5f6f7ba85d72034ec4ad54d7620ad32d4cecfe6dc683ffe26d661369da'],
  ['ritsu','Ritsu','31893c50e308722dd78ca76e9437911266c6a1ae01ffa6050194d369590ec4a9']
 ]){
  const spec={...nightResource({namespace:'Examples.'+prefix},lib==='ritsu'),name:prefix+'ManaDial'}
  const old=resourceCode(spec,lib)
  assert.equal(createHash('sha256').update(old).digest('hex'),digest)
  assert.equal(resourceCode({...spec,hud:{...defaultHud(),mode:'off'}},lib),old)
  assert.doesNotMatch(old,/Godot|ResourceHud|SwitchAction/)
  const prior={...spec,namespace:'Demo.BuildResourceHud',name:'MountResourceHud'}
  assert.equal(resourceCode(prior,lib),resourceCode({...prior,hud:{...defaultHud(),mode:'off'}},lib))
  assert.throws(()=>resourceCode({...prior,hud:defaultHud()},lib),/内部成员/)
  assert.ok(resourceCode({...prior,name:'Meter',hud:defaultHud()},lib))
 }
})
test('bounded integer HUD layout rejects extra fields and emits names only as escaped labels',()=>{
 const spec=nightResource()
 for(const patch of [{mode:'client'},{anchor:'center'},{width:179},{width:361},{scale:74},{scale:151},{x:-1},{x:801},{y:-451},{y:451},{y:'0f;Run();'},{extra:true}]){
  assert.throws(()=>checkedResource({...spec,hud:{...defaultHud(),...patch}}))
 }
 assert.throws(()=>checkedResource({...spec,hud:null}))
 const hud={...defaultHud(),anchor:'right',y:'-450',width:180,scale:75}
 const attack='"; Fake(); // 🌈'
 const src=hudBuilder({...spec,title:attack,slots:[{...spec.slots[0],label:attack}],hud})
 assert.doesNotMatch(src,/Fake|Pressed/)
 assert.match(src,/area\.X - w - 28f/)
 assert.match(src,/\\u0022\\u003b/)
 assert.match(src,/\\ud83c\\udf08/)
})
test('display-only panels omit custom actions, interactive panels require the original owner, phase and turn',()=>{
 const spec=nightResource()
 for(const lib of ['base','ritsu']){
  const display=resourceCode({...spec,hud:defaultHud()},lib)
  assert.match(display,/MountResourceHud/)
  assert.doesNotMatch(display,/RequestEnqueue|INetAction|button\.Pressed/)
  const src=resourceCode({...spec,hud:{...defaultHud(),mode:'switch'}},lib)
  assert.match(src,/ActionQueueSynchronizer.RequestEnqueue/)
  assert.match(src,/CombatPlayPhaseOnly/)
  assert.match(src,/IsCurrentLiveCombat\(_combatId\)/)
  assert.match(src,/TurnNumber != _turn/)
  assert.match(src,/ReferenceEquals\(_source, relic\)/)
  assert.match(src,/NetGameType.Singleplayer/)
  assert.match(src,/IsCurrent\(room\)/)
  assert.match(src,/hand\.ActiveHolders/)
  assert.match(src,/AfterCombatEnd[\s\S]+ReleaseResourceHud\(\)/)
  assert.match(src,/DeepCloneFields\(\);\s+_resourceHud = null;/)
 }
})
