import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {workflowFixture} from './fixtures.mjs'
const cases=[
 ['character','Hero','CustomCharacterModel','public override int StartingHp => 70;','StartingHp',75,'70','75'],
 ['cards','Scout','CustomCardModel','public Scout() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) {} protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(6, ValueProp.Move)]; protected override void OnUpgrade(){ DynamicVars.Damage.UpgradeValueBy(3); }','Damage',8,'(6,','(8,'],
 ['powers','Spark','CustomPowerModel','public override int MaxStacks => 5;','MaxStacks',8,'5','8'],
 ['relics','Seal','CustomRelicModel','public override async Task BeforeCombatStart(){await CreatureCmd.GainBlock(Owner.Creature, 3, ValueProp.Move, null, false);} public override async Task AfterTurnStart(){await CreatureCmd.GainBlock(Owner.Creature, 3, ValueProp.Move, null, false);}','BeforeCombatStart.Block',4,'3','4'],
 ['potions','Dew','CustomPotionModel','public override TargetType Target => TargetType.Self;','Target','AnyEnemy','Self','AnyEnemy'],
 ['events','Crossroads','ModEventTemplate','protected override IReadOnlyList<EventOption> GenerateInitialOptions() => [new EventOption(this, Pay, InitialOptionKey("PAY"))]; private async Task Pay() { await PlayerCmd.LoseGold(9, Owner); OpenNext(); }','Pay.GoldCost',10,'9','10'],
 ['enchantments','Glow','ModEnchantmentTemplate','public override int BonusDamage => 4;','BonusDamage',5,'4','5'],
 ['ancient','Traveler','CustomAncientModel','public override int OptionWeight => 2;','OptionWeight',3,'2','3'],
 ['monster','Wolf','CustomMonsterModel','public override int MinInitialHp => 40; public override int MaxInitialHp => 50;','MinInitialHp',41,'40','41'],
 ['orb','Sun','CustomOrbModel','public override decimal PassiveVal => 3m; public override decimal EvokeVal => 7m;','PassiveVal',5,'3m','5m'],
 ['variables','Fog','DynamicVar','public const string Key="FogCount"; public Fog(decimal amount = 4m) : base(Key, amount) {}','DefaultValue',5,'4m','5m'],
 ['mechanism','Echo','','private const int EchoCount = 4; public int Count() => EchoCount;','parameter.EchoCount',6,'4','6']
]
test('12 entry kinds: real host read → scoped diff → write → read back → undo; invalid edits leave original bytes intact',async t=>{
  const {host,project}=await workflowFixture()
  const call=async(action,payload={})=>(await host.dispatch(action,{projectRoot:project,modId:'ExampleMod',...payload})).body
  const ok=async(...args)=>{const b=await call(...args);assert.ok(b.ok,b.error?.message);return b}
  const pathFor=name=>'Scripts/'+name+'.cs'
  const loc=async(name,values)=>{
    const file=path.join(project,'ExampleMod','localization','zhs',name+'.json')
    await mkdir(path.dirname(file),{recursive:true})
    await writeFile(file,JSON.stringify(values))
  }
  await loc('events',{'EXAMPLEMOD_EVENT_CROSSROADS.pages.INITIAL.options.PAY.title':'交费'})
  await loc('ancients',{'EXAMPLEMOD-TRAVELER.dialogues.INTRO.1':'见面'})
  await loc('static_hover_tips',{'EXAMPLEMOD-MIST.title':'薄雾','EXAMPLEMOD-MIST.description':'雾中'})
  for(const [,name,base,body] of cases)
    await writeFile(path.join(project,pathFor(name)),'public class '+name+(base?' : '+base:'')+' {\r\n  '+body+'\r\n  // external 3\r\n}\r\n')
  await ok('scan')
  const value={version:1,docs:[{id:'m',title:'示例',content:'回声机制',category:'设计'}],
    items:[{id:'echo',name:'回声机制',docId:'m',files:[pathFor('Echo')],kind:'mechanism',excerpt:'回声机制',line:1}]}
  await ok('project-design-save',{kind:'design',name:'workspace',value})
  for(const [kind,name,base,body,key,after,from,to] of cases)await t.test(kind,async()=>{
    const ref={kind,name,className:name,file:pathFor(name),
      ...(kind==='variables'?{key:'FOGCOUNT'}:{}),...(kind==='mechanism'?{designId:'echo',docId:'m'}:{})}
    const payload={ref,mode:'source'}
    const disk=()=>readFile(path.join(project,ref.file),'utf8')
    const original=await disk()
    const {fields,revision,warnings}=await ok('entry-read',payload)
    assert.ok(fields.find(f=>f.key===key&&!f.readOnly),JSON.stringify({fields,warnings}))
    assert.equal((await call('entry-preview',{...payload,revision,values:{[key]:'not-allowed'}})).ok,false)
    const preview=await ok('entry-preview',{...payload,revision,values:{[key]:after}})
    if(kind==='cards')assert.ok(preview.fieldChanges.some(c=>c.before===9&&c.after===11))
    assert.equal(await disk(),original)
    const result=await ok('entry-apply',{ref,token:preview.token,confirm:true})
    assert.equal(await disk(),original.replace(body,body.replace(from,to)))
    assert.equal((await ok('entry-read',payload)).fields.find(f=>f.key===key).value,after)
    await ok('entry-undo',{ref,undoId:result.undoId,confirm:true})
    assert.equal(await disk(),original)
  })
})
