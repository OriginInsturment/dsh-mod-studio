# RitsuLib 内容制作

每个内容 = `ModXxxTemplate` 子类 + 注册注解 + 资源 + 本地化键。示例统一：`ModId = "test"`，命名空间 `Test.Scripts`，资源 `res://Test/`，本地化 `Test/localization/zhs/*.json`。前提是 `Entry.Init()` 已调用 `ModTypeDiscoveryHub.RegisterModAssembly(ModId, assembly)`；ID 规则与占位符见 `ritsulib-start.md`。

---

## 1. 卡牌（Card）

**基类** `ModCardTemplate`（不是 `CardModel`）　**注解** `[RegisterCard(typeof(池))]`　**本地化** `cards.json`

```csharp
[RegisterCard(typeof(ColorlessCardPool))]
[RegisterCharacterStarterCard(typeof(TestCharacter), 5)]   // 可选：起始卡 ×5
public class TestCard : ModCardTemplate
{
    public TestCard() : base(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy, true) { }

    public override CardAssetProfile AssetProfile => new(
        PortraitPath: $"res://Test/images/cards/{GetType().Name}.png"); // FramePath/PortraitBorderPath/BannerTexturePath 可选

    protected override IEnumerable<DynamicVar> CanonicalVars => [new DamageVar(12, ValueProp.Move)];

    protected override async Task OnPlay(PlayerChoiceContext ctx, CardPlay cardPlay)
        => await DamageCmd.Attack(DynamicVars.Damage.BaseValue)
            .FromCard(this).Targeting(cardPlay.Target!).Execute(ctx);

    protected override void OnUpgrade() => DynamicVars.Damage.UpgradeValueBy(4);
}
```

```json
{ "TEST_CARD_TEST_CARD.title": "测试卡牌",
  "TEST_CARD_TEST_CARD.description": "造成{Damage:diff()}点伤害。" }
```

- `ValueProp` 是 bitflag：`Move`（卡牌造成）、`Unpowered`（不吃力量等修正）、`Unblockable`、`SkipHurtAnim`，可组合；卡图尺寸随意不必裁剪（原版普通卡 250×190、先古卡 250×351）。
- 统一卡图/卡框就写抽象基类 `[RegisterCard(typeof(TestCardPool), Inherit = true)]`，卡框按 `Type` 用 `switch`；关键词 `CanonicalKeywords`、tag `CanonicalTags`（打击/防御务必带 `Strike`/`Defend`）、补充提示 `AdditionalHoverTips` + `HoverTipFactory`。
- **坑**：ID 是 `TEST_CARD_TEST_CARD`（类名 snake 一遍 + 类别前缀），本地化键错则整条文本丢失；`OnPlay` 内效果必须 `await` 才有顺序。

## 2. 遗物（Relic）

**基类** `ModRelicTemplate`　**注解** `[RegisterRelic(typeof(池))]` / `[RegisterCharacterStarterRelic(typeof(角色))]`　**本地化** `relics.json`

```csharp
[RegisterRelic(typeof(SharedRelicPool))]
public class TestRelic : ModRelicTemplate
{
    public override RelicRarity Rarity => RelicRarity.Common;
    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(1)];

    public override RelicAssetProfile AssetProfile => new(
        IconPath: $"res://Test/images/relics/{GetType().Name}.png",        // 85×85
        IconOutlinePath: $"res://Test/images/relics/{GetType().Name}.png", // 85×85
        BigIconPath: $"res://Test/images/relics/{GetType().Name}.png");    // 256×256

    public override async Task AfterPlayerTurnStart(PlayerChoiceContext ctx, Player player)
        => await CardPileCmd.Draw(ctx, DynamicVars.Cards.IntValue, player);
}
```

```json
{ "TEST_RELIC_TEST_RELIC.title": "测试遗物",
  "TEST_RELIC_TEST_RELIC.description": "每回合开始时，抽[blue]{Cards}[/blue]张牌。",
  "TEST_RELIC_TEST_RELIC.flavor": "觉得很眼熟？" }
```

- 钩子即重载 `AbstractModel` 的 `AfterXxx`（与药水、能力、单例同一套，看 `Hook.cs`）。
- `.flavor` 风味文本可选；自定义遗物池用 `TypeListRelicPoolModel`。

## 3. 能力（Power）

**基类** `ModPowerTemplate`　**注解** `[RegisterPower]`　**本地化** `powers.json`

```csharp
[RegisterPower]
public class TestPower : ModPowerTemplate
{
    public override PowerType Type => PowerType.Buff;                    // Buff / Debuff
    public override PowerStackType StackType => PowerStackType.Counter;  // Counter 可叠加，Single 不可
    // public override PowerInstanceType InstanceType => PowerInstanceType.Instanced; // 每次新建实例（炸弹类）

    public override PowerAssetProfile AssetProfile => new(
        IconPath: "res://Test/images/powers/test_power.png",        // 64×64
        BigIconPath: "res://Test/images/powers/test_power.png");    // 256×256

    public override async Task AfterCardDrawn(PlayerChoiceContext ctx, CardModel card, bool fromHandDraw)
        => await PowerCmd.Apply<StrengthPower>(ctx, Owner, Amount, Owner, null);
}
```

