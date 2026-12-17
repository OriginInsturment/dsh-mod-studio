import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {scores,defaultsFor,groupScope} from '../src/shell/group-progress.mjs'
import {linkedPlan} from '../src/shell/studio-plans.mjs'
test('B3 manual reports do not pass layers, conflict suspends both and group changes retain history',async()=>{
 const {host,project}=await workflowFixture('base',true)
 const file='Scripts/Gear.cs'
 await writeFile(join(project,file),'namespace ExampleMod; public class Gear {public void Restore() {} }')
 const call=async(action,args={})=>(await host.dispatch(action,{projectRoot:project,...args})).body
 const state=await call('mechanism-library-read')
 state.library.groups=[{id:'g',name:'器具体系',commonRule:'一半',cascade:true},{id:'h',parentId:'g',name:'长剑'}]
 state.library.items.push({id:'i',kind:'规则',name:'返还',text:'返还',groupIds:['h'],sources:[],rules:[{id:'m',name:'规则',text:'返还',test:'偶数',state:'已实现',result:'未验证',file,method:'Restore'}]})
 const save=(s,params={})=>call('mechanism-library-save',{revision:s.revision,library:s.library,...params})
 const one=await save(state)
 assert.ok(one.ok,JSON.stringify(one.error))
 const evidenceKey=one.library.items[0].rules[0].evidenceKey
 const two=await save(one,{verification:{itemId:'i',ruleId:'m',operationId:'test-manual',evidenceKey,result:'游戏验证通过',note:'模拟手工填写'}})
 assert.ok(two.ok,JSON.stringify(two.error))
 const rounds=await call('b2-round-list')
 const summary=scores(rounds.items,rounds.history)
 assert.equal(summary.manual,1)
 assert.equal(summary.verified,0)
 const all=[1,2,3,4,5].map(layer=>({itemId:'i',ruleId:'m',layer,evidenceKey,outcome:'通过'}))
 assert.equal(scores(rounds.items,all).verified,1)
 all[4].outcome='失败'
 const conflict=scores(rounds.items,all)
 assert.deepEqual([conflict.conflict,conflict.manual,conflict.verified],[1,0,0])
 two.library.groups[0].commonRule='全额'
 const changed=await save(two)
 assert.equal(changed.groupHistory[0].before.commonRule,'一半')
 assert.equal(changed.library.items[0].rules[0].result,'待重验')
 assert.equal(scores(changed.library.items,[]).implemented,0)
 const synced=await save(changed,{confirmImplementation:{itemId:'i',ruleId:'m'}})
 assert.equal(scores(synced.library.items,[]).implemented,1)
 assert.equal((await save(two)).ok,false)
 synced.library.types=[{id:'f',name:'器具',fields:[{id:'cost',name:'消耗',kind:'数字',max:5}]}]
 synced.library.items[0].kind='f'
 synced.library.items[0].values={cost:4}
 const before=await save(synced,{confirmImplementation:{itemId:'i',ruleId:'m'}})
 const rule=before.library.items[0].rules[0]
 const withProof=await save(before,{verification:{itemId:'i',ruleId:'m',operationId:'max-check',evidenceKey:rule.evidenceKey,result:'游戏验证通过',note:'模拟已确认'}})
 withProof.library.types[0].fields[0].max=3
 const after=await save(withProof)
 assert.ok(after.library.items[0].fieldIssue)
 assert.equal(after.library.items[0].rules[0].result,'待重验')
 after.library.groups[0].directory='Scripts/../escape'
 assert.equal((await save(after)).ok,false)
})
test('B3 scope includes unrelated peers, never grants writes via shared membership or external dependencies',()=>{
 const groups=[{id:'g',directory:'Scripts/Gear'},{id:'h',parentId:'g',namespace:'Mod.Gear'},{id:'ext'}]
 const items=['h','g','ext','ext'].map((key,i)=>({id:String(i),primaryGroupId:key,groupIds:i===2?[key,'g']:[key],rules:[]}))
 const lib={groups,items,edges:[{from:'0',to:'3',kind:'依赖'}]}
 assert.equal(defaultsFor(groups,'h').directory,'Scripts/Gear')
 assert.equal(defaultsFor(groups,'h').namespace,'Mod.Gear')
 assert.equal(groupScope(lib,'g').length,3)
 assert.equal(groupScope(lib,'g',true).length,2)
 const {stages}=linkedPlan(lib,{groupId:'g'})
 assert.deepEqual(stages.filter(t=>t.readonly).map(t=>t.x.id),['3','2'])
 assert.deepEqual(stages.filter(t=>!t.readonly).map(t=>t.x.id),['0','1'])
})

test('B3 hidden, disabled, design-only and missing input never enter plan materials',async()=>{
 const {plannedFields}=await import('../src/shell/group-progress.mjs')
 const item={id:'A',kind:'type',values:{v:'off',private:'omit-me'}}
 const type={id:'type',fields:[{id:'v',kind:'文本',name:'开关'},{id:'private',kind:'文本',name:'隐藏',conditionId:'v',conditionValue:'on'}]}
 const fields=()=>plannedFields({items:[item],types:[type]},item)
 assert.deepEqual(fields().values,['开关 · off'])
 delete item.values.v
 assert.ok(fields().error)
 type.fields[0].required=true
 assert.ok(fields().error)
 item.values.v='on'
 type.disabled=true
 assert.ok(fields().error)
 type.disabled=false;type.generation={mode:'仅设计'}
 assert.ok(fields().error)
})
