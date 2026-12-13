import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {scanSources} from './card-scan-fixture.mjs'
import {transformServer} from '../src/transform-server.mjs'
import {transformClient} from '../src/transform-client.mjs'

const source=name=>readFile(new URL('../../../'+name,import.meta.url),'utf8')
const server=transformServer(await source('index.js'))
const panel=transformClient(await source('client.js'))
const part=(code,start,end)=>code.slice(code.indexOf(start),code.indexOf(end,code.indexOf(start)))
const resolve=Function([
  part(server,'const VARIABLE_LABELS =','\n}')+'\n}',
  part(server,'function humanizeClass','function keywordName'),
  part(server,'function formatPlainNumber','function semanticDescriptionLines'),
  'return resolveGameText'
].join('\n'))()
const {plainCardText,richCardText}=Function('generateCardDescription','cleanGameText','collapseDuplicateColors',
  'const humanizeVariable=String;'+part(panel,'function resolveLocalConditional','function plainRelicText')+';return {plainCardText,richCardText}')(()=> 'fallback',String,String)
const fallback=Function('cardSpec','cardExtraEffects','semanticDescriptionLines',part(server,'function fallbackCardText','function fallbackRelicText')+';return fallbackCardText')(x=>x,()=>[],()=>[])

async function card(vars,upgrade='',other=''){
  const scan=await scanSources({'Demo.cs':`public class Demo : CardModel {
    ${other}
    protected override IEnumerable<DynamicVar> CanonicalVars => [${vars}];
    protected override void OnUpgrade() {${upgrade}}
  }`})
  return scan.items.find(x=>x.kind==='card')
}
const values=(item,text,rich=false)=>[false,true].map(up=>resolve(text,item,up,rich))

test('library damage uses the upgraded base and a separately upgraded extra, not Damage or the multiplier',async()=>{
  const item=await card(`new DamageVar(5m,ValueProp.Move), new CalculationBaseVar(7), new ExtraDamageVar(3m),
    new CalculatedDamageVar(ValueProp.Move).FromOsty().WithMultiplier((x,y)=>{return History.Count();})`,
    'DynamicVars.CalculationBase.UpgradeValueBy(2); DynamicVars.ExtraDamage.UpgradeValueBy(1m);')
  const text='{CalculatedDamage:diff()} / {ExtraDamage:diff()}'
  assert.deepEqual(values(item,text),['7 / 3','9 / 4'])
  assert.deepEqual(values(item,text,true),['[blue]7[/blue] / [blue]3[/blue]','[green]9[/green] / [green]4[/green]'])
  assert.deepEqual(values(item,'{Damage}'),['5','5'])
})

test('zero base, named hits and generic keys use only CalculationBase even when the extra changes',async()=>{
  const item=await card(`new CalculatedBlockVar(ValueProp.Move).WithMultiplier((x,y)=>1m),
    new CalculatedHitCountVar("CalculatedHits").WithMultiplier(Count), new CalculatedVar(KeyName).WithMultiplier(Count),
    new CalculationExtraVar(2m), new CalculationBaseVar(0m)`,
    'DynamicVars["CalculationBase"].UpgradeValueBy(3m); DynamicVars.CalculationExtra.UpgradeValueBy(-1m);',
    'private const string KeyName="Bonus-Forge";')
  assert.deepEqual(values(item,'{CalculatedBlock} {CalculatedHits} {Bonus-Forge} {CalculationBase} {CalculationExtra}'),
    ['0 0 0 0 2','3 3 3 3 1'])
  assert.deepEqual(values(item,'堆叠{IfUpgraded:show:+{CalculationBase}|}{InCombat:（{CalculatedBlock:diff()}）|}'),['堆叠','堆叠+3'])
})

test('extra-only upgrades do not change the result; inverseDiff never negates the amount',async()=>{
  const item=await card(`new CalculationBaseVar(13m), new ExtraDamageVar(2m),
    new CalculatedDamageVar(ValueProp.Move).WithMultiplier((x,y)=>-2m)`, 'DynamicVars.ExtraDamage.UpgradeValueBy(-1m);')
  assert.deepEqual(values(item,'{CalculatedDamage:diff()} 减少{ExtraDamage:inverseDiff()}'),['13 减少2','13 减少1'])
})

test('library hides the targeting branch and resolves its nested alternative',async()=>{
  const item=await card('new CardsVar(2)')
  assert.deepEqual(values(item,'抽{IsTargeting:{CalculatedCards:diff()}|{Cards:diff()}}张。'),['抽2张。','抽2张。'])
})

test('leave ordinary card highlighting intact and ignore upgrades on another card',async()=>{
  const item=await card(`new DamageVar(5m,ValueProp.Move), new CalculationBaseVar(7), new ExtraDamageVar(2),
    new CalculatedDamageVar(ValueProp.Move).WithMultiplier(Count)`,
    'DynamicVars.Damage.UpgradeValueBy(2); other.DynamicVars.CalculationBase.UpgradeValueBy(8); this.DynamicVars.ExtraDamage.UpgradeValueBy(1);')
  assert.equal(resolve('{Damage:diff()} {CalculatedDamage:diff()} {ExtraDamage:diff()}',item,true,true),
    '[blue]7[/blue] [blue]7[/blue] [green]3[/green]')
})