```json
{ "TEST_POWER_TEST_POWER.title": "邪火",
  "TEST_POWER_TEST_POWER.description": "每次抽牌时，获得一点[gold]力量[/gold]。",
  "TEST_POWER_TEST_POWER.smartDescription": "每次抽牌时，获得[blue]{Amount}[/blue]点[gold]力量[/gold]。" }
```

- 施加 `PowerCmd.Apply<TestPower>(ctx, target, amount, source, null)`；控制台 `power TEST_POWER_TEST_POWER 1 0`；联机补 `remoteDescription`。
- 临时能力（回合结束自动消失）：`ModTemporaryAppliedPowerTemplate<来源, 借用能力>`，如 `<TestCard, StrengthPower>`，可重载 `IsPositive` / `UntilEndOfOtherSideTurn` / `LastForXExtraTurns`；多来源时写 `[RegisterPower(Inherit = true)] abstract class TempPower<T> : ModTemporaryAppliedPowerTemplate<T, StrengthPower>` 并重载 `Description` 复用文本。

## 4. 药水（Potion）

**基类** `ModPotionTemplate`　**注解** `[RegisterPotion(typeof(池))]`　**本地化** `potions.json`

```csharp
[RegisterPotion(typeof(SharedPotionPool))]
public class TestPotion : ModPotionTemplate
{
    public override PotionRarity Rarity => PotionRarity.Common;
    public override PotionUsage Usage => PotionUsage.CombatOnly;   // 仅战斗中可用
    public override TargetType TargetType => TargetType.Self;

    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(3)];
    protected override IEnumerable<IHoverTip> AdditionalHoverTips => [HoverTipFactory.FromCard<Soul>()];

    public override PotionAssetProfile AssetProfile => new(
        ImagePath: "res://icon.svg",    // 本体，任何 Texture 格式
        OutlinePath: "res://icon.svg"); // 轮廓

    protected override async Task OnUse(PlayerChoiceContext ctx, Creature? target)
        => await Soul.CreateInHand(Owner, DynamicVars.Cards.IntValue, Owner.Creature.CombatState!);
}
```

```json
{ "TEST_POTION_TEST_POTION.title": "戈多药水",
  "TEST_POTION_TEST_POTION.description": "将[blue]{Cards}[/blue]张[gold]灵魂[/gold]加入你的[gold]手牌[/gold]。" }
```

## 5. 事件（Event）

**基类** `ModEventTemplate`　**注解** `[RegisterActEvent(typeof(章节))]` / `[RegisterSharedEvent]`　**本地化** `events.json`

```csharp
[RegisterActEvent(typeof(Glory))]   // 只在本章生成；自定义条件用 [RegisterSharedEvent] + IsAllowed
public sealed class TestEvent : ModEventTemplate
{
    public override EventAssetProfile AssetProfile => new(
        InitialPortraitPath: "res://images/events/battleworn_dummy.png");

    protected override IEnumerable<DynamicVar> CanonicalVars => [
        new DamageVar(10m, ValueProp.Unblockable | ValueProp.Unpowered), new GoldVar(60)];

    public override bool IsAllowed(IRunState runState)
        => runState.Players.All(p => p.Gold >= DynamicVars.Gold.BaseValue);

    protected override Task BeforeEventStarted(bool isPreFinished)
    { Owner!.CanUseOrRemovePotions = false; return Task.CompletedTask; }   // 0.107 前为 CanRemovePotions

    protected override void OnEventFinished() => Owner!.CanUseOrRemovePotions = true;

    protected override IReadOnlyList<EventOption> GenerateInitialOptions() => [
        new EventOption(this, TakeDamage, InitialOptionKey("TAKE_DAMAGE")),
        new EventOption(this, LoseGold, InitialOptionKey("LOSE_GOLD"))];

    private async Task TakeDamage()
    {
        await CreatureCmd.Damage(new ThrowingPlayerChoiceContext(), Owner!.Creature,
                                 DynamicVars.Damage, null, null, null);
        ChooseRewardTypePage();
    }

    private async Task LoseGold()
    {
        await PlayerCmd.LoseGold(DynamicVars.Gold.BaseValue, Owner!, GoldLossType.Stolen);
        ChooseRewardTypePage();
    }

    private void ChooseRewardTypePage() => SetEventState(
        L10NLookup($"{Id.Entry}.pages.CHOOSE_TYPE.description"), [
            new EventOption(this, () => RewardsCmd.OfferCustom(Owner!, [new PotionReward(Owner!)]),
                            ModOptionKey("CHOOSE_TYPE", "CHOOSE_POTIONS")),
            new EventOption(this, () => RewardsCmd.OfferCustom(Owner!, [new CardReward(
                    CardCreationOptions.ForNonCombatWithDefaultOdds([Owner!.Character.CardPool]), 3, Owner)]),
                            ModOptionKey("CHOOSE_TYPE", "CHOOSE_CARDS"))]);
}
```

