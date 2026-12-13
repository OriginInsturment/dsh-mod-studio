import test from 'node:test'
import assert from 'node:assert/strict'
import {scanSources} from './card-scan-fixture.mjs'

async function scan(body){
  const {items}=await scanSources({'Demo.cs':`public class Demo : CardModel { ${body} }`})
  return items.find(item=>item.kind==='card')
}

test('cards without CanonicalVars retain named native amounts in the top-level fields',async()=>{
  const item=await scan(`void Init() {
    DynamicVars.Add(new DynamicVar("Damage",9m));
    DynamicVars.Add(new DynamicVar("Block",4m));
    DynamicVars.Add(new DynamicVar("Cards",2m));
    DynamicVars.Add(new DynamicVar("Energy",1m));
  }`)
  assert.deepEqual([item.damage,item.block,item.cards,item.energy],[9,4,2,1])
})

test('legacy native amounts keep signed literals rather than falling back to an unsigned match',async()=>{
  const item=await scan(`void Init() {
    DynamicVars.Add(new DamageVar(-3m,ValueProp.Move));
    DynamicVars.Add(new BlockVar(5m,ValueProp.Move));
  }`)
  assert.equal(item.damage,-3)
  assert.equal(item.block,5)
})

test('an explicit declaration still excludes unrelated amounts and other cards’ upgrades',async()=>{
  const item=await scan(`protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(2m)];
    void Elsewhere(){ new DamageVar(99m,ValueProp.Move); new BlockVar(98m,ValueProp.Move); }
    protected override void OnUpgrade() {
      this.DynamicVars.Cards.UpgradeValueBy(1m);
      other.DynamicVars.Cards.UpgradeValueBy(97m);
    }`)
  assert.deepEqual([item.damage,item.block,item.cards,item.upgradeCards],[0,0,2,1])
  assert.equal(item.hasAttack,false)
  assert.equal(item.hasBlock,false)
})