test('shown values truncate after upgrading; decimal coefficients and amounts retain the sign',async()=>{
  const item=await card('new CalculationBaseVar(2.75m), new CalculationExtraVar(-1.5m), new CalculatedVar("Total").WithMultiplier(Count)',
    'DynamicVars.CalculationBase.UpgradeValueBy(0.5m);')
  assert.deepEqual(values(item,'{Total:diff()} / {CalculationBase} / {CalculationExtra:inverseDiff()}'),['2 / 2 / -1','3 / 3 / -1'])
})

test('do not invent values for undeclared results, unknown expressions, comments or unrelated methods',async()=>{
  const item=await card(`new CalculationBaseVar(6m), /* new CalculatedDamageVar(ValueProp.Move) */
    new CalculationExtraVar(1), new CalculatedVar("AmountX").WithMultiplier(Count)`,
    '// DynamicVars.CalculationBase.UpgradeValueBy(5);\n',
    `string s="new CalculationBaseVar(999)"; void Other(){new CalculatedBlockVar(ValueProp.Move);}`)
  assert.deepEqual(values(item,'{CalculatedDamage} {CalculatedBlock} {AmountX}'),['计算伤害 计算格挡 6','计算伤害 计算格挡 6'])
  const unknown=await card('new CalculationBaseVar(2 * count), new ExtraDamageVar(1), new CalculatedDamageVar(ValueProp.Move).WithMultiplier(Count)')
  assert.equal(resolve('{CalculatedDamage}',unknown,false),'计算伤害')
})

test('file cards use the same resolved values in both plain and rich panel previews',()=>{
  const item={file:'Demo.cs',descriptionPlain:'7',descriptionUpgraded:'9',descriptionRich:'[blue]7[/blue]',descriptionUpgradedRich:'[green]9[/green]'}
  assert.deepEqual([false,true].map(u=>plainCardText(item,u)),['7','9'])
  assert.deepEqual([false,true].map(u=>richCardText(item,u)),[item.descriptionRich,item.descriptionUpgradedRich])
  assert.equal(richCardText({...item,uid:'draft',studioPreview:true},true),item.descriptionUpgradedRich)
  assert.equal(richCardText({...item,descriptionRich:'',descriptionUpgradedRich:''},true),'')
})

test('only card declarations supply keys; comments, local constants and multiplier bodies are inert',async()=>{
  const item=await card(`new CalculationBaseVar(7), new ExtraDamageVar(1), new CalculationExtraVar(2),
    new CalculatedDamageVar(ValueProp.Move).WithMultiplier((x,y)=>{var other=new CalculatedBlockVar(ValueProp.Move);return 1;}),
    new CalculatedVar(TitleKey).WithMultiplier(Count)`, 'DynamicVars.CalculationBase.UpgradeValueBy(2);',
    `// new DynamicVar("CalculatedDamage",99)
     private const string TitleKey="Total";
     void Other(){const string TitleKey="Other"; new DynamicVar("CalculationBase",88);}`)
  assert.deepEqual(values(item,'{CalculatedDamage} {Total} {CalculatedBlock}'),['7 7 计算格挡','9 9 计算格挡'])
  assert.equal(item.dynamicVars.some(v=>v.name==='Other'),false)
})

test('unlocalized cards use a declared calculated amount instead of a missing native zero',async()=>{
  const item=await card(`new CalculationBaseVar(7), new ExtraDamageVar(1), new CalculatedDamageVar(ValueProp.Move).WithMultiplier(Count)`,
    'DynamicVars.CalculationBase.UpgradeValueBy(2);','private const CardType type=CardType.Attack;')
  assert.deepEqual(values(item,fallback(item)),['造成7点伤害。','造成9点伤害。'])
  const guard=await card('new CalculationBaseVar(4), new CalculationExtraVar(1), new CalculatedBlockVar(ValueProp.Move).WithMultiplier(Count)')
  assert.equal(resolve(fallback(guard),guard,false),'获得4点格挡。')
})

test('draft text keeps the sign of inverseDiff and the untargeted alternative',()=>{
  const item={descriptionManual:true,description:'{IsTargeting:目标|减少}{ExtraDamage:inverseDiff()}',dynamicVars:[{key:'ExtraDamage',value:3,upgrade:-1}]}
  assert.deepEqual([false,true].map(u=>plainCardText(item,u)),['减少3','减少2'])
})

test('other cards and multiplier temporaries cannot supply native amounts or upgrades',async()=>{
  const item=await card('new DamageVar(4,ValueProp.Move),new CalculationBaseVar(6),new CalculatedBlockVar(ValueProp.Move).WithMultiplier((x,y)=>{var tmp=new CardsVar(71);return 2;})',
    'this.DynamicVars.Damage.UpgradeValueBy(2); other.DynamicVars.Damage.UpgradeValueBy(90);',
    '// new EnergyVar(72)\nvoid Elsewhere(){new BlockVar(73,ValueProp.Move);}')
  assert.deepEqual([item.damage,item.upgradeDamage,item.cards,item.energy,item.block],[4,2,0,0,0])
  assert.deepEqual(values(item,'{Damage} {CalculatedBlock}'),['4 6','6 6'])
})