- 选项键：`Id.Entry + ".pages." + 页面 + ".options." + Slugify(方法名)`；初始页 `InitialOptionKey("TAKE_DAMAGE")`，其他页 `ModOptionKey(页面, 选项)`。
- 推进用 `SetEventState(描述, 选项)`，结束用 `SetEventFinished(描述)`。
- **坑**：`CreatureCmd.Damage` 参数个数在 0.107 前后变过（示例为当前签名），按库版本对齐；`ThrowingPlayerChoiceContext` 不能省。

## 6. 附魔（Enchantment）

**基类** `ModEnchantmentTemplate`　**注解** `[RegisterEnchantment]`　**本地化** `enchantments.json`

```csharp
[RegisterEnchantment]
public class TestEnchantment : ModEnchantmentTemplate
{
    public override bool ShowAmount => true;           // 卡面显示数值；数值可用 DisplayAmount 覆盖
    public override bool HasExtraCardText => true;     // 往卡面追加一段文本

    protected override IEnumerable<DynamicVar> CanonicalVars => [new CardsVar(2)];
    protected override IEnumerable<IHoverTip> ExtraHoverTips => [HoverTipFactory.FromKeyword(CardKeyword.Retain)];

    public override EnchantmentAssetProfile AssetProfile => new("res://icon.svg"); // 64×64

    public override bool CanEnchant(CardModel card) => base.CanEnchant(card) && card.GainsBlock;
    protected override void OnEnchant() => Card.AddKeyword(CardKeyword.Retain);
    public override decimal EnchantBlockAdditive(decimal originalBlock) => Amount;

    public override async Task OnPlay(PlayerChoiceContext ctx, CardPlay? cardPlay)
    {
        if (Status == EnchantmentStatus.Normal)   // 只生效一次
        {
            await CardPileCmd.Draw(ctx, DynamicVars.Cards.IntValue, Card.Owner);
            Status = EnchantmentStatus.Disabled;
        }
    }
}
```

```json
{ "TEST_ENCHANTMENT_TEST_ENCHANTMENT.title": "戈多",
  "TEST_ENCHANTMENT_TEST_ENCHANTMENT.extraCardText": "你第一次打出这张牌时，抽{Cards}张牌。",
  "TEST_ENCHANTMENT_TEST_ENCHANTMENT.description": "这张牌获得[gold]保留[/gold]。\n格挡值增加[blue]{Amount}[/blue]点。" }
```

- 施加 `CardCmd.Enchant<TestEnchantment>(card, 2m)`（第二参改写 `Amount`）；控制台 `enchant TEST_ENCHANTMENT_TEST_ENCHANTMENT 2 0`。
- `.extraCardText` 贴卡面，`.description` 是附魔自身介绍。

## 7. 角色（Character）

**基类** `ModCharacterTemplate<TCardPool, TRelicPool, TPotionPool>`　**注解** `[RegisterCharacter]`　**本地化** `characters.json` + 对话表

```csharp
[RegisterCharacter]
public class TestCharacter : ModCharacterTemplate<TestCardPool, TestRelicPool, TestPotionPool>
{
    public override Color NameColor => new(0.5f, 0.5f, 1f);
    public override Color EnergyLabelOutlineColor => new(0.5f, 0.5f, 1f);
    public override Color MapDrawingColor => new(0.5f, 0.5f, 1f);
    public override CharacterGender Gender => CharacterGender.Masculine;
    public override int StartingHp => 80;
    public override int StartingGold => 99;

    public override CharacterAssetProfile AssetProfile => CharacterAssetProfiles.Merge(
        CharacterAssetProfiles.Ironclad(),   // 没做的资源先用原版填
        new(
            Scenes: new(
                VisualsPath: "res://Test/scenes/test_character.tscn",
                EnergyCounterPath: "res://Test/scenes/test_energy_counter.tscn",
                MerchantAnimPath: "res://Test/scenes/test_character_merchant.tscn",
                RestSiteAnimPath: "res://Test/scenes/test_character_rest_site.tscn"),
            Ui: new(
                IconTexturePath: "res://icon.svg",
                IconPath: "res://Test/scenes/test_icon.tscn",
                CharacterSelectBgPath: "res://Test/scenes/test_bg.tscn",
                CharacterSelectIconPath: "res://Test/images/char_select_test.png",
                CharacterSelectLockedIconPath: "res://Test/images/char_select_test_locked.png",
                MapMarkerPath: "res://icon.svg")));   // 另有 Vfx / Audio / Multiplayer / VisualCues

    public override float AttackAnimDelay => 0f;
    public override float CastAnimDelay => 0f;
    public override bool RequiresEpochAndTimeline => false;   // 不做时间线小故事

    protected override NCreatureVisuals? TryCreateCreatureVisuals()
        => RitsuGodotNodeFactories.CreateFromScenePath<NCreatureVisuals>(AssetProfile.Scenes!.VisualsPath!);

    // 或在卡/遗物类上用 [RegisterCharacterStarterCard] / [RegisterCharacterStarterRelic]
    // protected override IEnumerable<StartingDeckEntry> StartingDeckEntries => [new(typeof(TestCard), 5)];
    // protected override IEnumerable<Type> StartingRelicTypes => [typeof(Akabeko)];
}
```

