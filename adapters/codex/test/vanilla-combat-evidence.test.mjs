import test from 'node:test'
import assert from 'node:assert/strict'
import {combatEvidence} from '../src/vanilla-combat-evidence.mjs'
import {indexHooks} from '../src/vanilla-hooks.mjs'

const core='code/MegaCrit/sts2/Core/'
const path=core+'Commands/Builders/AttackCommand.cs'
const header='public async Task<AttackCommand> Execute(PlayerChoiceContext? choiceContext)'
const input=new Map([[path,[
 'class AttackCommand {',
 ' public void Other() { await Hook.AfterAttack(); }',
 ' '+header+' {',
 ' // await Hook.BeforeAttack();',
 ' /* }',
 ' await Hook.AfterAttack(); */',
 ' var msg = @" }',
 ' await Hook.AfterAttack();";',
 ' await Hook.BeforeAttack(combatState, this);',
 ' if (Attacker.IsDead) { break; }',
 ' AddResultsInternal(await CreatureCmd.Damage(amount));',
 ' }',
 '}'
].join('\r\n')]])
const {rows}=indexHooks([{path:core+'Hooks/Hook.cs',text:'public static class Hook { public static void BeforeAttack() {} }'}])

test('uses original lines within the selected method, ignoring comments, literals and other methods',()=>{
 const {groups,count}=combatEvidence(input,rows)
 assert.equal(count,3)
 assert.deepEqual(groups.map(g=>g.key),['attack'])
 const {steps}=groups[0]
 assert.deepEqual(steps.map(s=>s.line),[9,10,11])
 assert.ok(steps.every(s=>s.path===path))
 assert.match(steps[1].label,/结束循环/)
 assert.equal(steps[0].hook,'BeforeAttack')
 assert.deepEqual(steps[0].jump,{section:'hooks',id:rows[0].id,group:'Hook 分发',name:'Hook.BeforeAttack'})
 assert.ok(!steps[2].jump)
})

test('no speculative links for missing, unrelated or overloaded dispatch rows',()=>{
 for(const candidates of [[],[{...rows[0],group:'调用流程'}],[...rows,{...rows[0],id:'duplicate'}]]){
  const step=combatEvidence(input,candidates).groups[0].steps[0]
  assert.equal(step.hook,'BeforeAttack')
  assert.ok(!step.jump)
 }
})

test('empty, incomplete or ambiguous source has no invented steps',()=>{
 const start=header+' { await Hook.BeforeAttack();'
 for(const texts of [new Map(),new Map([[path,start]]),new Map([[path,start+' } '+start+' }']]),
  new Map([[path,start+' await Hook.BeforeAttack(); }']]),new Map([['other/AttackCommand.cs',input.get(path)]])]){
  assert.deepEqual(combatEvidence(texts,rows),{groups:[],count:0})
 }
})

test('distinguishes both AfterOsty paths and damage result processing from other overloads',()=>{
 const text=[
  'public static Task Damage(Creature target) { await Kill(killedCreatures); }',
  'public static Task Damage(PlayerChoiceContext choiceContext, IEnumerable<Creature>? targets, decimal amount, ValueProp props, Creature? dealer, CardModel? cardSource, CardPlay? cardPlay) {',
  'await Hook.AfterModifyingHpLostAfterOsty(runState, combatState, modifiers);',
  'var result = unblockedDamageTarget.LoseHpInternal(unblockedDamage, props);',
  'if (originalTarget == unblockedDamageTarget) {',
  ' return;',
  '} else {',
  'await Hook.AfterModifyingHpLostAfterOsty(runState, combatState, modifiers);',
  'var extra = originalTarget.LoseHpInternal(originalTargetDamage, props);',
  '}',
  'foreach (DamageResult unblockedDamageResult in results) {',
  'if (!unblockedDamageResult.WasTargetKilled || !originalTarget.IsDead) {',
  'await Hook.AfterDamageReceived(choiceContext);',
  '} else { killedCreatures.Add(originalTarget); }',
  '}',
  'await Kill(killedCreatures);',
  '}'
 ].join('\n')
 const {groups}=combatEvidence(new Map([[core+'Commands/CreatureCmd.cs',text]]))
 assert.deepEqual(groups.map(g=>g.key),['hp','results'])
 const both=groups[0].steps.filter(s=>s.hook==='AfterModifyingHpLostAfterOsty')
 assert.deepEqual(both.map(s=>s.line),[3,8])
 assert.notEqual(both[0].label,both[1].label)
 assert.deepEqual(groups[1].steps.map(s=>s.line),[11,13,14,16])
})
