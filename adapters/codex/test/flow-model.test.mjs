import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {step,checkedFlow,describeFlow,runFlow,defaultScene,freshFlow} from '../src/shell/flow-model.mjs'
import {workflowFixture} from './fixtures.mjs'
const run=(steps,scene={})=>runFlow({version:1,trigger:'play',steps},{...defaultScene(),...scene})
test('steps carry a local counter and snapshot each amount once, damage consumes enemy block per hit',()=>{
 const p=runFlow(freshFlow(),defaultScene())
 assert.equal(p.state.enemyHp,19)
 assert.equal(p.state.counter,5)
 const x=run([step('block',2,{basis:'block',repeat:2})],{block:3})
 assert.equal(x.state.block,13)
 assert.equal(x.state.counter,0)
 assert.equal(run([step('attack',9,{repeat:4}),step('energy',1)],{enemyHp:1,lastEnemy:false}).state.energy,4)
})
test('conditions and choices can skip or stop; the simulation limits hand size and does not reshuffle',()=>{
 const next=step('energy',2)
 const a=run([step('discard',0,{repeat:3,otherwise:'stop'}),next],{hand:1})
 assert.equal(a.stopped,true)
 assert.equal(a.state.energy,3)
 assert.ok(a.trace[1].skipped)
 assert.equal(run([step('exhaust'),next],{hand:0}).state.energy,5)
 assert.equal(run([step('draw',4)],{hand:9}).state.hand,10)
 assert.equal(run([step('draw',5)],{deck:1}).state.hand,4)
 assert.equal(run([step('heal',5,{condition:'half'}),step('store',1,{basis:'missing'})]).state.counter,16)
 assert.equal(run([step('attack',6,{condition:'targetAlive',otherwise:'stop'}),next],{enemyHp:0}).state.energy,3)
})
test('reject malformed stages, unsupported targets or triggers, strings and bounds without executing text',()=>{
 const flow=freshFlow()
 for(const patch of [{trigger:'end'},{version:2},{trigger:'__proto__'},{steps:[]},{steps:[step('store')]},{steps:Array(17).fill(step())}]){
  assert.throws(()=>checkedFlow({...flow,...patch}))
 }
 for(const patch of [{action:'constructor'},{basis:'toString'},{repeat:11},{repeat:'1);X('},{amount:-1},{amount:100},{otherwise:'return'},{threshold:0},{condition:[]},{extra:1}]){
  assert.throws(()=>checkedFlow({...flow,steps:[{...step(),...patch}]}))
 }
 assert.throws(()=>checkedFlow({...freshFlow(1),trigger:'end'}))
 assert.throws(()=>run([step()],{hp:99}))
})
test('saving a flow preserves ordinary rules, rejects mismatched summaries and stale writes, invalidates evidence',async()=>{
 const {host,project}=await workflowFixture('base',true)
 const file='Scripts/Shield.cs'
 await writeFile(join(project,file),'namespace ExampleMod; public class Shield { public void OnPlay() {} }')
 const act=async(action,args={})=>(await host.dispatch('mechanism-library-'+action,{projectRoot:project,...args})).body
 const {library,revision}=await act('read')
 const flow=freshFlow()
 const rule={id:'rule',name:'反击',file,method:'OnPlay',state:'已实现',result:'未验证',flow,flowScene:defaultScene(),text:describeFlow(flow),test:'检查格挡'}
 library.items.push({id:'i',name:'护盾',kind:'规则',text:'测试',groupIds:[],sources:[],rules:[rule,{id:'normal',name:'普通',text:'原细则',test:'保留'}]})
 const save=(library,revision)=>act('save',{library,revision})
 const saved=await save(library,revision)
 assert.ok(saved.ok,JSON.stringify(saved.error))
 const checked=await act('save',{revision:saved.revision,verification:{itemId:'i',ruleId:'rule',evidenceKey:saved.library.items[0].rules[0].evidenceKey,operationId:'verify',result:'静态检查通过',note:'测试证据'}})
 assert.ok(checked.ok,JSON.stringify(checked.error))
 rule.flow.steps[0].amount=8
 assert.equal((await save(library,checked.revision)).ok,false)
 rule.text=describeFlow(rule.flow)
 assert.equal((await save(library,revision)).ok,false)
 const updated=await save(library,checked.revision)
 assert.equal(updated.library.items[0].rules[1].text,'原细则')
 assert.equal(updated.library.items[0].rules[0].syncRequired,true)
 assert.equal(updated.library.items[0].rules[0].result,'待重验')
 assert.equal((await act('read')).library.items[0].rules[0].flow.steps[0].amount,8)
 assert.equal(await readFile(join(project,file),'utf8'),'namespace ExampleMod; public class Shield { public void OnPlay() {} }')
})

test('last primary enemy gates block, draw, energy and selection but permits player healing',()=>{
 const steps=[step('attack',5),step('energy',4),step('draw',4),step('block',2),step('exhaust',0,{otherwise:'stop'}),step('heal',3)]
 const finish=run(steps,{enemyHp:1,enemyBlock:0})
 assert.ok(finish.ending&&finish.stopped)
 assert.deepEqual([finish.state.energy,finish.state.hand,finish.state.block,finish.state.hp],[3,3,0,20])
 const more=run(steps,{enemyHp:1,enemyBlock:0,lastEnemy:false})
 assert.deepEqual([more.state.energy,more.state.hand,more.state.block,more.state.hp],[7,6,2,23])
 steps[4].otherwise='skip'
 assert.equal(run(steps,{enemyHp:1,enemyBlock:0}).state.hp,23)
})


test('acceptance snapshot preserves its input and expected result without setting a verification outcome',async()=>{
 const {flowCase}=await import('../src/shell/flow-model.mjs')
 const {casesIssue}=await import('../src/shell/verification-cases.mjs')
 const f=freshFlow(),scene=defaultScene()
 const testCase=flowCase(f,scene,'a','试算 1')
 assert.equal(casesIssue([testCase]),'')
 assert.equal(testCase.result,undefined)
 assert.match(testCase.expected,/敌人生命 19/)
 f.steps[0].amount=9
 assert.match(testCase.steps,/格挡 5/)
 assert.equal(casesIssue([flowCase({...f,steps:Array(16).fill(step('attack',99,{repeat:10,condition:'counter',threshold:99,otherwise:'stop',basis:'missing'}))},scene,'a','边界')]),'')
})