场景结构（名字不要改；除 `Node` 外都要勾"作为唯一名称访问"`%`）：

```
TestCharacter (NCreatureVisuals)         TestCharacterRestSite (Node2D)
├── Visuals (Node2D) %                   ├── Node (任意)
├── Bounds (Control) %                   └── ControlRoot (Control)
├── IntentPos / CenterPos / TalkPos (Marker2D) %      ├── SelectionReticle / Hitbox (Control) %
                                                      └── ThoughtBubbleRight / ThoughtBubbleLeft (Control) %
TestEnergyCounter (Control)：EnergyVfxBack % / Layers %(Layer1, RotationLayers %) / EnergyVfxFront % / Label
```

- `Bounds` 即 hitbox（血条太短就调它）；人物显示在 x 轴上方。
- 动画三条路：① `VisualCues = ModVisualCues.CueSet().Single("idle", path).Sequence("attack", s => s.Frame(p, 0.06f)).Build()`（静态/帧动画，需保留 `VisualsPath` 与 `TryCreateCreatureVisuals`，场景至少一个 `Sprite2D`）；② `SetupCustomCombatAnimationStateMachine` 返回 `ModAnimStateMachines.StandardCue(...)`（idle/hit/attack/cast/dead/relaxed，idle 与 relaxed 循环）；③ Spine 用 `SetupCustomCreatureAnimator(MegaSprite)` 组 `AnimState` + `AddAnyState`，播放 `CreatureCmd.TriggerAnim(creature, "Shiv", delay)` 或 `DamageCmd.Attack(...).WithAttackerAnim("Shiv", 0.5f)`。
- 商店/篝火可只给程序化 cue：`WorldProceduralVisuals = CharacterWorldProceduralVisualSetBuilder.Create().Merchant(...).RestSite(...).Build()`。
- **坑**：人物资源量极大，`Merge(Ironclad(), …)` 只做要改的部分；人物/怪物场景是半自动（要重载 `TryCreateCreatureVisuals`），能量表盘全自动。

## 8. 卡池（Card Pool）

**基类** `TypeListCardPoolModel`　**注解** 角色池无需注解，通用池 `[RegisterSharedCardPool]`　**本地化** `card_library.json`（仅图鉴筛选）

```csharp
public class TestCardPool : TypeListCardPoolModel
{
    public override string Title => "test";               // 唯一，防撞
    public override string EnergyColorName => "test";
    public override string? TextEnergyIconPath => "res://Test/images/energy_test.png";     // 24×24
    public override string? BigEnergyIconPath => "res://Test/images/energy_test_big.png";  // 74×74

    public override Color DeckEntryCardColor => new(0.5f, 0.5f, 1f);
    public override Color EnergyOutlineColor => new(0.5f, 0.5f, 1f);

    // 原版卡框换色；自定义卡框改用 MaterialUtils.CreateUnmodulatedHsvShaderMaterial()
    private static readonly Material? _frameMat = MaterialUtils.CreateRgbShaderMaterial(0.5f, 0.5f, 1f);
    public override Material? PoolFrameMaterial => _frameMat;

    public override bool IsColorless => false;            // 事件/状态池为 true
}
```

- 挂到人物：`ModCharacterTemplate<TestCardPool, TestRelicPool, TestPotionPool>`。
- 通用池加 `[RegisterSharedCardPool]` 后默认不进图鉴；要进图鉴再登记筛选：
  `ModContentRegistry.For(ModId).RegisterCardLibraryCompendiumSharedPoolFilter<MultiClassSharedPool>("reme_multiclass_shared_pool", "res://icon.svg")`，文本键 `REME_MOD_POOLFILTER_REME_MULTICLASS_SHARED_POOL`。
- **坑**：`PoolFrameMaterial` 影响池内所有卡（卡自己指定 `FrameMaterial` 才覆盖）；`Title`/`EnergyColorName` 撞车会串色或丢图标。

## 9. 充能球（Orb）

**基类** `ModOrbTemplate`　**注解** `[RegisterOrb]`　**本地化** `orbs.json`

