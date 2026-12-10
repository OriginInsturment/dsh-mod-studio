import test from 'node:test'
import assert from 'node:assert/strict'
import {equipmentCatalog} from '../src/equipment-catalog.mjs'

const sources = [
  {file:'Tags.cs',text:'enum KitPoolTag { General, Weapon = 2, Staff, OneHandWeapon, }'},
  {file:'Index.cs',text:`static class KitCatalog {
    Dictionary<KitPoolTag, HashSet<Type>> index;
    void Scan(){ if (!card.IncludeInEquipmentCatalog) continue; }
    void ResolvePools() {
      pools.Add(equipmentCard.RequiredEquipmentKind.ToPoolTag());
      foreach (KitPoolTag pool in card.SupplementalEquipmentPools) { pools.Add(pool); }
    }
  }`},
  {file:'Map.cs',text:`static KitPoolTag ToOneHandPoolTag(this KitKind kind) =>
    kind switch { KitKind.Sword => KitPoolTag.OneHandWeapon };
    static KitPoolTag ToPoolTag(this KitKind kind) {
      return kind switch { KitKind.Sword => KitPoolTag.Weapon, _ => KitPoolTag.General };
    }`}
]
const model = {className:'Gear',kind:'cardBase',abstract:true,block:`abstract class Gear(
    int cost, KitKind requiredEquipmentKind) : CardModel(cost), IEquipmentCard {
    public KitKind RequiredEquipmentKind {get;} = requiredEquipmentKind;
  }`}
const card = (block,base='Gear')=>({className:'Example',kind:'card',base,block})

test('embedded catalog follows registered mappings and supplemental tags, not activation tags',()=>{
  const a=card('Example() : base(1,\n KitKind.Sword) {}')
  const b=card('override IEnumerable<KitPoolTag> SupplementalEquipmentPools => [KitPoolTag.General];','Plain')
  const c=card('Example() : base(1, KitKind.Sword) {} override bool IncludeInEquipmentCatalog => false;')
  const run=Function('return ('+equipmentCatalog.toString()+')')()
  const {members,pools}=run([a,b,c,model],sources)
  assert.deepEqual([...members],[[a,['KitPoolTag.Weapon']],[b,['KitPoolTag.General']]])
  assert.deepEqual(pools.map(p=>p.label),['装备 · 通用','装备 · 武器','装备 · 法杖','装备 · 单持武器'])
  assert.ok(pools.every(p=>p.kind==='other'&&p.file==='Tags.cs'&&p.readOnly&&!p.unresolved))
})

test('dynamic arguments and unrelated enum references never imply membership',()=>{
  const a=card('Example() : base(1, flag ? KitKind.Sword : other) {}')
  const b=card('void Activate(){ Use(KitPoolTag.Staff); }','Plain')
  const {members,pools}=equipmentCatalog([model,a,b],sources)
  assert.equal(members.size,0)
  assert.ok(pools.some(p=>p.unresolved))
  assert.equal(equipmentCatalog([model,a],sources.slice(0,1)).pools.length,0)
})

test('activation helpers outside the registration method cannot reassign ownership',()=>{
 const list=sources.map(s=>({...s,text:s.text.replace('void ResolvePools()', 'void Activate(){ x.RequiredEquipmentKind.ToOneHandPoolTag(); } void ResolvePools()')}))
 const a=card('Example() : base(1, KitKind.Sword) {}')
 assert.deepEqual(equipmentCatalog([a,model],list).members.get(a),['KitPoolTag.Weapon'])
})

test('resolved parents win over ambiguous short names; property getters can opt out',()=>{
 const first=card('Example():base(1,KitKind.Sword){}')
 const second=card('Example():base(1,KitKind.Sword){} override bool IncludeInEquipmentCatalog {get => false;}')
 const {members}=equipmentCatalog([model,{...model},first,second],sources,item=>item.base?model:null)
 assert.deepEqual(members.get(first),['KitPoolTag.Weapon'])
 assert.ok(!members.has(second))
})
