import test from 'node:test'
import assert from 'node:assert/strict'
import {flowCode} from '../src/shell/flow-code.mjs'
import {step} from '../src/shell/flow-model.mjs'

const generate=(trigger,...steps)=>flowCode({version:1,trigger,steps})
function inOrder(code,...parts){
  let offset=0
  for(const part of parts){
    const at=code.indexOf(part,offset)
    assert.ok(at>=0,'Missing or out of order: '+part+'\n'+code)
    offset=at+part.length
  }
}

test('flowCode emits only a validated class member, normalizing integer fields',()=>{
  const card=generate('play',step('block','07',{threshold:'03',condition:'guarded',repeat:'02'}))
  assert.match(card,/^protected override async global::System\.Threading\.Tasks\.Task OnPlay\(global::MegaCrit\.Sts2\.Core\.GameActions\.Multiplayer\.PlayerChoiceContext choiceContext, global::MegaCrit\.Sts2\.Core\.Entities\.Cards\.CardPlay cardPlay\)\n\{[\s\S]*\n\}$/)
  inOrder(card,'self.Block >= 3','int amount = 7;','i < 2','CreatureCmd.GainBlock(self, amount, global::MegaCrit.Sts2.Core.ValueProps.ValueProp.Move, cardPlay);')
  for(const key of Object.keys(step()))assert.throws(()=>generate('play',{...step(),[key]:'1); return; //'}))
  assert.throws(()=>generate('constructor',step()))
  assert.throws(()=>generate('play',{...step(),code:'return;'}))
  assert.throws(()=>generate('turn',step('attack')))
  assert.throws(()=>generate('turn',step('heal',1,{condition:'targetAlive'})))
  for(const action of ['discard','exhaust'])assert.throws(()=>generate('end',step(action)))
})

test('relic hooks filter out other players and use unpowered block',()=>{
  const turn=generate('turn',step('block'),step('draw'))
  const end=generate('end',step('heal',2,{condition:'half'}),step('block',4,{condition:'noBlock'}),step('energy'))
  inOrder(turn,'public override async','AfterPlayerTurnStart(','.Entities.Players.Player player)','if (player != Owner) return;','CreatureCmd.GainBlock','CardPileCmd.Draw(choiceContext, amount, Owner);')
  inOrder(end,'public override async','BeforeSideTurnEnd(','.Combat.CombatSide side, global::System.Collections.Generic.IEnumerable<','if (!global::System.Linq.Enumerable.Contains(participants, Owner.Creature)) return;',
    'if (2L * self.CurrentHp <= self.MaxHp)','CreatureCmd.Heal(self, amount);','if (self.Block == 0)','CreatureCmd.GainBlock','PlayerCmd.GainEnergy(amount, Owner);')
  for(const code of [turn,end]){
    assert.match(code,/ValueProp\.Unpowered, null\);/)
    assert.doesNotMatch(code,/cardPlay|counter|else return/)
  }
})

test('counter is local, reads use wide arithmetic and a zero store still assigns',()=>{
  const code=generate('play',step('store',0),step('store',5,{basis:'missing'}),step('store',1,{basis:'block'}),
    step('block',0,{basis:'counter',condition:'counter',threshold:4,repeat:10,otherwise:'stop'}),step('draw'))
  inOrder(code,'int counter = 0;','int amount = 0;','counter = amount;',
    'Math.Clamp((long)self.MaxHp - self.CurrentHp + 5L, 0L, 99999L)','counter = amount;',
    'Math.Clamp(self.Block + 1L, 0L, 99999L)','counter = amount;',
    'if (counter >= 4)','Math.Clamp(counter + 0L, 0L, 99999L)','for (int i = 0; amount > 0 && i < 10; i++)',
    'if (self.IsDead) return;','CreatureCmd.GainBlock','else return;','CardPileCmd.Draw')
  assert.equal(code.match(/counter >= 4/g).length,1)
  assert.equal(code.match(/Math.Clamp/g).length,3)
})

test('each hit rechecks both creatures and creates its own awaited attack',()=>{
  const code=generate('play',step('attack',4,{condition:'targetAlive',repeat:3}),step('heal'))
  inOrder(code,'if (cardPlay.Target is { IsAlive: true })','int amount = 4;','i < 3; i++)',
    'if (self.IsDead) return;','if (cardPlay.Target is not { IsAlive: true, IsEnemy: true } target) break;',
    'await global::MegaCrit.Sts2.Core.Commands.DamageCmd.Attack(amount).FromCard(this, cardPlay).Targeting(target).Execute(choiceContext);',
    'if (self.IsDead) return;','CreatureCmd.Heal')
  assert.doesNotMatch(code,/WithHitCount|else return/)
})

test('selection repeats one card at a time and handles an empty result inside the loop',()=>{
  for(const trigger of ['play','turn']){
    const code=generate(trigger,step('discard',0,{repeat:2}),step('exhaust',0,{repeat:3,otherwise:'stop'}))
    inOrder(code,'i < 2','CardSelectorPrefs.DiscardSelectionPrompt, 1)','CardSelectCmd.FromHandForDiscard(choiceContext, Owner, prefs, null, this);',
      'global::System.Linq.Enumerable.FirstOrDefault(cards);','if (selected is null) break;','CardCmd.Discard(choiceContext, selected);',
      'i < 3','CardSelectorPrefs.ExhaustSelectionPrompt, 1)','CardSelectCmd.FromHand(choiceContext, Owner, prefs, null, this);',
      'global::System.Linq.Enumerable.FirstOrDefault(cards);','if (selected is null) return;','CardCmd.Exhaust(choiceContext, selected);')
    assert.doesNotMatch(code,/amount|Math\.Clamp/)
  }
})