```csharp
[RegisterOrb]
public class TestOrb : ModOrbTemplate
{
    public override decimal PassiveVal => ModifyOrbValue(1);   // 吃集中等修正
    public override decimal EvokeVal => ModifyOrbValue(2);

    public override ModOrbValueDisplayMode ValueDisplayMode
        => ModOrbValueDisplayMode.Contextual;   // 平时被动、预览激发时显示激发值

    public override Color DarkenedColor => new(0.1f, 0.2f, 0.5f);

    public override OrbAssetProfile AssetProfile => new(
        IconPath: "res://icon.svg",
        VisualsScenePath: "res://Test/scenes/test_orb.tscn");

    protected override Node2D? TryCreateOrbSprite()   // 免手挂脚本
        => RitsuGodotNodeFactories.CreateFromScenePath<Node2D>(AssetProfile.VisualsScenePath!);

    public override async Task AfterTurnStartOrbTrigger(PlayerChoiceContext ctx) => await Passive(ctx, null);

    public override async Task Passive(PlayerChoiceContext ctx, Creature? target)
    { Trigger(); await CardPileCmd.Draw(ctx, PassiveVal, Owner); }

    public override async Task<IEnumerable<Creature>> Evoke(PlayerChoiceContext ctx)
    { PlayEvokeSfx(); await CardPileCmd.Draw(ctx, EvokeVal, Owner); return [Owner.Creature]; }
}
```

- `ValueDisplayMode`：`Contextual`（多数球）/ `SinglePassive` / `SingleEvoke` / `Both`（黑暗球）。
- 键：`{ID}.title` / `.description` / `.smartDescription`；数值一律走 `ModifyOrbValue`，否则集中不生效。

## 10. 先古之民（Ancient）

**基类** `ModAncientEventTemplate`　**注解** `[RegisterActAncient(typeof(章节))]` / `[RegisterSharedAncient]`　**本地化** `ancients.json`

```csharp
[RegisterActAncient(typeof(Glory))]
public sealed class TestAncient : ModAncientEventTemplate
{
    public override AncientAssetProfile AssetProfile => new(
        BackgroundScenePath: "res://Test/scenes/test_ancient.tscn");   // 舞台场景

    public override bool IsAllowed(IRunState runState) => true;

    public override IEnumerable<EventOption> AllPossibleOptions => [
        CreateModRelicOption<TestRelic>(), CreateModRelicOption<TestRelic2>()];

    protected override IReadOnlyList<EventOption> GenerateInitialOptions() => [
        new EventOption(this, TakeRelic("A"), InitialOptionKey("RELIC_A"))];   // 方法式选项同事件
}
```

- `ancients.json` 常用键：`{ID}.title`、`{ID}.epithet`、`{ID}.description`、`{ID}.pages.X.description`；选项键规则同事件。
- 与角色的对白：`DARV.talk.TEST_CHARACTER_TEST_CHARACTER.0-0.char` / `.ancient` / `.next`（序号越大越后期），支持 `[sine]`、`[i][font_size=22]` 等标记。
- 地图节点图标由 ID 推导：`packed/map/ancients/ancient_node_{id小写}.png`（及 `_outline`）。
- **说明**：教程本章几乎只给了舞台 `.tscn`（shader 背景 + `CPUParticles2D` 星尘 + `TextureRect`），C# 骨架需对照原版 `src/Core/Models/Events/`（`Darv`、`Neow`、`TheArchitect`）与 `AncientEventModel` 的 `AllPossibleOptions`、`GenerateInitialOptions`、`Epithet`；舞台也可用 `ModAncientStageVisuals` 构造。

## 11. 时间线（Timeline）

**基类** `ModStoryTemplate` + `*EpochTemplate`　**注解** `[RegisterStory]` / `[RegisterEpoch]` / `[RegisterStoryEpoch]`　**本地化** `epochs.json`

```csharp
[RegisterStory]
public class TestStory : ModStoryTemplate
{
    protected override string StoryKey => "test";
    internal static string ActEpochKey(int actNum) =>
        ModContentRegistry.GetFixedPublicEntry(Entry.ModId, typeof(TestCharacter)) + $"_{actNum + 1}_EPOCH";
}

[RegisterEpoch]
[RegisterStoryEpoch(typeof(TestStory), Order = 0)]
[AutoTimelineSlotBeforeColumn(EpochEra.Seeds0)]        // 或 [AutoTimelineSlot(EpochEra.Seeds0)]
[RequireAllCardsInPool(typeof(TestCardPool))]          // 集齐整池才解锁
public class TestEpoch : CharacterUnlockEpochTemplate<TestCharacter>
{
    public override string Id => "TEST_CHARACTER_EPOCH";   // 本地化键 + 存档键，发布后不可改
    public override EpochAssetProfile AssetProfile => new(
        PackedPortraitPath: "res://icon.svg", BigPortraitPath: "res://icon.svg");
    protected override IEnumerable<Type> ExpansionEpochTypes => [typeof(TestCardEpoch), typeof(TestAct1Epoch)];
}

[RegisterEpoch]
[RegisterStoryEpoch(typeof(TestStory), Order = 1)]
[AutoTimelineSlot(EpochEra.Seeds0)]
[RegisterEpochCards(typeof(TestCard), typeof(TestCard2))]
public class TestCardEpoch : PackDeclaredCardUnlockEpochTemplate
{
    public override string Id => "TEST_CARD_EPOCH";
    public override EpochAssetProfile AssetProfile => new("res://icon.svg", "res://icon.svg");
}

[RegisterEpoch]
[RegisterStoryEpoch(typeof(TestStory), Order = 3)]
[AutoTimelineSlot(EpochEra.Peace0)]
[RegisterEpochRelicsFromPool(typeof(TestRelicPool))]
public class TestAct2Epoch : PackDeclaredRelicUnlockEpochTemplate
{
    public override string Id => TestStory.ActEpochKey(2);
    public override EpochAssetProfile AssetProfile => new("res://icon.svg", "res://icon.svg");
}
```

