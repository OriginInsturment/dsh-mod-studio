import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {defaultScene,runFlow,step,checkedFlow,flowCase,describeFlow,freshFlow,checkedScene} from '../src/shell/flow-model.mjs'
import {flowCode} from '../src/shell/flow-code.mjs'
import {flowReplacement} from '../src/flow-write.mjs'
import {workflowFixture} from './fixtures.mjs'
const rule=(...steps)=>({version:1,trigger:'play',steps})
const status=(action,power='WeakPower',recipient='self',amount=0)=>step(action,amount,{power,recipient})
const run=(flow,scene={})=>runFlow(flow,{...defaultScene(),...scene})
test('applied vulnerable changes next attack, direct reduction and removal are distinct',()=>{
 const flow=freshFlow(6)
 const r=run(flow)
 assert.equal(r.state.enemyHp,24)
 assert.equal(r.state.levels['enemy:VulnerablePower'],1)
 assert.equal(r.trace[0].state.levels['enemy:VulnerablePower'],2)
 const f=rule(...flow.steps,status('removePower','VulnerablePower','enemy'),step('attack',6))
 assert.equal(run(f).state.enemyHp,18)
 const code=flowCode(f)
 assert.match(code,/Apply<global::MegaCrit.Sts2.Core.Models.Powers.VulnerablePower>/)
 assert.match(code,/ModifyAmount\(choiceContext, currentPower, -global::System.Math.Min/)
 assert.match(code,/Remove\(currentPower\)/)
})
test('duration skips the first tick of a fresh player debuff; direct layer reduction does not consume the marker',()=>{
 const tick=status('tickPower')
 const f=rule(status('applyPower','WeakPower','self',3),status('reducePower','WeakPower','self',1),tick,tick)
 const r=run(f)
 assert.equal(r.state.levels['self:WeakPower'],1)
 assert.match(r.trace[2].events[0],/跳过/)
 assert.match(flowCode(f),/TickDownDuration\(currentPower\)/)
 assert.equal(run(rule(tick),{initialPowers:{'self:WeakPower':2},skipTicks:{'self:WeakPower':true}}).state.levels['self:WeakPower'],2)
})
test('player strength, dexterity and enemy vulnerability or dead targets affect subsequent commands only',()=>{
 const f=rule(status('applyPower','StrengthPower','self',2),status('applyPower','DexterityPower','self',3),step('attack',6),step('block',5))
 const r=run(f)
 assert.equal(r.state.enemyHp,25)
 assert.equal(r.state.block,8)
 const killed=run(rule(step('attack',10),status('applyPower','PoisonPower','enemy',3)),{enemyHp:1})
 assert.equal(killed.state.levels['enemy:PoisonPower'],0)
 const recorded=flowCase(f,defaultScene(),'a','状态')
 assert.match(recorded.expected,/自身 · 力量 2/)
})
test('untrusted type names, unsupported actions and targets cannot reach code',()=>{
 for(const power of ['Other','System.Test','X..Y','A.class','<x>','MegaCrit.Sts2.Core.Models.Powers.Other','Demo.X>();Execute()','__proto__','A\n.B'])assert.throws(()=>flowCode(rule(status('removePower',power))))
 assert.throws(()=>checkedFlow({...freshFlow(6),trigger:'turn'}))
 assert.throws(()=>checkedScene({...defaultScene(),initialPowers:{'self:PoisonPower':-1}}))
 assert.throws(()=>checkedFlow(rule(status('removePower','PoisonPower','enemy',2))))
 assert.throws(()=>checkedFlow(rule(status('applyPower','PoisonPower','bad',1))))
})
test('a project power reference is revalidated on preview/apply and undo still works after the dependency changes',async()=>{
 const f=await workflowFixture('base',true)
 const call=async(action,args={})=>(await f.host.dispatch(action,{projectRoot:f.project,...args})).body
 const file='Scripts/Frost.cs',dest=join(f.project,file),power=join(f.project,'Scripts/IcePower.cs')
 const before='namespace ExampleMod; public class Frost : CardModel { public Frost() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {} }'
 const counter='namespace Demo.player; public sealed class IcePower : PowerModel { public override PowerType Type => PowerType.Buff; public override PowerStackType StackType => PowerStackType.Counter; }'
 await writeFile(dest,before);await writeFile(power,counter)
 const flow=rule(status('applyPower','Demo.player.IcePower','enemy',2))
 const relic=await flowReplacement('class A : RelicModel { public override async Task AfterPlayerTurnStart(PlayerChoiceContext ctx, Player who) { await Old(); } }',{...rule(status('applyPower','Demo.player.IcePower','self',2)),trigger:'turn'})
 assert.match(relic.body,/global::Demo\.player\.IcePower/)
 const {library,revision,catalog}=await call('mechanism-library-read')
 assert.equal(catalog[0].type,'Demo.player.IcePower')
 library.items.push({id:'i',kind:'规则',name:'冻伤',text:'',groupIds:[],sources:[],rules:[{id:'r',name:'施加冻伤',text:describeFlow(flow),test:'检查',state:'未实现',result:'未验证',file,method:'OnPlay',flow,flowScene:defaultScene()}]})
 const saved=await call('mechanism-library-save',{library,revision})
 assert.ok(saved.ok,JSON.stringify(saved.error))
 const send=async(operation,token)=>call('source-ops-flow',{modId:'ExampleMod',path:file,itemId:'i',ruleId:'r',libraryRevision:(await call('mechanism-library-read')).revision,operation,token,confirm:!!token,allowInsert:true})
 const plan=await send('preview')
 assert.ok(plan.ok,JSON.stringify(plan.error))
 assert.equal(plan.insert,true)
 await writeFile(power,counter.replace('.Counter','.Single'))
 assert.equal((await send('apply',plan.token)).ok,false)
 assert.equal((await send('preview')).ok,false)
 assert.equal(await readFile(dest,'utf8'),before)
 await writeFile(power,counter)
 assert.ok((await send('apply',(await send('preview')).token)).ok)
 assert.match(await readFile(dest,'utf8'),/Apply<global::Demo\.player\.IcePower>/)
 await writeFile(power,counter.replace('.Counter','.Single'))
 const undo=await send('undo-preview')
 assert.ok(undo.ok,JSON.stringify(undo.error))
 assert.ok((await send('undo',undo.token)).ok)
 assert.equal(await readFile(dest,'utf8'),before)
})

test('project debuffs skip first duration tick, use exact model IDs and omit conflicting legacy trial fields',()=>{
 const type='Frost.TimerPower'
 const flow=rule(status('applyPower',type,'self',2),status('tickPower',type))
 const catalog=[{type,powerType:'Debuff'}]
 const r=runFlow(flow,defaultScene(),catalog)
 assert.equal(r.state.levels['self:'+type],2)
 assert.equal(r.state.skip.size,0)
 assert.match(flowCode(flow),/GetPower\(global::MegaCrit.Sts2.Core.Models.ModelDb.Power<global::Frost.TimerPower>\(\).Id\)/)
 const c=flowCase(rule(status('tickPower')),{...defaultScene(),initialPowers:{'self:WeakPower':2}},'case','及时')
 assert.ok(c.input.includes('自身 · 虚弱 2'))
 assert.ok(!c.input.includes('攻击者虚弱'))
 assert.equal(run(rule(status('applyPower','StrengthPower','self',1),step('attack',1)),{strength:9999}).state.enemyHp,0)
})

test('changing a referenced status invalidates prior verification; incompatible type blocks re-verification',async()=>{
 const f=await workflowFixture('base',true)
 const call=async(action,args={})=>(await f.host.dispatch('mechanism-library-'+action,{projectRoot:f.project,...args})).body
 const file='Scripts/Shield.cs',power=join(f.project,'Scripts/MarkPower.cs')
 const raw='namespace ExampleMod; public sealed class MarkPower : PowerModel { public override PowerType Type => PowerType.Buff; public override PowerStackType StackType => PowerStackType.Counter; }'
 await writeFile(power,raw)
 await writeFile(join(f.project,file),'namespace ExampleMod; class Shield : CardModel { protected override async Task OnPlay(PlayerChoiceContext ctx, CardPlay play){ await Example(); } }')
 const flow=rule(status('applyPower','ExampleMod.MarkPower','self',1))
 const {library,revision}=await call('read')
 library.items.push({id:'i',name:'叠层',kind:'规则',text:'',groupIds:[],sources:[],rules:[{id:'r',name:'应用',text:describeFlow(flow),test:'检查层数',state:'已实现',file,method:'OnPlay',flow,flowScene:defaultScene()}]})
 const a=await call('save',{library,revision})
 const verify=(x,id)=>call('save',{revision:x.revision,verification:{itemId:'i',ruleId:'r',operationId:id,evidenceKey:x.library.items[0].rules[0].evidenceKey,result:'静态检查通过',note:id}})
 assert.equal((await verify(a,'one')).library.items[0].rules[0].result,'静态检查通过')
 await writeFile(power,raw.replace('.Buff','.Debuff'))
 const b=await call('read')
 assert.equal(b.library.items[0].rules[0].result,'待重验')
 assert.equal(b.library.items[0].rules[0].invalidBinding,false)
 await writeFile(power,raw.replace('.Counter','.Single'))
 const c=await call('read')
 assert.ok(c.library.items[0].rules[0].invalidBinding)
 assert.equal((await verify(c,'two')).ok,false)
})
