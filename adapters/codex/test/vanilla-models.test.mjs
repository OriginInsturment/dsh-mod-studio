import test from 'node:test'
import assert from 'node:assert/strict'
import {indexModels} from '../src/vanilla-models.mjs'

const cs=(name,text)=>({path:'code/MegaCrit/sts2/Core/'+name+'.cs',text})
const locale=(name,text,lang='zhs')=>({path:'project/localization/'+lang+'/'+name+'.json',text})
const find=(rows,name)=>rows.find(r=>r.className===name)

test('intent prefix can differ from the enum name',()=>{
  const {rows}=indexModels([
    cs('MonsterMoves/Intents/IntentType','public enum IntentType { StatusCard }'),
    cs('MonsterMoves/Intents/StatusIntent','class StatusIntent : AbstractIntent { public override IntentType IntentType => IntentType.StatusCard;\n protected override string IntentPrefix => "STATUS"; }'),
    locale('intents','{"STATUS.title":"策略"}')
  ])
  assert.equal(rows.length,1)
  assert.equal(rows[0].name,'策略')
  assert.equal(rows[0].links[0].line,2)
})

test('card fields, base, registry, pool and bilingual text point at exact lines',()=>{
  const files=[
    cs('Models/Cards/LightningBurst',[
      '// class Phantom : CardModel {}',
      'public sealed class LightningBurst : CardModel {',
      '  string fake = "class Decoy : CardModel {}";',
      '  protected override bool HasEnergyCostX => true;',
      '  public override int CanonicalStarCost => 3;',
      '  public override IEnumerable<CardKeyword> CanonicalKeywords => new List<CardKeyword> { CardKeyword.Exhaust };',
      '  public LightningBurst() : base(0, CardType.Attack, CardRarity.Rare, TargetType.AllEnemies) {}',
      '}'].join('\r\n')),
    cs('Models/CardModel','public abstract class CardModel : AbstractModel {}'),
    cs('Models/AbstractModelSubtypes','\n private static readonly Type _t2 = typeof(LightningBurst);'),
    cs('Models/CardPools/StormPool','public sealed class StormPool : CardPoolModel {\n protected override CardModel[] GenerateAllCards(){\n return new[] { ModelDb.Card<LightningBurst>() };\n }\n}'),
    locale('cards','\uFEFF{\n "LIGHTNING_BURST.description":"[gold]{Damage}[/gold]",\n "LIGHTNING_BURST.title":"雷暴"}'),
    locale('cards','{"LIGHTNING_BURST.title":"Storm", "LIGHTNING_BURST.description":"Deal \\"damage\\"."}','eng')
  ]
  const {stats,rows,warnings}=indexModels(files)
  assert.deepEqual(warnings,[])
  assert.equal(stats.registered,1)
  assert.equal(rows.length,3)
  const card=find(rows,'LightningBurst')
  assert.equal(card.name,'雷暴')
  assert.equal(card.english,'Storm')
  assert.equal(card.line,2)
  assert.equal(card.description,'[gold]{Damage}[/gold]')
  assert.deepEqual([card.cost,card.stars,card.type,card.rarity,card.target],['X','3','Attack','Rare','AllEnemies'])
  assert.match(card.detail,/Exhaust/)
  assert.deepEqual(card.links.map(l=>l.line),[1,2,3,2,1,1,3])
  assert.equal(find(rows,'CardModel').kind,'abstract')
})