- 三种模板：`CharacterUnlockEpochTemplate<TCharacter>`、`PackDeclaredCardUnlockEpochTemplate`、`PackDeclaredRelicUnlockEpochTemplate`；章节时期 ID 用 `ActEpochKey(n)`（按幕检索），普通时期用固定串。
- 槽位属性：`[AutoTimelineSlot(EpochEra.X)]`、`[AutoTimelineSlotBeforeColumn]` / `AfterColumn` / `InEpochColumn`。
- `epochs.json` 键：`{Id}.title`、`.description`、`.unlockInfo`、`.unlockText`，部分模板另有 `.unlock`。
- **坑**：同一故事内 `Order` 必须唯一递增；`Id` 之后改动会丢存档进度。

## 12. 音频（Audio）

两条路线：**FMOD bank**（与原版完全一致）与**散装文件**（快，注意音量总线）。

```csharp
using STS2RitsuLib.Audio;

// 1) bank：Init 里注册
FmodStudioDeferredBankRegistration.RegisterBank("res://Test/audios/Test.bank");
FmodStudioDeferredBankRegistration.RegisterStudioGuidMappings("res://Test/audios/GUIDs.txt");

// 2) 散装文件：推荐注册成虚拟事件，跟随游戏音量
VirtualFmodEventRegistry.RegisterOneShot("event:/TestMod/sfx/hit",
    "res://Test/audios/hit.ogg", busPath: FmodStudioRouting.SfxBus);
VirtualFmodEventRegistry.RegisterMusic("event:/TestMod/music/battle", "res://Test/audios/battle.ogg");

// 调试用直放（不套音量滑条）
FmodStudioStreamingFiles.TryPreloadAsSound("res://Test/audios/waveform.ogg");
FmodStudioStreamingFiles.TryPlaySoundFile("res://Test/audios/waveform.ogg");
```

