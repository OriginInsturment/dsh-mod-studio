import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectFields,patchFields} from '../src/entry-fields.mjs'

const file='Scripts/Wisp.cs',parent='Scripts/Sky.cs',locale='Demo/localization/zhs/cards.json'
const base='namespace Demo.Cards; public abstract class Sky : CustomCardModel { protected Sky(int n, CardType t, CardRarity r, TargetType a, bool show = true, bool add = true):base(n,t,r,a,show,add) {} public override string PortraitPath => "image"; }'
const source=`namespace Demo.Cards;
class Wisp : Sky {
  private const int price = 1;
  private const CardType style = CardType.Skill;
  private const CardRarity rarity = CardRarity.Rare;
  private const TargetType aim = TargetType.Self;
  public Wisp():base(price,style,rarity,aim,true){}
  protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6m, ValueProp.Move), new PowerVar<Frost>(3), new PowerVar<Haze>(8)];
  protected override void OnUpgrade() {
    base.OnUpgrade();
    DynamicVars.Power<Frost>().UpgradeValueBy(4m);
    DynamicVars.Damage.UpgradeValueBy(2);
  }
}`
const title='locale:zhs:DEMO-WISP.title',desc='locale:zhs:DEMO-WISP.description'
const description='得到{Frost:diff()}[img]res://f.png[/img], 造成{Damage:diff()}点[gold]伤害[/gold].'
const sample=(code=source,ancestor=base)=>({
  ref:{kind:'cards',file,className:'Wisp',namespace:'Demo.Cards',projectNamespace:'Demo',library:'base',localizationKey:'DEMO-WISP',baseFiles:[parent]},
  files:{[file]:code,[parent]:ancestor,[locale]:JSON.stringify({'DEMO-WISP.title':'雾','DEMO-WISP.description':description})},modId:'Demo'
})
const values=async input=>Object.fromEntries((await inspectFields(input)).fields.filter(f=>!f.readOnly).map(f=>[f.key,f.value]))
const patch=(input,values)=>patchFields({...input,values})

test('constructor forwarding, separate power upgrades and unchanged parent file',async()=>{
  const input=sample()
  const fields={Cost:1,Type:'Skill',Rarity:'Rare',Target:'Self',Damage:6,UpgradeDamage:8,'Power.Frost':3,'UpgradePower.Frost':7,'Power.Haze':8,[title]:'雾',[desc]:description}
  assert.deepEqual(await values(input),fields)
  const edits={Cost:2,Target:'AnyEnemy',Damage:7,'Power.Frost':4,'UpgradePower.Frost':6,[desc]:description.replace('得到','获得')}
  const {files}=await patch(input,edits)
  assert.deepEqual(files,{...input.files,[file]:source.replace('price = 1','price = 2').replace('TargetType.Self','TargetType.AnyEnemy').replace('DamageVar(6m','DamageVar(7m').replace('Frost>(3)','Frost>(4)').replace('By(4m)','By(2m)'),[locale]:input.files[locale].replace('得到','获得')})
  assert.deepEqual(await values({...input,files}),{...fields,...edits,UpgradeDamage:9})
  for(const wrong of ['f.png','Frost:diff()','[gold]'])await assert.rejects(patch(input,{[desc]:description.replace(wrong,'xyz')}))
  await assert.rejects(patch(input,{'UpgradePower.Frost':2}))
})
test('unknown or non-transparent inheritance locks source, not the exact verified locale',async()=>{
  for(const ancestor of ['',base.replace('Demo.Cards','Other'),base.replace('n,t,r','n,r,t'),base.replace('base(n','base(n+1'),
    base.replace('show,add','add,show'),base.replace('CustomCardModel','Alien'),base.replace('{}','{ Tune(); }'),
    base.replace('{}','{} protected override void OnUpgrade() { Tune(); }'),base+' class Sky {}',base.replace('bool add = true','bool add')]){
    const input=sample(source,ancestor)
    assert.deepEqual(await values(input),{[title]:'雾',[desc]:description},ancestor)
  }
  const input=sample(source,'')
  assert.equal((await patch(input,{[title]:'雨'})).files[file],source)
  await assert.rejects(patch(input,{Cost:3}))
  assert.deepEqual(await values({...input,ref:{...input.ref,localizationKey:'DEMO-MIST'}}),{})
})
test('unrelated recognized upgrades are independent; shared values or conditional upgrades stay locked',async()=>{
  const other=sample(source.replace('new DamageVar','new CardsVar(1), new DamageVar')
    .replace('base.OnUpgrade();','base.OnUpgrade(); DynamicVars.Cards.UpgradeValueBy(1);'))
  assert.equal((await values(other)).UpgradeDamage,8)
  const input=sample(source.replace('By(4m)','By(Shared)').replace('private const int price','public int Extra => price; private const int price'))
  assert.equal((await values(input)).UpgradeDamage,8)
  for(const key of ['Cost','Power.Frost','UpgradePower.Frost'])await assert.rejects(patch(input,{[key]:9}))
  for(const bad of [source.replace('DynamicVars.Damage','if (flag) DynamicVars.Damage'),source.replace('base.OnUpgrade();','Tune();'),source.replace('new PowerVar<Haze>','new PowerVar<Frost>')]){
    await assert.rejects(patch(sample(bad),{[bad.includes('PowerVar<Haze>')?'Damage':'Power.Frost']:9}))
  }
})

