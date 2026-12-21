import test from 'node:test'
import assert from 'node:assert/strict'
import {cardValues} from '../src/vanilla-card-values.mjs'

test('Abrasive 反编译集合、显式能力提示和升级后的绝对值',()=>{
  const result=cardValues(`
    protected override IEnumerable<IHoverTip> ExtraHoverTips => new _003C_003Ez__ReadOnlyArray<IHoverTip>(new IHoverTip[2]{
      HoverTipFactory.FromPower<DexterityPower>(), HoverTipFactory.FromPower<ThornsPower>()
    });
    protected override IEnumerable<DynamicVar> CanonicalVars => new _003C_003Ez__ReadOnlyArray<DynamicVar>(new DynamicVar[2]{
      new PowerVar<ThornsPower>(4m), new PowerVar<DexterityPower>(1m)
    });
    protected override void OnUpgrade() { DynamicVars["ThornsPower"].UpgradeValueBy(2m); }
  `)
  assert.deepEqual(result,{values:{ThornsPower:4,DexterityPower:1},upgrades:{ThornsPower:6},powers:['DexterityPower','ThornsPower'],block:false,keywords:[]})
})

test('识别具名变量、组合 ValueProp、属性别名、字面量变化及明示的格挡',()=>{
  const result=cardValues(`
    public override bool GainsBlock => true;
    CanonicalVars => [new DamageVar(3m, ValueProp.Unblockable | ValueProp.Move),
      new BlockVar("BlockNextTurn", 5m, ValueProp.Move), new PowerVar<VulnerablePower>(2m),
      new CardsVar(3), new ExtraDamageVar(4m).FromOsty()];
    void OnUpgrade(){
      DynamicVars.Damage.UpgradeValueBy(1m);
      DynamicVars["BlockNextTurn"].UpgradeValueBy(2m);
      DynamicVars.Vulnerable.UpgradeValueBy(1m);
      DynamicVars.Cards.UpgradeValueBy(-1m);
    }
  `)
  assert.deepEqual(result,{
    values:{Damage:3,BlockNextTurn:5,VulnerablePower:2,Cards:3,ExtraDamage:4},
    upgrades:{Damage:4,BlockNextTurn:7,VulnerablePower:3,Cards:2},powers:[],block:true,keywords:[]
  })
})

test('忽略注释、字符串、运行时分支、计算表达式、错误作用域和无法确定的升级',()=>{
  const result=cardValues(`
    // GainsBlock => true;
    /* ExtraHoverTips => [HoverTipFactory.FromPower<FakePower>()]; */
    string note = "CanonicalVars => [new CardsVar(30)];";
    GainsBlock => true && active;
    CanonicalVars => [new BlockVar(5m, ValueProp.Move), new CardsVar(count), new IntVar("Extra", 3m * n),
      new CalculatedDamageVar(ValueProp.Move).WithMultiplier((card, target) => new CardsVar(99)),
      used ? new EnergyVar(1) : new EnergyVar(2)];
    ExtraHoverTips => [HoverTipFactory.FromCard<Example>(), active ? HoverTipFactory.FromPower<A>() : HoverTipFactory.FromPower<B>()];
    void FakeUpgrade(){ DynamicVars.Block.UpgradeValueBy(2m); }
    void OnUpgrade(){ if (active) DynamicVars.Block.UpgradeValueBy(3m); }
    void OnPlay(){ HoverTipFactory.FromPower<ThornsPower>(); }
  `)
  assert.deepEqual(result,{values:{Block:5},upgrades:{},powers:[],block:false,keywords:[]})
})

test('BodySlam 显式提示格挡，不静态推算依赖格挡的伤害',()=>{
  const result=cardValues(`
    CanonicalVars => [new CalculationBaseVar(0m), new ExtraDamageVar(1m),
      new CalculatedDamageVar(ValueProp.Move).WithMultiplier((CardModel card, Creature? _) => card.Owner.Creature.Block)];
    ExtraHoverTips => new _003C_003Ez__ReadOnlySingleElementList<IHoverTip>(HoverTipFactory.Static(StaticHoverTip.Block));
  `)
  assert.equal(result.block,true)
  assert.deepEqual(result.values,{CalculationBase:0,ExtraDamage:1})
  assert.equal(cardValues(`
    GainsBlock => GetOwnerParryAmount(this) > 0m;
    ExtraHoverTips => [active ? HoverTipFactory.Static(StaticHoverTip.Block) : other];
  `).block,false)
})

test('Apparition 的基础关键词保留升级前的虚无，按声明顺序去重',()=>{
  const result=cardValues(`
    public override IEnumerable<CardKeyword> CanonicalKeywords => new _003C_003Ez__ReadOnlyArray<CardKeyword>(new CardKeyword[2]{
      CardKeyword.Ethereal, CardKeyword.Exhaust
    });
    protected override void OnUpgrade(){ RemoveKeyword(CardKeyword.Ethereal); }
  `)
  assert.deepEqual(result.keywords,['Ethereal','Exhaust'])
  assert.deepEqual(cardValues(`
    // CanonicalKeywords => [CardKeyword.Sly];
    string note = "CanonicalKeywords => [CardKeyword.Innate];";
    CanonicalKeywords => new List<CardKeyword> {
      CardKeyword.Retain, /* CardKeyword.Sly */ CardKeyword.Retain,
      active ? CardKeyword.Ethereal : CardKeyword.Exhaust
    };
    ExtraHoverTips => [HoverTipFactory.FromKeyword(CardKeyword.Exhaust)];
    void OnUpgrade(){ AddKeyword(CardKeyword.Innate); }
  `).keywords,['Retain'])
})

test('GeneticAlgorithm 的当前格挡取决于存档，仅保留明示的成长值和升级',()=>{
  const result=cardValues(`
    CanonicalVars => [new BlockVar(CurrentBlock, ValueProp.Move), new IntVar("Increase", 3m)];
    void OnUpgrade(){ DynamicVars["Increase"].UpgradeValueBy(1m); }
  `)
  assert.deepEqual(result.values,{Increase:3})
  assert.deepEqual(result.upgrades,{Increase:4})
})

test('单元素声明与表达式升级。重复键、非固定集合及非字面升级不推算',()=>{
  const item=cardValues('CanonicalVars => new _003C_003Ez__ReadOnlySingleElementList<DynamicVar>(new DynamicVar("Amount", 1.5m)); void OnUpgrade() => DynamicVars["Amount"].UpgradeValueBy(0.5m);')
  assert.deepEqual(item.upgrades,{Amount:2})
  assert.deepEqual(cardValues('CanonicalVars => [new CardsVar(1), new CardsVar(2)];').values,{})
  assert.deepEqual(cardValues('CanonicalVars => active ? [new CardsVar(1)] : [new CardsVar(2)];').values,{})
  assert.deepEqual(cardValues('CanonicalVars => [new CardsVar(2)]; void OnUpgrade(){ DynamicVars.Cards.UpgradeValueBy(2m + gain); }').upgrades,{})
})