- bank 流程：装 FMOD Studio **2.03.06** → 打开 [STS2_FModProject_Minimal](https://github.com/BAKAOLC/STS2_FModProject_Minimal) → 导入音频、新建 bank（别动 `Master`）→ 新建 event 并 `Assign To Bank` → `Window - Mixer Routing` 按原版分到 `master/sfx`、`master/music` → 建 sheet → `File/Build` + `Export GUIDs` → 复制 `GUIDs.txt` 与 `Desktop/Test.bank` 进项目。
- 播放：`SfxCmd.Play("event:/TestMod/sfx/hit")`、`DamageCmd.Attack(...).WithHitFx(sfx: "...")`、人物 `Audio: new(CharacterSelectSfx: "event:/sfx/kokodayo")`。
- 散装音频必须**未经 Godot 处理**：装 fmod-gdextension 6.1.0-4.5.0、或对该音频禁用导入、或放到 mod 同级目录。
- **坑**：`.bank` / `GUIDs.txt` 要在导出设置的"筛选导出非资源文件"里加上，否则 pck 缺文件、运行时静音；虚拟事件只在开始播放时采样总线音量，播放中改设置不跟随。

## 13. 怪物（Monster）

**基类** `ModMonsterTemplate`　**注解** `[RegisterMonster]`　**本地化** `monsters.json`（+ `encounters.json`）

```csharp
[RegisterMonster]
public class TestMonster : ModMonsterTemplate
{
    public override int MinInitialHp => AscensionHelper.GetValueIfAscension(AscensionLevel.ToughEnemies, 20, 15);
    public override int MaxInitialHp => AscensionHelper.GetValueIfAscension(AscensionLevel.ToughEnemies, 30, 20);
    private int BasicDamage => AscensionHelper.GetValueIfAscension(AscensionLevel.DeadlyEnemies, 4, 3);
    private int BasicBlock => 8;
    private int HeavyDamage => AscensionHelper.GetValueIfAscension(AscensionLevel.DeadlyEnemies, 8, 6);

    public override MonsterAssetProfile AssetProfile => new(
        VisualsScenePath: "res://Test/scenes/test_monster.tscn");

    protected override NCreatureVisuals? TryCreateCreatureVisuals()
        => RitsuGodotNodeFactories.CreateFromScenePath<NCreatureVisuals>(AssetProfile.VisualsScenePath!);

    public override async Task AfterAddedToRoom()
        => await PowerCmd.Apply<StrengthPower>(new ThrowingPlayerChoiceContext(), Creature, 2m, Creature, null);

    protected override MonsterMoveStateMachine GenerateMoveStateMachine()
    {
        var basic = new MoveState("BASIC_ATTACK", BasicAttackMove,
            new SingleAttackIntent(BasicDamage), new DefendIntent());
        var heavy = new MoveState("HEAVY_ATTACK",
            async _ => await DamageCmd.Attack(HeavyDamage).FromMonster(this)
                .WithAttackerFx(null, AttackSfx).WithHitFx("vfx/vfx_attack_blunt").Execute(null),
            new SingleAttackIntent(HeavyDamage));

        basic.FollowUpState = heavy;   // 1→2→1 循环
        heavy.FollowUpState = basic;
        return new MonsterMoveStateMachine([basic, heavy], basic);
    }

    private async Task BasicAttackMove(IReadOnlyList<Creature> targets)
    {
        TalkCmd.Play(L10NMonsterLookup("TEST_MONSTER_TEST_MONSTER.moves.BASIC_ATTACK.banter"),
                     Creature, VfxColor.Blue);
        await DamageCmd.Attack(BasicDamage).FromMonster(this).WithHitFx("vfx/vfx_attack_blunt").Execute(null);
        await CreatureCmd.GainBlock(Creature, BasicBlock, ValueProp.Move, null);
    }
}
```

- `monsters.json` 键：`{MONSTER_ID}.title`、`.moves.{MOVE_ID}.title`、`.moves.{MOVE_ID}.banter`；加入章节用 `[RegisterActEncounter(typeof(Glory))]` + `ModEncounterTemplate`（`RoomType`、`CustomEncounterScenePath`）。
- 复杂意图用 `RandomBranchState`（随机）与 `ConditionalBranchState`（条件）；多人遭遇场景只要 `Marker2D` 定位点 `first/second/third/fourth`、`first2/…`。
- **坑**：状态机必须含初始状态；怪物场景节点名/唯一名被改会黑屏。

## 14. 单例（Singleton / RunModel）

**基类** `HookedSingletonModel`（0.113 起 `SingletonModel` 更名 `RunModel`）　**注解** `[RegisterSingleton]`

```csharp
[RegisterSingleton]
public class TestSingleton : HookedSingletonModel
{
    // HookType.Combat 接战斗接口，Run 接全局接口，None 都不接
    public TestSingleton() : base(HookType.Combat) { }

    public override Task AfterActEntered() { Log.Info("AfterActEntered"); return Task.CompletedTask; }

    public override async Task AfterCardDrawn(PlayerChoiceContext ctx, CardModel card, bool fromHandDraw)
        => Log.Info($"AfterCardDrawn: {card.Id}");
}
```

- 用途：全局关键词效果（如"打出后抽一张"）、跨幕统计、多人缩放（原版 `MultiplayerScalingModel`）。
- 钩子与遗物/药水一致，全表看 `Hook.cs`。**坑**：`AbstractModel` 严禁 `new`；构造里的 `HookType` 决定能收到哪些事件。

## 15. 组件（Capability）

可挂到任意 `AbstractModel` 的附加行为系统，类似塔1 cardmodifier / 塔2 附魔，但可叠加、可跨内容类型。

```csharp
[RegisterModelCapability]
public class DrawPowerCapability : CardCapability
{
    protected override void OnAttach(CardModel model) => Log.Info("挂载");
    protected override void OnDetach(CardModel model) => Log.Info("卸载");

    public override async Task AfterCardDrawn(PlayerChoiceContext ctx, CardModel card, bool fromHandDraw)
    {
        if (Owner != null && card == Owner)
            await PowerCmd.Apply<StrengthPower>(ctx, Owner.Owner.Creature, 1, Owner.Owner.Creature, null);
    }
}
```

```csharp
// 挂载（不存在则创建并触发 OnAttach）
this.GetOrCreateCapability<DrawPowerCapability>();
```

- ID：`{MODID}_MODEL_CAPABILITY_{类名 SNAKE}`；组件本身也是 `AbstractModel`。
- 基类：`CardCapability`（另有 `OnOwnerCardUpgraded`）、`CardPlayCapability`（只处理自己那张牌的打出）、`OneShotCardPlayCapability`（打一次自移除）、`OrbCapability`、`Relic/Potion/CharacterCapability`、`OwnerHookCapability<TModel>`、`UntilCombatEndCapability<TModel>`、`TurnLimitedCapability<TModel>`。
- 贡献接口：通用 `IModelDynamicVarContributor` / `IModelHoverTipContributor` / `IModelAssetPathContributor` / `IModelRightClickCapability`；卡牌 `ICardDescriptionContributor` / `ICardHoverTipContributor` / `ICardGlowContributor` / `ICardPropertyContributor` / `ICardPlayStateContributor` / `ICardPlayResultContributor`；球 `IOrbValueDisplayContributor` 等。
- 运行时：`Capability<T>()`、`TryGetCapability<T>()`、`GetOrCreateCapability<T>()`、`GetOrCreateUpgradeCapability<T>()`、`RemoveCapability<T>()`、`AddCapability`（叠加）、`SubtractCapability`（减层）、`caps.InsertBefore/After<T>()`、`ApplyRange`。
- 存档：重载 `SaveAdditionalState` / `LoadAdditionalState`，或用 `StatefulModelCapability<TState>`；默认组件 `content.ConfigureDefaultModelCapabilities<TestRelic>("charge-on-play", (relic, caps) => caps.Add<ChargingRelicCapability>())`。
- **坑**：禁止 `new`，用 `ModelCapabilityRegistry.Create<T>()`；只有 `Add/Subtract/ApplyCapability` 走 `IModelCapabilityMergeHandler` 合并，`GetOrCreateCapability` 只创建一次。

## 16. 计算动态变量（ComputedDynamicVar）

值依赖目标/升级/预览/上下文时，别用原版 `CalculatedVar`（`base + extra * calculated`），用 `ModCardVars`：

```csharp
protected override IEnumerable<DynamicVar> CanonicalVars => [
    ModCardVars.Int("TestHeat", 2),
    ModCardVars.Computed("TestValue", 3, card => card.DynamicVars["TestValue"].BaseValue),
    ModCardVars.Computed("TestTarget", 4,
        (card, target) => card.DynamicVars["TestTarget"].BaseValue + (target != null ? 1 : 0)),
    ModCardVars.Computed("TestCtx", static ctx => ctx.BaseValue + ctx.GetCardIntOrDefault("TestHeat")
        + (ctx.HasTarget && ctx.IsInCombat ? 1m : 0m), baseValue: 6),
    ModCardVars.Computed("TestCtxEval", static ctx => ctx.EvaluateCardVarOrDefault("TestCtx", 0m) + 1m, baseValue: 0),
    ModCardVars.ComputedDamage("ExtraDamage", 6, (card, target) => card.DynamicVars["ExtraDamage"].BaseValue),
    ModCardVars.ComputedBlock("ExtraBlock", 5, card => card.DynamicVars["ExtraBlock"].BaseValue),
    ModCardVars.ComputedEnergy("EnergyGain", 1, card => card.DynamicVars["EnergyGain"].BaseValue),
    ModCardVars.ComputedStars("StarGain", 1, card => card.DynamicVars["StarGain"].BaseValue),
    ModCardVars.ComputedPower<StrengthPower>("StrengthPower", 2,
        card => card.DynamicVars["StrengthPower"].BaseValue),
    ModCardVars.Computed("TestTooltip", 3, card => card.DynamicVars["TestTooltip"].BaseValue)
        .WithSharedTooltip("TEST_HEAT"),
];

// 打出时统一读取（缺失不抛异常）
var dmg = DynamicVars.EvaluateValueOrDefault("ExtraDamage", target: cardPlay.Target);
var heat = DynamicVars.GetIntOrDefault("TestHeat", defaultValue: 0);

protected override void OnUpgrade()
{
    DynamicVars["TestValue"].UpgradeValueBy(1m);
    DynamicVars["ExtraDamage"].UpgradeValueBy(3m);
}
```

- `ComputedDynamicVarContext` 提供 `BaseValue`、`Target`、`HasTarget`、`IsInCombat`、`IsPreview`、`CombatState`、`HasSourceCreature`、`GetCardIntOrDefault`、`EvaluateCardVarOrDefault`。
- 工厂：`Computed`、`ComputedDamage`、`ComputedBlock`、`ComputedEnergy`、`ComputedStars`、`ComputedPower<T>`、`ComputedPowerAmountGiven<T>`、`ComputedOstyDamage`。**算伤害/格挡务必用 `ComputedDamage`/`ComputedBlock`**，否则力量、敏捷、易伤、脆弱、附魔不进预览。
- 读取：`EvaluateValueOrDefault` / `GetIntOrDefault` / `Try...` / `GetRequired`（缺值抛异常）；提示文本用 `.WithSharedTooltip("TEST_HEAT")` 配 `static_hover_tips.json`。
- **坑**：同一变量的递归有保护，跨变量循环仍会爆栈；`Computed` 有"card 版本"和"ctx 版本"两种重载，`baseValue` 是命名参数。

> 来源：杀戮尖塔2 Mod 制作教程 <https://tutorials.sts2modding.com/docs/04-ritsulib/>，CC BY-NC-SA 4.0。本文为整理与摘编。
