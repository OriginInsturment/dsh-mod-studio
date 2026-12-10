import test from 'node:test'
import assert from 'node:assert/strict'
import {scanSources} from './card-scan-fixture.mjs'
test('resolve multiline primary constructors, indirect and qualified custom bases before parsing cards',async()=>{
 const scan=await scanSources({
  'Cards.cs':`namespace Example.Cards;
[Pool(typeof(Example.HeroPool))]
public sealed class Winter : Example.Types.StaffCard, IFrost {
 public Winter() : base(2,CardType.Attack, CardRarity.Rare, TargetType.AnyEnemy){}
}
public sealed class Echo : StaffCard, IExtra { }
public class CardHelper { }
public abstract class A : B {}
public abstract class B : A {}
public class Loop : B {}
// public class Fake : CustomCardModel {}
/* public class Another : CustomCardModel {} */
public class Factory { string label = "class Decoy : CustomCardModel"; }`,
  'Models.cs':`namespace Example.Types;
public abstract class StaffCard(
 int cost, CardType type, CardRarity rarity, TargetType target
) : CommonCard(cost,type,rarity,target), IStaff {}
public abstract class CommonCard(
 int cost, CardType type, CardRarity rarity, TargetType target,
 bool show = true)
 : BaseLib.Abstracts.CustomCardModel(cost, type, rarity, target, show) {}`,
  'Pools.cs':`public sealed class HeroPool : CustomCardPoolModel {
 protected override CardModel[] GenerateAllCards() => base.GenerateAllCards().Where(x=>x is not IExtra).ToArray();
}`
 })
 const cards=scan.items.filter(x=>x.kind==='card'&&!x.abstract)
 assert.deepEqual(cards.map(x=>x.className),['Winter','Echo'])
 assert.deepEqual([cards[0].cost,cards[0].type,cards[0].pool],[2,'Attack','HeroPool'])
 assert.ok(!scan.items.some(x=>['Fake','Another','Decoy'].includes(x.className)))
 assert.ok(scan.items.every(x=>typeof x.block!=='string'))
})
test('custom card pools: inherit registration, recognize multiple explicit pools and filter exclusions',async()=>{
 const {items}=await scanSources({'a.cs':`
[Pool(typeof(MainPool))]
public abstract class Root : CustomCardModel {}
public abstract class Nested : Root {}
public class FromParent : Nested {}
[Pool(typeof(MainPool))]
[Pool(typeof(RarePool))]
public class Many : Nested {}
[Pool(typeof(MainPool))]
public class Bonus : Nested, IFollowUp {}
public class MainPool : CustomCardPoolModel {
 protected override CardModel[] GenerateAllCards() { return base.GenerateAllCards().Where(static card => card is not IFollowUp).ToArray(); }
}
public class RarePool : CustomCardPoolModel {}
`})
 const card=name=>items.find(x=>x.className===name)
 assert.deepEqual(card('FromParent').pools,['MainPool'])
 assert.deepEqual(card('Many').pools,['MainPool','RarePool'])
 assert.equal(card('Bonus').pool,null)
 assert.deepEqual(card('Bonus').excludedPools,['MainPool'])
})

test('pool lists are not inferred from names, comments, unrelated predicates or ambiguous bases',async()=>{
 const {items}=await scanSources({
  'a.cs':'namespace First;\npublic abstract class Same : CustomCardModel {}',
  'b.cs':'namespace Other;\npublic class Same {}',
  'c.cs':`namespace Demo;
public class Unsure : Same {}
public class NamedCard : First.Same, IHidden {}
public class SeparatePool : CustomCardPoolModel {
  protected override CardModel[] GenerateAllCards() => [ModelDb.Card<NamedCard>()];
  private void Debug() { cards.Where(c => c is not IHidden); }
}
public class Untouched : CardModel {}
`})
 assert.equal(items.find(i=>i.className==='Unsure').kind,'other')
 assert.deepEqual(items.find(i=>i.className==='NamedCard').pools,['SeparatePool'])
 assert.deepEqual(items.find(i=>i.className==='Untouched').pools,[])
})

