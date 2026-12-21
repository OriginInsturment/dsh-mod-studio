import test from 'node:test'
import assert from 'node:assert/strict'
import {parseClass} from '../src/entry-csharp.mjs'
import {flowCode} from '../src/shell/flow-code.mjs'
import {step} from '../src/shell/flow-model.mjs'

const locate=(source,className='OnPlay',key='normal')=>parseClass(source,{kind:'flowTarget',className,key})
const ctor='public Hit() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {}'
const header='protected override async Task OnPlay(PlayerChoiceContext ctx, CardPlay use)'
const arrow='=> await Run(ctx, use);'
const card=['// 🧭','#nullable enable','namespace Demo.Cards;','public sealed class Hit : CustomCardModel {',
  ctor,'#region Logic',header+' /* keep */','    '+arrow+' // keep','#endregion','}'].join('\r\n')

test('flowTarget returns exact UTF-16 spans for arrow and block, preserving neighboring comments',async()=>{
  const start=card.indexOf(arrow)
  const expected={start,end:start+arrow.length,line:8,className:'Hit',namespace:'Demo.Cards',
    method:'OnPlay',parameters:['ctx','use'],async:true}
  assert.deepEqual(await locate(card,'OnPlay','enemy'),expected)
  const block='{ await Do(); }'
  const edited=card.slice(0,start)+block+card.slice(expected.end)
  assert.deepEqual(await locate(edited,'OnPlay','enemy'),{...expected,end:start+block.length})
  assert.ok(edited.includes('/* keep */\r\n    '+block+' // keep'))
})

test('flowTarget recognizes generated qualified signatures and simple relic hooks',async()=>{
  for(const [trigger,method,base] of [['play','OnPlay','ModCardTemplate'],['turn','AfterPlayerTurnStart','ModRelicTemplate'],['end','BeforeSideTurnEnd','CustomRelicModel']]){
    const code=flowCode({version:1,trigger,steps:[step('block')]})
    const source='class Example : '+base+' { '+code+' }'
    const match=await locate(source,method)
    assert.equal(match.error,undefined)
    assert.equal(source.slice(match.start,match.end),code.slice(code.indexOf('{')))
  }
  const end='class X : RelicModel { public override async Task BeforeSideTurnEnd(PlayerChoiceContext c, CombatSide s, IEnumerable<Creature> list) {} }'
  assert.deepEqual((await locate(end,'BeforeSideTurnEnd')).parameters,['c','s','list'])
  assert.match((await locate(end.replace('Creature','Player'),'BeforeSideTurnEnd')).error,/签名/)
})

test('flowTarget rejects ambiguous declarations, directives, bad signatures and unsafe names',async()=>{
  for(const bad of [
    card.replace('OnPlay','@OnPlay'),card.replace('sealed','partial'),card.replace('CustomCardModel','Other.CardModel'),
    card.replace('CustomCardModel','RelicModel'),card+'\nclass Other {}',
    card.replace(ctor,ctor+' class Nested {}'),card.replace(ctor,ctor+' void OnPlay() {}'),
    'using CardPlay = Unknown;\n'+card,'#if DEBUG\n#endif\n'+card,'#pragma warning disable\n'+card,
    card.replace(arrow,'{\n#nullable disable\n}'),card.replace(arrow,'{ await ;'),
    ...['async ','override ','protected '].map(word=>card.replace(word,'')),
    ...['ref CardPlay use','Other.CardPlay use','CardPlay self','CardPlay ctx','CardPlay @event'].map(p=>card.replace('CardPlay use',p))
  ]){
    const result=await locate(bad)
    assert.ok(result.error && !result.error.includes('无法使用可信') && result.start===undefined,bad)
  }
})

test('flowTarget enemy requires an unambiguous positional target and no overriding TargetType',async()=>{
  for(const bad of [
    card.replace(ctor,''),card.replace(ctor,ctor+' public Hit(int x) {}'),
    card.replace('AnyEnemy','AllEnemies'),card.replace('TargetType.AnyEnemy','targetType: TargetType.AnyEnemy'),
    card.replace(ctor,ctor+' public override TargetType TargetType => TargetType.Self;')
  ])assert.match((await locate(bad,'OnPlay','enemy')).error,/AnyEnemy/)
})

test('flowTarget isolates power hooks from relic hooks and card play',async()=>{
  const turn='AfterPlayerTurnStart',end='BeforeSideTurnEnd'
  const source=base=>'class Aura : '+base+' { '+
    'public override async Task AfterPlayerTurnStart(PlayerChoiceContext ctx, Player player) {} '+
    'public override async Task BeforeSideTurnEnd(PlayerChoiceContext ctx, CombatSide side, IEnumerable<Creature> units) {} }'
  for(const base of ['PowerModel','global::MegaCrit.Sts2.Core.Models.PowerModel','CustomPowerModel','ModPowerTemplate']){
    assert.deepEqual((await locate(source(base),turn,'power')).parameters,['ctx','player'])
  }
  assert.deepEqual((await locate(source('PowerModel'),end,'power')).parameters,['ctx','side','units'])
  assert.match((await locate(source('Fake.PowerModel'),turn,'power')).error,/状态直接基类/)
  assert.match((await locate(source('RelicModel'),end,'power')).error,/状态直接基类/)
  assert.match((await locate(source('PowerModel'),turn)).error,/遗物直接基类/)
  assert.match((await locate(card,'OnPlay','power')).error,/不支持/)
  assert.match((await locate(source('PowerModel').replace('Player player','Player flowPlayer'),turn,'power')).error,/冲突/)
})
