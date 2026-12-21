import test from 'node:test'
import assert from 'node:assert/strict'
import {flowCode,resourcePlayGate} from '../src/shell/flow-code.mjs'
import {checkedFlow,defaultScene,describeFlow,runFlow,step} from '../src/shell/flow-model.mjs'
import {checkRefs,resourceRefs} from '../src/shell/flow-status.mjs'
import {replayFlow,replayCase} from '../src/shell/flow-replay.mjs'
import {nightResource} from '../src/shell/resource-model.mjs'
import {renderFlowClass} from '../src/flow-class.mjs'
import {flowReplacement} from '../src/flow-write.mjs'

const resource='Demo.ManaDial'
const catalog=[{kind:'resource',file:'Scripts/Relics/ManaDial.cs',type:resource,spec:nightResource()}]
const play=(...steps)=>({version:1,trigger:'play',steps})
const gain=(amount,slot=-1)=>step('gainResource',amount,{resource,slot})
const spend=(amount,slot=-1)=>step('spendResource',amount,{resource,slot})
const change=slot=>step('switchResource',0,{resource,slot})
const card=(flow,library='base')=>renderFlowClass({library,name:'ManaGuard',namespace:'Demo',options:{cost:1,rarity:'Rare',cardType:'Skill'},flows:[flow]})

test('resource actions resolve saved definitions and cannot be used as status types or vice versa',()=>{
 const f=play(spend(3),gain(5,1),change(1))
 assert.deepEqual(resourceRefs(f),[resource])
 checkRefs(f,catalog)
 assert.match(describeFlow(f),/消耗资源 · Demo.ManaDial · 当前槽 3/)
 assert.match(describeFlow(f),/切换资源槽 · Demo.ManaDial · 第 2 槽/)
 assert.throws(()=>checkRefs(f,[{...catalog[0],invalid:true}]),/未找到资源/)
 assert.throws(()=>checkRefs(f,catalog,catalog[0].file),/其他类/)
 assert.throws(()=>checkRefs(f,[{type:resource,powerType:'Buff'}]),/未找到资源/)
 assert.throws(()=>checkRefs(play(step('applyPower',2,{power:resource,recipient:'self'})),catalog),/未找到可用的计数状态/)
 assert.throws(()=>runFlow(play(spend(1,3)),defaultScene(),catalog),/槽已失效/)
 for(const item of [change(-1),change(6),spend(0),gain(100),gain(3,1.5),gain(1,'0'),{...change(1),amount:2},{...gain(3),repeat:2},{...spend(3),basis:'block'},{...spend(3),resource:'Demo.Bad();'},{...gain(4),resource:'WeakPower'}]){
  assert.throws(()=>checkedFlow(play(item)))
 }
})

test('first own turn, explicit caps and active selection agree in trace and acceptance case',()=>{
 const f=play(gain(99,1),change(1),spend(3),spend(4,0),step('block',5))
 const r=runFlow(f,defaultScene(),catalog)
 assert.deepEqual(r.initialResources[resource].values,[4,0,0])
 assert.deepEqual(r.trace[0].state.resources[resource].values,[4,20,0])
 assert.deepEqual(r.state.resources[resource],{active:1,values:[0,17,0],turn:1,left:0})
 assert.equal(r.state.block,5)
 const acceptance=replayCase(f,defaultScene(),'1','切换',catalog,1)
 assert.match(acceptance.input,/魔力 4\/20/)
 assert.match(acceptance.expected,/神力 17\/20/)
 assert.match(acceptance.expected,/可切换 0 次/)
})

test('continuous triggers preserve resource balances, ending one trigger does not reset or refund it',()=>{
 const f=play(spend(2),step('block',6))
 const runs=replayFlow(f,defaultScene(),catalog,3).runs
 assert.deepEqual(runs.map(r=>r.state.resources[resource].values[0]),[2,0,0])
 assert.deepEqual(runs.map(r=>r.state.block),[6,12,12])
 assert.match(runs[2].trace[0].events[0],/不足/)
 assert.equal(runs[2].stopped,true)
 assert.equal(runs[2].trace[1].skipped,true)
 const c=replayCase(f,defaultScene(),'1','耗尽',catalog,3)
 assert.match(c.expected,/魔力 0\/20/)
 assert.match(c.expected,/提前终止/)
 const x=runFlow(play(spend(2),change(2),change(1),gain(3)),defaultScene(),catalog)
 assert.equal(x.stopped,true)
 assert.deepEqual(x.state.resources[resource].values,[2,0,0])
 assert.match(x.trace[2].events[0],/没有剩余/)
 assert.equal(x.trace[3].skipped,true)
})

test('only the unconditional first cost gates new cards, preserving the existing base restriction and guarding canonical models',async()=>{
 const f=play(spend(3),step('block',5))
 const gate=resourcePlayGate(f)
 assert.match(gate,/IsMutable && base.IsPlayable && Owner\?\.GetRelic<global::Demo.ManaDial>\(\)\?\.CanSpend\(-1, 3\) == true/)
 for(const library of ['base','ritsu']){
  const source=card(f,library)
  assert.ok(source.includes(gate))
  const result=await flowReplacement(source,f)
  assert.equal(result.after,source)
  await assert.rejects(flowReplacement(source,play(spend(2),step('block',5))),/IsPlayable/)
 }
 for(const g of [play(gain(2),spend(4)),play({...spend(1,0),condition:'noBlock'}),play(change(1))]){
  assert.equal(resourcePlayGate(g),'')
  assert.doesNotMatch(card(g),/IsPlayable/)
 }
})
test('generated commands target the correct player without assuming a resource relic is present',()=>{
 const f=play(spend(1),gain(2),change(1))
 const code=flowCode(f)
 assert.match(code,/if \(currentPower is null\) return;/)
 assert.match(code,/if \(!currentPower.TrySpend\(-1, 1\)\) return;/)
 assert.match(code,/currentPower.Gain\(-1, 2\);/)
 assert.match(code,/if \(!currentPower.TrySwitch\(1\)\) return;/)
 assert.match(code,/await global::System.Threading.Tasks.Task.CompletedTask;/)
 assert.match(flowCode({...f,trigger:'turn'}),/Owner.GetRelic<global::Demo.ManaDial>/)
 assert.match(flowCode({...f,trigger:'powerTurn'}),/flowPlayer.GetRelic<global::Demo.ManaDial>/)
 assert.equal(resourcePlayGate({...f,trigger:'turn'}),'')
})