test('custom card tags are metadata, not enrollment in a runtime pool',async()=>{
 const {items}=await scanSources({'a.cs':`
public static class FrostTypes {
 [CustomEnum] public static CardTag Sky;
}
public class Marker : CustomCardModel {
 protected override HashSet<CardTag> CanonicalTags => [FrostTypes.Sky, CardTag.Strike, NotATag.X];
}
`})
 const card=items.find(x=>x.className==='Marker')
 assert.deepEqual(card.customTags,['FrostTypes.Sky'])
 assert.deepEqual(card.pools,[])
})

test('numeric block survives scanner cleanup and only direct forwarding variables carry base values',async()=>{
 const {items}=await scanSources({'a.cs':`
public class PlainDamage : DamageVar {
 public PlainDamage(decimal amount, ValueProp props) : base(amount, props) {}
}
public class ScaledBlock : BlockVar {
 public ScaledBlock(decimal amount, ValueProp props) : base(amount*2, props) {}
}
public class Shield : CustomCardModel {
 protected override IEnumerable<DynamicVar> CanonicalVars => [new PlainDamage(7, prop), new BlockVar(4, prop)];
}
public class Special : CustomCardModel {
 protected override IEnumerable<DynamicVar> CanonicalVars => [new ScaledBlock(3, prop)];
}
`})
 const card=items.find(x=>x.className==='Shield')
 assert.equal(card.damage,7)
 assert.equal(card.block,4)
 assert.equal(items.find(x=>x.className==='Special').block,0)
})

test('pool comparisons and predicates are not positive registrations',async()=>{
 const {items}=await scanSources({'a.cs':`
public class Unlisted : CustomCardModel {}
[Pool(typeof(Filtered))]
public class ExplicitlyExcluded : CustomCardModel {}
public class Derived : ExplicitlyExcluded {}
public class Filtered : CustomCardPoolModel {
 protected override CardModel[] GenerateAllCards() => base.GenerateAllCards().Where(c => c.GetType() != typeof(ExplicitlyExcluded)).ToArray();
}
public class Ignore : CustomCardPoolModel {
 protected override CardModel[] GenerateAllCards() => base.GenerateAllCards().Where(c => c.GetType() != typeof(Unlisted)).ToArray();
}
public class Good : TypeListCardPoolModel {
 protected override Type[] CardTypes => new Type[] { typeof(Unlisted) };
}
`})
 assert.deepEqual(items.find(x=>x.className==='Unlisted').pools,['Good'])
 assert.deepEqual(items.find(x=>x.className==='Derived').pools,['Filtered'])
 assert.deepEqual(items.find(x=>x.className==='ExplicitlyExcluded').excludedPools,['Filtered'])
})

test('a split base cannot become a generator target; qualified membership never crosses namespaces',async()=>{
 const {items}=await scanSources({
 'a.cs':'namespace One;\npublic abstract class BadBase :\n CustomCardModel { protected BadBase(string value){} }\npublic class Same : BadBase {}',
 'b.cs':'namespace Two;\npublic class Same : CustomCardModel {}',
 'p.cs':'namespace Other;\npublic class Explicit : CustomCardPoolModel { public override CardModel[] GenerateAllCards()=>[ModelDb.Card<One.Same>()]; }'
 })
 assert.equal(items.find(x=>x.className==='BadBase').generatorBase,null)
 assert.deepEqual(items.filter(x=>x.className==='Same').map(x=>x.pools),[['Explicit'],[]])
})

test('new multiline pool discovery stays read-only and cannot displace an existing generator default',async()=>{
 const {items}=await scanSources({'Pools.cs':'public class Extra :\n CustomCardPoolModel {}\npublic class Main : CustomCardPoolModel {}'})
 assert.deepEqual(items.filter(x=>x.kind==='pool').map(x=>x.className),['Extra','Main'])
 assert.deepEqual(items.filter(x=>x.kind==='pool'&&!x.readOnlyPool).map(x=>x.className),['Main'])
})
