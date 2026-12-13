import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectFields,patchFields} from '../src/entry-fields.mjs'

const file='Scripts/Fog.cs'
const sample=(kind,model,body,extra={},ref={})=>({
  ref:{kind,file,namespace:'Demo',className:'Fog',...ref},modId:'Demo',
  files:{[file]:'\ufeffnamespace Demo;\r\n// public override int StartingHp => 70;\r\npublic sealed class Fog '+(model?': '+model:'')+' {\r\n  '+body+'\r\n  string decoy="public override int StartingHp => 70;";\r\n}\r\nclass Other { public int StartingHp => 70; }\r\n',...extra}
})
const valuesOf=async input=>Object.fromEntries((await inspectFields(input)).fields.filter(f=>!f.readOnly).map(f=>[f.key,f.value]))
const patch=(input,values)=>patchFields({...input,values})
const row=(key,expect,after)=>({key,expect,after})
const option='new EventOption(this, Pay, InitialOptionKey("PAY"))'
const handler='private async Task Pay() { await PlayerCmd.LoseGold(9, Owner); OpenNext(); }'
const stage=options=>'protected override IReadOnlyList<EventOption> GenerateInitialOptions() => ['+options+']; '+handler
for(const [kind,model,body,change,unsafe] of [
 ['character','ModCharacterTemplate<A,B,C>','public override int StartingHp => 70; public override int StartingGold => 99;',row('StartingHp',70,75),'public override int StartingHp => difficult ? 70 : 90;'],
 ['powers','CustomPowerModel','public override int MaxStacks => 8;',row('MaxStacks',8,9),'public override int MaxStacks => Shared.Value;'],
 ['relics','CustomRelicModel','public override async Task BeforeCombatStart() { await CreatureCmd.GainBlock(Owner.Creature, 3, ValueProp.Move, null, false); } public override async Task AfterTurnStart() { await CreatureCmd.GainBlock(Owner.Creature, 2, ValueProp.Move, null, false); }',row('BeforeCombatStart.Block',3,4),'public override async Task BeforeCombatStart() { if (ready) await CreatureCmd.GainBlock(Owner.Creature, 3, ValueProp.Move, null, false); }'],
 ['potions','CustomPotionModel','public override TargetType Target => TargetType.Self; public override bool CanUse => false;',row('Target','Self','AnyEnemy'),'public override TargetType Target => pick();'],
 ['events','ModEventTemplate',stage(option),row('Pay.GoldCost',9,10),stage(option).replace('9, Owner','cost, Owner')],
 ['enchantments','ModEnchantmentTemplate','public override int BonusDamage => 4;',row('BonusDamage',4,5),'public override int BonusDamage => Enabled ? 4 : 0;'],
 ['ancient','CustomAncientModel','public override int OptionWeight => 2;',row('OptionWeight',2,3),'public override int OptionWeight => Pool.Weight;'],
 ['monster','CustomMonsterModel','public override int MinInitialHp => 40; public override int MaxInitialHp => 50;',row('MinInitialHp',40,42),'public override int MinInitialHp => Hard ? 45 : 40;'],
 ['orb','CustomOrbModel','public override decimal PassiveVal => 3m; public override decimal EvokeVal => 7m;',row('PassiveVal',3,5),'public override int PassiveVal => Both; public override int EvokeVal => Both;'],
 ['variables','DynamicVar','public Fog(decimal amount = 4m) : base("DEMO-FOG", amount) {}',row('DefaultValue',4,5),'public Fog(decimal amount = Shared) : base("DEMO-FOG", amount) {}'],
 ['mechanism','','private const int EchoCount = 4; public int Count() => EchoCount;',row('parameter.EchoCount',4,6),'private const int EchoCount = 4; public int Count() => EchoCount + EchoCount;']
]){
  test(kind+' edits isolated field and rejects ambiguous or nonliteral source',async()=>{
    const ref=kind==='mechanism'?{files:[file,'Scripts/Support.cs']}:kind==='variables'?{key:'DEMO-FOG'}:{}
    const input=sample(kind,model,body,{},ref)
    const initial=await valuesOf(input)
    assert.equal(initial[change.key],change.expect)
    const saved=await patch(input,{[change.key]:change.after})
    assert.deepEqual(saved.files,sample(kind,model,body.replace(String(change.expect),String(change.after)),{},ref).files)
    const reread={...input,files:saved.files}
    const changed=await valuesOf(reread)
    if(kind==='character')assert.equal(changed.StartingHp,75)
    assert.deepEqual(changed,{...initial,[change.key]:change.after})
    assert.deepEqual((await patch(reread,{[change.key]:change.expect})).files,input.files)
    await assert.rejects(patch(sample(kind,model,unsafe,{},ref),{[change.key]:change.after}))
  })
}

