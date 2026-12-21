import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {workflowFixture} from './fixtures.mjs'
import {step,chargeFlow,checkedFlow,describeFlow,freshFlow,runFlow,defaultScene} from '../src/shell/flow-model.mjs'
import {replayFlow,replayCase} from '../src/shell/flow-replay.mjs'
import {flowCode} from '../src/shell/flow-code.mjs'
import {checkRefs} from '../src/shell/flow-status.mjs'

test('charge gates skill events by owner and combat, preserves remainder and reports the final state',()=>{
 const f=chargeFlow('Demo.ChargePower')
 const code=flowCode(f)
 assert.match(code,/cardPlay.Card.Owner != Owner/)
 assert.match(code,/CombatManager.Instance.IsInProgress/)
 assert.match(code,/CardType.Skill/)
 assert.equal(flowCode({...f,cardType:'any'}).includes('cardPlay.Card.Type'),false)
 assert.match(flowCode(freshFlow(10)),/cardPlay.Card.Owner != flowPlayer/)
 assert.match(describeFlow(f),/技能牌/)
 const scene=defaultScene()
 const runs=replayFlow(f,scene,[],7).runs
 assert.deepEqual(runs.map(x=>x.state.block),[0,0,6,6,6,12,12])
 assert.deepEqual(runs.map(x=>x.state.levels['self:Demo.ChargePower']),[1,2,0,1,2,0,1])
 const item=replayCase(f,scene,'id','test',[],7)
 assert.match(item.expected,/格挡 12/)
 assert.match(item.expected,/ChargePower 1/)
 assert.equal(runFlow(f,{...scene,initialPowers:{'self:Demo.ChargePower':8}}).state.levels['self:Demo.ChargePower'],6)
})
test('the same read supplies gate and amount once, including when a later repetition changes the stack count',()=>{
 const f=freshFlow(9)
 const scene={...defaultScene(),initialPowers:{'enemy:PoisonPower':3}}
 assert.equal(runFlow(f,scene).state.block,3)
 assert.equal(runFlow(f,{...scene,enemyHp:0}).state.block,0)
 const read=f.steps[0]
 f.steps=[{...read,action:'applyPower',recipient:'enemy',power:'PoisonPower',repeat:2},read]
 const run=runFlow(f,scene)
 assert.equal(run.state.block,9)
 assert.equal((flowCode(f).match(/int flowStacks =/g)||[]).length,2)
 assert.match(flowCode(f),/IsEnemy: true/)
 assert.throws(()=>flowCode({...f,trigger:'played',cardType:'any'}),/只有卡牌/)
})
test('strict read and trigger schemas reject malformed or stale references',()=>{
 const f=freshFlow(8)
 for(const cardType of [undefined,'Attack);','__proto__',[]])assert.throws(()=>flowCode({...f,cardType}))
 assert.throws(()=>flowCode({...freshFlow(1),cardType:'any'}))
 const read=freshFlow(9).steps[0]
 for(const change of [{readPower:'X.Bad()'},{readRecipient:'unknown'},{readPower:'X.class'},{readPower:null}]){
  assert.throws(()=>checkedFlow({...freshFlow(9),steps:[{...read,...change}]}))
 }
 const ref={...read,readPower:'Demo.ChargePower',readRecipient:'self'}
 assert.throws(()=>checkRefs({...f,steps:[ref]},[]),/未找到/)
 assert.throws(()=>checkRefs({...f,steps:[ref]},[{type:ref.readPower,file:'file'}],'file'),/自身/)
})
test('a read-only dependency blocks stale code write even when there is no status action',async()=>{
 const f=await workflowFixture('base',true)
 const call=async(action,args={})=>(await f.host.dispatch(action,{projectRoot:f.project,...args})).body
 const file='Scripts/Watcher.cs',path=join(f.project,file),status=join(f.project,'Scripts/ChargePower.cs')
 const before='namespace Demo; public class Watcher : RelicModel {}'
 const power='namespace Demo; public sealed class ChargePower : PowerModel { public override PowerType Type => PowerType.Buff; public override PowerStackType StackType => PowerStackType.Counter; }'
 await writeFile(path,before)
 await writeFile(status,power)
 const flow={...freshFlow(8),steps:[step('block',0,{basis:'powerLevel',readPower:'Demo.ChargePower',readRecipient:'self'})]}
 const {library,revision}=await call('mechanism-library-read')
 library.items.push({id:'i',name:'读数',kind:'规则',text:'',groupIds:[],sources:[],rules:[{id:'r',name:'读数',file,method:'AfterCardPlayed',flow,flowScene:defaultScene(),text:describeFlow(flow),test:'检查',state:'未实现',result:'未验证'}]})
 assert.ok((await call('mechanism-library-save',{library,revision})).ok)
 const send=async(operation,token)=>call('source-ops-flow',{modId:'ExampleMod',path:file,itemId:'i',ruleId:'r',libraryRevision:(await call('mechanism-library-read')).revision,operation,token,confirm:!!token,allowInsert:true})
 const plan=await send('preview')
 assert.ok(plan.ok,JSON.stringify(plan.error))
 await writeFile(status,power.replace('.Counter','.Single'))
 assert.equal((await send('apply',plan.token)).ok,false)
 assert.equal((await send('preview')).ok,false)
 assert.equal(await readFile(path,'utf8'),before)
})
