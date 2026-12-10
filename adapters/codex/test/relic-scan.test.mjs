import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {transformRelics} from '../src/relic-scan.mjs'

const upstream=(await fs.readFile(new URL('../../../index.js',import.meta.url),'utf8')).replace(/\r\n/g,'\n')
const source=transformRelics(upstream)
const section=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to))
const scan=Function('fs','path','isGeneratedSource','CODE_KINDS',[
  section('async function walkFiles(', 'async function findProjectRoot('),
  section('function interpolateAssetPath(', 'function parsePowerFields('),
  section('function classify(', 'function field('),
  'return scanProject'
].join('\n'))(fs,path,()=>false,['relic'])

async function relic(t,body,base='CustomRelicModel',attr='[Pool(typeof(DemoPool))]'){
  const root=await fs.mkdtemp(path.join(tmpdir(),'studio-relic-'))
  t.after(()=>fs.rm(root,{recursive:true,force:true}))
  await fs.writeFile(path.join(root,'Fixture.cs'),attr+'\npublic sealed class Fixture : '+base+'\n{\n'+body+'\n}')
  const {items}=await scan(root,'Demo')
  assert.equal(items[0].kind,'relic')
  return items[0]
}

test('an unimplemented relic has no inferred trigger, rarity or effect',async t=>{
  const x=await relic(t,`
    // public override Task AfterObtained() => new CardsVar(8);
    /* public override RelicRarity Rarity => RelicRarity.Rare;
       public override Task AfterCombatVictory() { PlayerCmd.GainGold(); } */
    string s = @"override Task AfterPlayerTurnStart() => new EnergyVar(1);";
    string raw = """public override Task BeforeCombatStart() {}""";
    void Helper(){ base.AfterPlayerTurnStart(context, player); }
    bool IsRare() => other.Rarity == RelicRarity.Rare;
  `)
  assert.equal(x.timing,null)
  assert.equal(x.rarity,null)
  assert.deepEqual(x.hooks,[])
  assert.deepEqual(x.timings,[])
  assert.equal(x.effect,'none')
  assert.deepEqual(x.dynamicVars,[])
})

test('handwritten relics retain distinct overrides and only a direct rarity getter',async t=>{
  const x=await relic(t,`
    bool IsCommon() => other.Rarity == RelicRarity.Common;
    public override RelicRarity Rarity { get { return RelicRarity.Uncommon; } }
    public override async Task BeforeCombatStart() { await DoSomething(); }
    public override Task AfterCombatVictory(CombatRoom room) => Task.CompletedTask;
    public override Task AfterCombatEnd() => Task.CompletedTask;
    public override decimal ModifyMaxEnergy(Player player) => 1;
  `,'MegaCrit.Sts2.Core.Models.RelicModel')
  assert.equal(x.rarity,'Uncommon')
  assert.equal(x.timing,'multiple')
  assert.deepEqual(x.timings,['combat-start','combat-victory','combat-end'])
  assert.deepEqual(x.hooks,['BeforeCombatStart','AfterCombatVictory','AfterCombatEnd','ModifyMaxEnergy'])
})

test('conditional rarity and unclassified hooks stay unresolved',async t=>{
  const x=await relic(t,`
    public override RelicRarity Rarity => flag ? RelicRarity.Event : RelicRarity.Shop;
    public override decimal ModifyMaxEnergy(Player player) => 1;
  `)
  assert.equal(x.rarity,null)
  assert.equal(x.timing,null)
  assert.deepEqual(x.hooks,['ModifyMaxEnergy'])
})

for(const [name,timing] of [['AfterObtained','pickup'],['AfterPlayerTurnStart','turn-start'],['AfterCombatVictory','combat-victory']]){
  test('generated declaration survives scanning: '+timing, async t=>{
    const x=await relic(t,`
      public override RelicRarity Rarity => RelicRarity.Starter;
      public override RelicAssetProfile AssetProfile => new(IconPath: "res://Demo/icon.png");
      protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(2), new DynamicVar("Count", 3)];
      public override async Task ${name}() { await Action(); }
    `,'ModRelicTemplate','[RegisterRelic(typeof(DemoPool))]\n[RegisterCharacterStarterRelic(typeof(Demo))]')
    assert.equal(x.timing,timing)
    assert.deepEqual(x.timings,[timing])
    assert.equal(x.rarity,'Starter')
    assert.equal(x.icon,'res://Demo/icon.png')
    assert.equal(x.pool,'DemoPool')
    assert.equal(x.starter,true)
    assert.equal(x.effect,'draw')
    assert.deepEqual(x.dynamicVars,[{name:'Cards',value:2},{name:'Count',value:3}])
  })
}

test('literal paths and named dynamic variables survive while fake hooks in strings do not',async t=>{
  const x=await relic(t,`
    public override string PackedIconPath => @"res://Demo/picture.png";
    protected override IEnumerable<DynamicVar> CanonicalVars => [new DynamicVar("计数", 4)];
    string sample = "res://example/override Task AfterObtained()";
    string text = "PlayerCmd.GainEnergy";
    public override Task AfterCardDrawn(CardModel card) => Task.CompletedTask;
    public override Task AfterCardPlayed(CardPlay play) => Task.CompletedTask;
    public override Task AfterDamageReceived() => Task.CompletedTask;
  `)
  assert.deepEqual(x.timings,['card-drawn','card-played','damage-taken'])
  assert.equal(x.effect,'none')
  assert.equal(x.icon,'res://Demo/picture.png')
  assert.deepEqual(x.dynamicVars,[{name:'计数',value:4}])
})

test('fallback prose never invents a trigger or overrides localized prose',()=>{
  const fallback=Function('relicSpec','semanticDescriptionLines',
    section('function fallbackRelicText(', 'function fallbackPotionText(')+';return fallbackRelicText')(
    item=>({...item,timing:item.timing||'turn-start'}),()=>[])
  for(const timing of [undefined,null,'combat-start','combat-end','multiple','card-played']){
    assert.equal(fallback({timing,effect:'draw'}),'')
  }
  assert.equal(fallback({timing:'pickup',effect:'draw'}),'')
  assert.equal(fallback({timing:'turn-start',effect:'heal'}),'')
  assert.equal(fallback({timing:'turn-start',effect:'draw',hooks:['AfterSideTurnStart']}),'')
  assert.match(fallback({timing:'turn-start',effect:'draw'}),/^每回合开始时/)
  assert.match(fallback({timing:'pickup',effect:'gold'}),/^拾取时/)
  assert.match(fallback({timing:'combat-victory',effect:'heal'}),/^战斗胜利后/)
  assert.match(source,/const rawDescription = localizedDescription \|\| fallback/)
})

test('automatic draft descriptions use the chosen timing on client and server',async()=>{
  const {transformClient}=await import('../src/transform-client.mjs')
  const panel=transformClient(await fs.readFile(new URL('../../../client.js',import.meta.url),'utf8'))
  const client=Function('powerMeta',panel.slice(panel.indexOf('function generateRelicDescription('),panel.indexOf('function resolveLocalConditional('))+';return generateRelicDescription')(()=>({label:'状态'}))
  const server=Function('relicSpec','semanticDescriptionLines',section('function fallbackRelicText(', 'function keywordLocKeyEntries(')+';return generatedDraftDescription')(x=>x,()=>[])
  for(const [effect,timing,prefix] of [['draw','pickup','拾取时'],['energy','combat-victory','战斗胜利后'],['heal','turn-start','每回合开始时']]){
    const draft={effect,timing,value:2}
    assert.ok(client(draft).startsWith(prefix))
    assert.equal(server('relics',draft),client(draft))
  }
})
