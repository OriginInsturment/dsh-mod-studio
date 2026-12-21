import test from 'node:test'
import assert from 'node:assert/strict'
import {flowCode} from '../src/shell/flow-code.mjs'
import {checkedFlow,checkedScene,defaultScene,describeFlow,flowCase,flowHost,freshFlow,needsEnemy,runFlow,step} from '../src/shell/flow-model.mjs'
import {casesIssue} from '../src/shell/verification-cases.mjs'

const rule=(trigger,...steps)=>({version:1,trigger,steps})

test('power hooks keep relic signatures and restrict effects to the participating player owner',()=>{
 for(const [trigger,relic] of [['powerTurn','turn'],['powerEnd','end']]){
  const code=flowCode(rule(trigger,step('draw'),step('energy'),step('block',2,{basis:'stacks'})))
  assert.equal(flowHost[trigger],'PowerModel')
  assert.equal(code.split('\n')[0],flowCode(rule(relic,step())).split('\n')[0])
  assert.ok(code.includes('var self = Owner;\n    if (self.Player is not { } flowPlayer) return;'))
  assert.ok(code.includes(trigger==='powerTurn'?'if (player != flowPlayer) return;':'if (!global::System.Linq.Enumerable.Contains(participants, self)) return;'))
  assert.match(code,/Draw\(choiceContext, amount, flowPlayer\)/)
  assert.match(code,/GainEnergy\(amount, flowPlayer\)/)
  assert.match(code,/Math\.Clamp\(global::System\.Math\.Max\(0, this\.Amount\) \+ 2L, 0L, 99999L\)/)
  assert.match(code,/ValueProp\.Unpowered, null/)
  assert.doesNotMatch(code,/Owner\.Creature|cardPlay/)
 }
 for(const action of ['discard','exhaust']){
  assert.match(flowCode(rule('powerTurn',step(action))),/choiceContext, flowPlayer, prefs, null, this/)
  assert.throws(()=>flowCode(rule('powerEnd',step(action))),/选牌/)
 }
})

test('legacy records retain their scene and description, power trials accept optional nonnegative layers',()=>{
 const scene=defaultScene()
 assert.ok(!Object.hasOwn(scene,'stacks'))
 assert.deepEqual(checkedScene(scene),scene)
 assert.equal(describeFlow(freshFlow()),'卡牌 · 打出时 · OnPlay\n1. 自身获得格挡 5\n2. 设置临时计数 自身格挡\n3. 临时计数至少 5 → 攻击选中敌人 临时计数 + 2，独立执行 2 次，条件不满足时跳过本步')
 const flow=rule('powerTurn',step('store',2,{basis:'stacks'}),step('block',0,{basis:'counter',repeat:2}))
 assert.equal(runFlow(flow,scene).state.block,6)
 for(const stacks of [0,3,9999]){
  const trial={...scene,stacks:String(stacks),dex:10,frail:true}
  assert.equal(runFlow(flow,trial).state.block,(stacks+2)*2)
  assert.ok(flowCase(flow,trial,'a','试算').input.includes('状态正层数 '+stacks))
 }
 for(const stacks of [-1,10000,1.25,'','1);',null])assert.throws(()=>checkedScene({...scene,stacks}))
 for(const k of ['play','turn','end'])assert.throws(()=>checkedFlow({...flow,trigger:k}),/状态正层数/)
 for(const k of ['powerTurn','powerEnd'])for(const s of [step('attack'),step('multiAttack'),step('heal',3,{condition:'targetAlive'})]){
  assert.throws(()=>checkedFlow(rule(k,s)),/只有卡牌/)
 }
})

test('multiAttack generates one command and resolves hits until death, with bounded numeric input',()=>{
 const hit=step('multiAttack',4,{repeat:'03'})
 assert.ok(needsEnemy(hit))
 const flow=rule('play',hit,step('energy',1))
 const code=flowCode(rule('play',hit))
 assert.match(code,/IsAlive: true, IsEnemy: true/)
 assert.match(code,/Targeting\(target\)\.WithHitCount\(3\)\.Execute\(choiceContext\)/)
 assert.doesNotMatch(code,/for \(/)
 assert.match(describeFlow(flow),/一次攻击 3 段/)
 const trial=runFlow(flow,{...defaultScene(),enemyHp:6,strength:1})
 assert.equal(trial.trace[0].events.filter(e=>e.includes('连击第')).length,2)
 assert.deepEqual([trial.state.enemyBlock,trial.state.enemyHp,trial.state.energy,trial.ending],[0,0,3,true])
 const full=runFlow(flow,defaultScene())
 assert.equal(full.state.enemyHp,21)
 assert.equal(full.trace[0].events.length,3)
 for(const repeat of [0,11,'3);'])assert.throws(()=>flowCode(rule('play',{...hit,repeat})))
 const max=Array(16).fill(step('multiAttack',99,{basis:'missing',repeat:10,condition:'counter',threshold:99,otherwise:'stop'}))
 assert.equal(casesIssue([flowCase(rule('play',...max),defaultScene(),'a','边界')]),'')
})
