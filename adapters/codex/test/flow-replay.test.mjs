import test from 'node:test'
import assert from 'node:assert/strict'
import {runFlow,flowCase,freshFlow,defaultScene,step} from '../src/shell/flow-model.mjs'
import {replayFlow,replayCase} from '../src/shell/flow-replay.mjs'
import {casesIssue} from '../src/shell/verification-cases.mjs'

const flow=(...steps)=>({version:1,trigger:'play',steps})
const power=(action,amount=0,type='WeakPower')=>step(action,amount,{power:type,recipient:'self'})
const scene=extra=>({...defaultScene(),...extra})

test('single trigger stays byte compatible and invalid input is rejected',()=>{
 const f=freshFlow(6),s=scene()
 assert.deepEqual(replayFlow(f,s,[],1),{runs:[runFlow(f,s)],reason:''})
 assert.deepEqual(replayCase(f,s,'id','例',[],'1'),flowCase(f,s,'id','例'))
 for(const count of [0,11,1.5,'',false,NaN])assert.throws(()=>replayFlow(f,s,[],count),/1–10/)
 assert.throws(()=>replayCase(f,s,'id','例',[],0),/1–10/)
 assert.throws(()=>replayFlow(f,scene({block:10000}),[],3),/格挡/)
})

test('only scene data carries across triggers, no turn resets or automatic reshuffles',()=>{
 const f=flow(step('block',0,{basis:'counter'}),step('store',4),step('heal',2),step('block',3),step('energy',1),step('draw',2),step('attack',4))
 const s=scene({deck:3}),input=structuredClone(s)
 const {runs,reason}=replayFlow(f,s,[],'3')
 assert.deepEqual(runs.map(({state:x})=>[x.block,x.hp,x.energy,x.hand,x.deck,x.enemyHp,x.enemyBlock]),[
  [3,22,4,5,1,29,0],[6,24,5,6,0,25,0],[9,26,6,6,0,21,0]])
 assert.equal(reason,'')
 assert.deepEqual(s,input)
 assert.equal(replayFlow(freshFlow(3),scene({stacks:2}),[],10).runs.at(-1).state.block,20)
})

test('status and skip markers carry independently of legacy fields and consumed ticks stay consumed',()=>{
 const f=flow(power('tickPower'),power('applyPower',1,'StrengthPower'),step('attack',3))
 const key='self:WeakPower'
 const s=scene({initialPowers:{[key]:1},skipTicks:{[key]:true},enemyBlock:0})
 const {runs}=replayFlow(f,s,[],3)
 assert.deepEqual(runs.map(r=>[r.initialLevels[key],r.state.levels[key],r.state.enemyHp]),[[1,1,27],[1,0,22],[0,0,16]])
 assert.equal(runs[2].start.strength,2)
 assert.equal(runs[2].start.weak,false)
 assert.equal(s.skipTicks[key],true)
 const type='Demo.ChillPower',custom=flow(power('tickPower',0,type),power('applyPower',2,type))
 const results=replayFlow(custom,scene(),[{type,powerType:'Debuff'}],3).runs
 assert.deepEqual(results.map(r=>r.state.levels['self:'+type]),[2,4,5])
 assert.equal(results[0].state.skip.has('self:'+type),true)
 assert.equal(results[1].state.skip.has('self:'+type),false)
 const debuff=flow(power('applyPower',1))
 assert.match(replayCase(debuff,scene(),'b','虚弱',[],3).expected,/下次递减将跳过 自身 · 虚弱/)
})

test('stop is local to a trigger, lethal damage to last enemy stops replay',()=>{
 const f=flow(step('attack',8),step('block',2,{condition:'noBlock',otherwise:'stop'}))
 const {runs,reason}=replayFlow(f,scene({enemyHp:15,enemyBlock:0}),[],4)
 assert.equal(runs.length,2)
 assert.equal(runs[1].ending,true)
 assert.match(reason,/最后一个主敌/)
 const other=replayFlow(f,scene({enemyHp:5,lastEnemy:false}),[],4)
 assert.equal(other.runs.length,4)
 assert.equal(other.runs[1].stopped,true)
 assert.equal(other.runs.at(-1).state.enemyHp,0)
 assert.equal(other.reason,'')
})

test('matching card events can charge and consume a shared project status',()=>{
 const type='Demo.ChargePower'
 const whenCharged={condition:'powerAtLeast',threshold:3,readPower:type,readRecipient:'self'}
 const f={trigger:'played',cardType:'Skill',version:1,steps:[
  power('applyPower',1,type),step('block',0,{...whenCharged,basis:'powerLevel'}),
  step('reducePower',3,{...whenCharged,power:type,recipient:'self'})
 ]}
 const cat=[{type,powerType:'Buff'}]
 const {runs}=replayFlow(f,scene(),cat,7)
 assert.deepEqual(runs.map(r=>r.state.block),[0,0,3,3,3,6,6])
 assert.deepEqual(runs.map(r=>r.state.levels['self:'+type]),[1,2,0,1,2,0,1])
 const record=replayCase(f,scene(),'p','充能',cat,7)
 assert.match(record.steps,/AfterCardPlayed.*技能牌/)
 assert.match(record.expected,/自身格挡 6/)
 assert.match(record.expected,/Demo\.ChargePower 1/)
 const p={trigger:'powerPlayed',cardType:'Attack',version:1,steps:[step('block',0,{basis:'stacks'})]}
 assert.equal(replayFlow(p,scene({stacks:3}),[],2).runs[1].state.block,6)
})

test('overflow prevents only the next trigger and preserves the exact result',()=>{
 for(const [f,s,label] of [[flow(step('block',2)),scene({block:9999}),/格挡/],[flow(power('applyPower',2,'StrengthPower')),scene({strength:9999}),/层数|力量/]]){
  const {runs,reason}=replayFlow(f,s,[],2)
  assert.deepEqual(runs,[runFlow(f,s)])
  assert.match(reason,label)
  assert.match(reason,/9999/)
  assert.equal(replayFlow(f,s,[],1).reason,'')
 }
})

test('acceptance records preserve original inputs, final outcomes and early-stop reason',()=>{
 const f=freshFlow(6)
 const record=replayCase(f,scene(), 'r','例',[],3)
 assert.equal(casesIssue([record]),'')
 assert.match(record.input,/敌人生命 30/)
 assert.match(record.steps,/3 次/)
 assert.match(record.steps,/临时计数/)
 assert.match(record.steps,/不.*洗牌/)
 assert.match(record.expected,/敌人生命 6/)
 assert.match(record.expected,/敌人 · 易伤 3/)
 const killed=replayCase(f,scene(), 'k','结束',[],10)
 assert.match(killed.expected,/4 次/)
 assert.match(killed.expected,/最后一个主敌/)
 assert.match(killed.expected,/敌人生命 0/)
 const huge=replayCase(flow(step('block',2)),scene({block:9999}),'z','越界',[],3)
 assert.match(huge.expected,/自身格挡 10001/)
 assert.match(huge.expected,/9999/)
})