const card='public Fog() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {} protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6, ValueProp.Move), new BlockVar(5)]; protected override void OnUpgrade(){ DynamicVars.Damage.UpgradeValueBy(3); }'
test('cards: fixed delta, explicit final value, other bytes and tags',async()=>{
 const input=sample('cards','CustomCardModel',card)
 const saved=await patch(input,{Cost:2,Damage:8,Type:'Skill'})
 assert.deepEqual(saved.files,sample('cards','CustomCardModel',card.replace('base(1, CardType.Attack','base(2, CardType.Skill').replace('DamageVar(6','DamageVar(8')).files)
 assert.equal((await valuesOf({...input,files:saved.files})).UpgradeDamage,11)
 assert.match((await patch(input,{Damage:8,UpgradeDamage:10})).files[file],/UpgradeValueBy\(2\)/)
 for(const values of [{Damage:-1},{Damage:1.5},{Damage:2**40},{Damage:'7'},{Cost:-1},{Cost:1},{Type:'Unknown'},{Type:'Attack; Do();'},{UpgradeDamage:2},{path:'fake'},{Damage:{value:1}},{line:1}]){
   await assert.rejects(patch(input,values))
 }
 for(const unsafe of [card.replace('DynamicVars','if(ready) DynamicVars'),card.replace('6,','Shared,'),card.replace('6,','4+2,'),card.replace('new BlockVar','new DamageVar')]){
   await assert.rejects(patch(sample('cards','CustomCardModel',unsafe),{Damage:7}))
 }
})
test('exact type, complete tree and source path only',async()=>{
 const target='public override int StartingHp => 70;'
 const input=sample('character','CustomCharacterModel',target)
 const text=input.files[file]
 for(const value of [text+' class Fog {}',text+' class Broken {',text.replace('CustomCharacterModel','MyHero'),text.replace('  '+target,'  '+target+target),text+'\n#if FOO\n#endif']){
   await assert.rejects(patch({...input,files:{[file]:value}},{StartingHp:75}))
 }
 for(const ref of [{namespace:'Wrong'},{file:'../Fog.cs'},{kind:'orb'},{className:'Other'}])await assert.rejects(patch({...input,ref:{...input.ref,...ref}},{StartingHp:75}))
})
for(const [kind,model,asset,suffix] of [
 ['cards','CustomCardModel','cards','title'],
 ['events','CustomEventModel','events','pages.MID.options.PAY.title'],
 ['ancient','CustomAncientModel','ancients','dialogues.MEET.1'],
 ['tips','','static_hover_tips','description'],
 ['keywords','','card_keywords','title']
]){
 test(kind+' edits exact local key only',async()=>{
  const p='Demo/localization/zhs/'+asset+'.json',k='DEMO-FOG.'+suffix,field='locale:zhs:'+k
  const before='[red]雾[/red] {Value}',after='[red]"迷雾"[/red] {Value}'
  const source='\ufeff{\r\n  "'+k+'" : "'+before+'", "OTHER" : "雾"\r\n}\r\n'
  const input=sample(kind,model,'',{[p]:source},{key:'DEMO-FOG'})
  if(['tips','keywords'].includes(kind))input.ref.file=p
  const saved=await patch(input,{[field]:after})
  assert.deepEqual(saved.files,{...input.files,[p]:source.replace(JSON.stringify(before),JSON.stringify(after))})
  assert.deepEqual((await patch({...input,files:saved.files},{[field]:before})).files,input.files)
  for(const value of ['[red]雾[/blue] {Value}','[red]雾[/red] {Other}','[red]雾[/red] {Value} {Bogus',0])await assert.rejects(patch(input,{[field]:value}))
  await assert.rejects(patch({...input,files:{...input.files,[p]:source.replace('OTHER',k)}},{[field]:after}))
  await assert.rejects(patch({...input,modId:'Other'},{[field]:after}))
 })
}
test('only private single-use constants, known enum targets, unchanged X cost',async()=>{
 const member='private const int energyCost = 1; '+card.replace('base(1,','base(energyCost,')
 const build=value=>sample('cards','ModCardTemplate',value)
 assert.deepEqual((await patch(build(member),{Cost:0})).files,build(member.replace('energyCost = 1','energyCost = 0')).files)
 for(const bad of [member.replace('private','public'),member+' public int Other => energyCost;',member+' protected override bool HasEnergyCostX => true;']){
   await assert.rejects(patch(build(bad),{Cost:2}))
 }
 await assert.rejects(patch(sample('monster','MonsterModel','public override int MinInitialHp => 30; public override int MaxInitialHp => 50;'),{MinInitialHp:51}))
})
test('term identity may be an empty file or a host-bound implementation, never a vanilla key',async()=>{
 const p='Demo/localization/zhs/card_keywords.json',k='locale:zhs:DEMO-FOG.title'
 const input=sample('keywords','','',{[p]:'{"DEMO-FOG.title":"A","FOG.title":"B"}'},{key:'DEMO-FOG'})
 for(const ref of [input.ref,{...input.ref,file:''}]){
   assert.deepEqual((await valuesOf({...input,ref})),{[k]:'A'})
   await assert.rejects(patch({...input,ref:{...ref,key:'FOG'}},{[k]:'x'}))
 }
})
test('selected mechanism only; independent passive and evoke edits',async()=>{
 const support='Scripts/Support.cs'
 const linked=sample('mechanism','','private const int EchoCount = 3; public int Count() => EchoCount;',{[support]:'class Support {}'},{files:[support]})
 await assert.rejects(patch(linked,{'parameter.EchoCount':4}))
 const orb=sample('orb','OrbModel','public override int PassiveVal => 2; public override int EvokeVal => 5;')
 const changed=await patch(orb,{EvokeVal:7})
 assert.deepEqual(await valuesOf({...orb,files:changed.files}),{PassiveVal:2,EvokeVal:7})
})
test('event price requires a single direct, statically keyed option registration',async()=>{
 for(const body of [
   stage(option+', '+option.replace('"PAY"','"OTHER"')),handler,
   handler+' private Task A() => Pay(); private Task B() => Pay();',
   stage(option)+' private Task B()=>Pay();',stage(option.replace('"PAY"','DynamicKey')),
   stage(option+', '+option.replace(' Pay,',' Pick,')),
   'private EventOption Shared() => '+option+'; '+handler
 ])await assert.rejects(patch(sample('events','ModEventTemplate',body),{'Pay.GoldCost':4}))
})
test('variable defaults honor the exact class-local const string Key, never mutate it',async()=>{
 const body='public const string Key = "FogCount"; public static readonly string LocKey = Key.ToUpperInvariant(); public Fog(decimal amount = 4m) : base(Key, amount) {}'
 const input=b=>sample('variables','DynamicVar',b,{},{key:'FOGCOUNT',varKey:'FogCount'})
 assert.deepEqual((await patch(input(body),{DefaultValue:8})).files,input(body.replace('4m','8m')).files)
 for(const bad of [body.replace('FogCount','Other'),body.replace('const','static readonly'),body.replace('Key, amount','Shared.Key, amount'),body+' const string Key="FogCount";'])
   await assert.rejects(patch(input(bad),{DefaultValue:8}))
})
test('locale target uses project namespace, actual framework and the host binding, not a similarly named key',async()=>{
 const p='Demo/localization/zhs/cards.json'
 const data={'ROOT-FOG.title':'Base','DEMO-FOG.title':'Other','DEMO_CARD_FOG.title':'Ritsu'}
 const input=(model,extra={},entries=data)=>sample('cards',model,'',{[p]:JSON.stringify(entries)},{projectNamespace:'Root.Sub',localizationKey:'ROOT-FOG',...extra})
 assert.deepEqual(await valuesOf(input('CustomCardModel')),{'locale:zhs:ROOT-FOG.title':'Base'})
 assert.deepEqual(await valuesOf(input('ModCardTemplate')),{'locale:zhs:DEMO_CARD_FOG.title':'Ritsu'})
 assert.deepEqual(await valuesOf(input('CustomCardModel',{localizationKey:'ROOT-OTHER'})),{})
 assert.deepEqual(await valuesOf(input('CustomCardModel',{}, {'DEMO-FOG.title':'Other'})),{})
 assert.deepEqual(await valuesOf(input('CustomCardModel',{localizationKey:undefined},{'ROOT-FOG.title':'Base'})),{'locale:zhs:ROOT-FOG.title':'Base'})
})