test('inheritance, explicit table and key overrides keep same-name models distinct',()=>{
  const {rows}=indexModels([
    cs('Models/Events/Actor','public class Actor : EventModel { public override string LocTable => "ancients"; }'),
    cs('Models/Relics/Actor','public class Actor : RelicModel { public override RelicRarity Rarity => RelicRarity.Rare; }'),
    cs('Models/Monsters/Segment','public abstract class Segment : MonsterModel { public override LocString Title => MonsterModel.L10NMonsterLookup("WORM.name"); }'),
    cs('Models/Monsters/Head','public class Head : Segment {}'),
    cs('Models/Badges/Medal','public class Medal : Badge { Medal():base(run, won, playerId, "MVP", requiresWin: true){} }'),
    cs('Models/Cards/Mocks/MockCard','public class MockCard : CardModel {}'),
    locale('ancients','{"ACTOR.title":"主角"}'),locale('relics','{"ACTOR.title":"面具"}'),
    locale('monsters','{"WORM.name":"节虫"}'),locale('badges','{"MVP.title":"勋章"}')
  ])
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
  assert.equal(rows.find(r=>r.group==='事件').name,'主角')
  assert.equal(rows.find(r=>r.group==='遗物').name,'面具')
  assert.equal(find(rows,'Head').name,'节虫')
  assert.equal(find(rows,'Medal').name,'勋章')
  assert.equal(find(rows,'MockCard').kind,'mock')
})

test('keywords, locale-only records, missing titles and malformed tables remain distinguishable',()=>{
  const {rows,warnings,stats}=indexModels([
    cs('Entities/Cards/CardKeyword','public enum CardKeyword {\n None, // Ignore,\n Innate, Exhaust = 9,\n}'),
    cs('Models/Cards/Unknown','public class Unknown : CardModel { /* : base(1,CardType.Attack,CardRarity.Common,TargetType.AnyEnemy) */ }'),
    locale('card_keywords','{"INNATE.title":"固有","INNATE.description":"开局", "OLD.title":"旧词"}'),
    locale('cards','{"UNKNOWN.title":"broken",}'),
    locale('cards','{"UNKNOWN.title":"Unknown"}','eng'),
    locale('events','{"CAVE.pages.ALL.options.EXIT.title":"离开"}')
  ])
  assert.equal(stats.enums,2)
  assert.equal(stats.localeOnly,1)
  assert.equal(stats.unmatched,1)
  assert.equal(warnings.length,1)
  assert.equal(rows.find(r=>r.name==='固有').line,3)
  assert.equal(rows.find(r=>r.kind==='locale').name,'旧词')
  assert.equal(find(rows,'Unknown').cost,undefined)
  assert.match(find(rows,'Unknown').detail,/未匹配中文名/)
  assert.match(rows.find(r=>r.name==='Exhaust').detail,/未关联文本/)
})

test('temporary powers resolve distinct origin titles and signed descriptions without running code',()=>{
  const {rows}=indexModels([
    cs('Models/Powers/TemporaryPower',[
      'public abstract class TemporaryPower : PowerModel {',
      ' protected virtual bool IsPositive => true;',
      ' public override LocString Title { get { AbstractModel originModel = OriginModel; throw new Exception(); } }',
      ' public override LocString Description => new LocString("powers", IsPositive ? "GAIN.description" : "LOSE.description");',
      '}'].join('\n')),
    cs('Models/Powers/RustPower','class RustPower : TemporaryPower { override bool IsPositive => false; override AbstractModel OriginModel => ModelDb.Card<Rust>(); }'),
    locale('cards','{"RUST.title":"锈蚀","RUST.description":"原卡牌描述"}'),
    locale('powers','{"GAIN.description":"获得","LOSE.description":"失去"}')
  ])
  const power=find(rows,'RustPower')
  assert.equal(power.name,'锈蚀')
  assert.equal(power.description,'失去')
  assert.equal(power.links.find(l=>l.label.includes('临时能力')).line,4)
})

test('potion pool can delegate its list to an epoch property',()=>{
  const {rows}=indexModels([
    cs('Models/PotionPools/StormPool','class StormPool : PotionPoolModel { override IEnumerable<PotionModel> GenerateAllPotions(){ return StormEpoch.Potions; } }'),
    cs('Timeline/Epochs/StormEpoch','class StormEpoch : EpochModel {\n override string Id => "WIND";\n public static List<PotionModel> Potions {\n get { return new() { ModelDb.Potion<WindPotion>() }; }\n }\n}'),
    cs('Models/Potions/WindPotion','class WindPotion : PotionModel {}')
  ])
  assert.equal(find(rows,'StormEpoch').key,'WIND')
  assert.equal(find(rows,'WindPotion').links.at(-1).line,4)
  assert.match(find(rows,'WindPotion').detail,/StormPool/)
})
