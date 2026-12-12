import test from 'node:test'
import assert from 'node:assert/strict'
import {scanSources} from './card-scan-fixture.mjs'
import {cardValues} from '../src/card-values.mjs'

test('named Cards and Energy and target-typed DynamicVar keep independent values in the gallery after edits',async()=>{
  const text=`public class Demo : CardModel {
    void Before(){var bogus=new CardsVar("SkillCard",99);}
    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar("SkillCard",1),
      new EnergyVar(2),new EnergyVar("NextTurn",2),new("Spent",2)];
    protected override void OnUpgrade() { DynamicVars["Spent"].UpgradeValueBy(-1); }
    void Other(){var n=new("Other",8);}
  }`
  const scan=async source=>(await scanSources({'Demo.cs':source})).items.find(x=>x.kind==='card')
  const before=await scan(text)
  const values=c=>Object.fromEntries(c.dynamicVars.map(v=>[v.name,[v.value,v.value+(c.varUpgrades[v.name]||0)]]))
  assert.deepEqual(values(before),{SkillCard:[1,1],Energy:[2,2],NextTurn:[2,2],Spent:[2,1]})
  const {rows}=cardValues(text,before,[])
  const edited=cardValues(text,before,[],rows.filter(r=>r.name!=='Energy').map(({id},i)=>({id,before:5+i,after:8+i})))
  assert.deepEqual(values(await scan(edited.text)),{SkillCard:[5,8],Energy:[2,2],NextTurn:[6,9],Spent:[7,10]})
})

test('gallery uses declarations, not comments or temporary variables, and understands spaced and indexed upgrades',async()=>{
  const text=`public class Demo : CardModel {
    // previous: new CardsVar(99)
    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(4),new DamageVar(8,ValueProp.Move)];
    protected override void OnUpgrade() { DynamicVars.Cards .UpgradeValueBy(2); DynamicVars[DamageVar.defaultName].UpgradeValueBy(3); }
    void Other(){ DynamicVars.Damage.UpgradeValueBy(99); }
  }`
  const [c]=(await scanSources({'Demo.cs':text})).items
  assert.deepEqual([c.cards,c.upgradeCards,c.damage,c.upgradeDamage],[4,2,8,3])
  assert.deepEqual({...c.varUpgrades},{Cards:2,Damage:3})
})

test('hit count truncates after decimal addition, not a binary rounding error',async()=>{
  const [c]=(await scanSources({'Demo.cs':`public class Demo : CardModel {
    protected override IEnumerable<DynamicVar> CanonicalVars => [new CalculationBaseVar(1.4m),new CalculatedHitCountVar("Hits")];
    protected override void OnUpgrade() { DynamicVars.CalculationBase.UpgradeValueBy(-0.4m); }
  }`})).items
  assert.equal(c.varUpgrades.Hits,0)
})