test('each hop in a chain must match by namespace, declaration, arity and order',async()=>{
  const other='Scripts/Cloud.cs'
  const input=sample(source,base.replace('CustomCardModel','Cloud'))
  input.ref.baseFiles.push(other)
  input.files[other]=base.replaceAll('Sky','Cloud')
  assert.equal((await values(input)).Cost,1)
  const reversed={...input,ref:{...input.ref,baseFiles:[other,parent]}}
  assert.equal((await values(reversed)).Cost,undefined)
  for(const text of [input.files[other].replace('CustomCardModel','Sky'),input.files[other].replace('int n','long n'),
    input.files[other].replace('bool add = true','bool add = true, bool extra = false')]){
    await assert.rejects(patch({...input,files:{...input.files,[other]:text}},{Cost:3}))
  }
})

test('reject overlapping variable identities and unknown upgrade receivers',async()=>{
  for(const code of [source.replace('PowerVar<Haze>', 'PowerVar<Damage>'),
    source.replace('DynamicVars.Damage','DynamicVars.Alias'),
    source.replace('DynamicVars.Damage','DynamicVars.Power<Mist>()')]){
    await assert.rejects(patch(sample(code),{Damage:9}))
  }
})

test('an unverified scan blocks even framework-looking direct bases',async()=>{
  const input=sample(source.replace(': Sky',': CardModel'))
  input.ref.baseFiles=[]
  input.ref.unverifiedParent=true
  await assert.rejects(patch(input,{Cost:3}))
  assert.deepEqual(await values(input),{[title]:'雾',[desc]:description})
})

test('non-editable variable declarations still reserve their runtime keys',async()=>{
  const withExtra=expr=>sample(source.replace('new PowerVar<Haze>(8)','new '+expr))
  for(const expr of ['DynamicVar(typeof(Frost).Name,8)','DynamicVar(nameof(Frost),8)','PowerVar<Demo.Frost>(8)',
    'Core.PowerVar<Frost>(8)','DynamicVar("Frost",8)']){
    const input=withExtra(expr)
    const editable=await values(input)
    assert.equal(editable['Power.Frost'],undefined,expr)
    assert.equal(editable['UpgradePower.Frost'],undefined,expr)
    assert.equal(editable.UpgradeDamage,8,expr)
  }
  await assert.rejects(patch(withExtra('DynamicVar(nameof(Frost),8)'),{'UpgradePower.Frost':12}))
  assert.equal((await values(withExtra('DynamicVar(nameof(Mist),8)')))['Power.Frost'],3)
  const unknown=await values(withExtra('DynamicVar(Key(),8)'))
  assert.equal(unknown['Power.Frost'],undefined)
  assert.equal(unknown.Damage,undefined)
  assert.equal(unknown.Cost,1)
})

test('unknown inheritance cannot disambiguate competing scanner locale prefixes across languages',async()=>{
  const input=sample(source,'')
  const lang='Demo/localization/eng/cards.json'
  for(const prefix of ['DEMO_CARD_WISP','DEMO_WISP','WISP']){
    input.files[lang]=JSON.stringify({[prefix+'.description']:'Rival'})
    assert.deepEqual(await values(input),{},prefix)
  }
  await assert.rejects(patch(input,{[title]:'雨'}))
  input.files[lang]='{"DEMO-WISP.title":"Frost","DEMO_CARD_OTHER.title":"Other"}'
  assert.equal((await values(input))[title],'雾')
})
