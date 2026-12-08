# RitsuLib 玩法系统

RitsuLib 的玩法 / 战斗 / UI 系统速查。前置接入（NuGet、`[ModInitializer]`、`ModTypeDiscoveryHub.RegisterModAssembly`、`CreateLogger`）见 [ritsulib.md](ritsulib.md)。下文默认 `Entry.ModId`、`Entry.Logger`，注册代码写在 `Entry.Init()`。

> 内容注册必须在 `ContentRegistrationClosedEvent` 前完成；Toast、节点附加等 UI 要等 `GameReadyEvent`。

## 血条覆盖

在生物血条上叠加「预测段」：蓄力、易伤、自伤等。

**API**：能力实现 `IHealthBarForecastSource`（`STS2RitsuLib.Combat.HealthBars`），`GetHealthBarForecastSegments` 返回 `HealthBarForecasts.Single(数量, 颜色, 方向, 顺序?, 材质?)`。

```csharp
public IEnumerable<HealthBarForecastSegment> GetHealthBarForecastSegments(HealthBarForecastContext c)
    => HealthBarForecasts.Single(c.Creature.GetPowerAmount<TestPower2>(),
        new Color(0.4f, 0.1f, 0.1f), HealthBarForecastGrowthDirection.FromLeft);
```

- 预测段只影响**显示**；真实伤害仍要在 `ModifyDamageMultiplicative` 实现并与之一致（0.107 起多一个 `CardPlay?` 参数）。
- 多段就 `yield` 多个 `Single`；`order` 越大越远离血条边缘。
- 联机：纯本地表现，无需发包；能力层数由原版同步保证。

## 手牌上限

让遗物 / 能力 / 角色 / 每日特效修改某玩家的最大手牌数。

**API**：`AbstractModel` 子类实现 `IMaxHandSizeModifier`。

```csharp
public int ModifyMaxHandSize(Player player, int current)
    => player != Owner.Player ? current : current + 2;   // 必须判归属
```

- 要固定值（非叠加）用 `ModifyMaxHandSizeLate(player, current)`，在本钩子后执行。
- 读取用 `RitsuLibFramework.GetMaxHandSize(player)`，别硬编码 10；最终兜底不小于 0。
- 抽牌途中改变上限不会重算本次抽牌；每日特效、单例最后触发。
- 联机：上限按玩家，漏判会改到队友身上。

## 手牌泛光

手牌发黄光（可打）/ 红光（危险），或任意颜色光。

**API**：原版重写两个属性；任意颜色在 `Init` 注册规则。

```csharp
protected override bool ShouldGlowGoldInternal => Owner.Creature.GetPowerAmount<TestPower>() > 5;
ModCardHandOutlineRegistry.Register<TestCard>(ModCardHandOutlineRules.Fixed(
    card => card.Owner.Creature.CurrentHp <= 10, Colors.Purple, 0, false));
// Dynamic(条件, 颜色选择器) 可让颜色随状态变化
```

- 只作用于**手牌**节点；条件回调求值频繁，别做重活。
- 注册基类即对所有子类生效；多规则命中按优先级取一条。
- 联机：纯本地视觉，条件依赖的状态两端须一致。

## 自定义卡牌堆

新增牌堆（虚空堆、弹药堆、任务堆），带按钮、图标、悬浮提示，可用原版 `CardPileCmd` 操作。

**API**：`ModCardPileRegistry.For(ModId).RegisterOwned(...)`，`.PileType` 为运行时标识。

```csharp
public static PileType VoidPile = ModCardPileRegistry.For(ModId)
    .RegisterOwned("void_pile", new ModCardPileSpec
    {
        Scope = ModCardPileScope.CombatOnly,   // 或 RunPersistent（仅内存）
        Style = ModCardPileUiStyle.BottomLeft, // Headless/TopBarDeck/BottomLeft/BottomRight/ExtraHand
        IconPath = "res://Test/images/void_pile.png",
        OnOpen = ctx => ctx.ShowDefaultPileScreen(),
    }).PileType;

await CardPileCmd.Add(card, VoidPile);
var pile = VoidPile.GetPile(player);
```

- `CombatOnly` 每场新建；`RunPersistent` 同局跨战斗但**只在内存**，需自己写存档。
- `Anchor.Kind` 必须与 `Style` 搭配，否则排错位置；`Custom` 要给 `CustomPosition` + `CustomAuthoringPivot`。
- 本地化：`static_hover_tips.json`，键 `{MODID}_CARDPILE_{LOCALSTEM}`（`.title/.description/.empty`）。
- 联机：牌堆变动走 `CardPileCmd` 才同步，勿直接改 `pile.Cards`。

## 顶栏按钮

顶栏（牌组按钮旁）加按钮，点开自己的界面，可带角标。

**API**：`[RegisterOwnedTopBarButton]` + `IModTopBarButtonHandler`，或 `ModTopBarButtonRegistry.For(ModId).RegisterOwned(...)`。

```csharp
[RegisterOwnedTopBarButton("recipes", IconPath = "res://Test/images/recipe_icon.png", ButtonOrder = 0)]
public class RecipeButtonHandler : IModTopBarButtonHandler
{
    public void OnClick(ModTopBarButtonContext ctx) => ctx.ToggleCapstoneScreen(new MyRecipeScreen());
    public bool IsVisible(ModTopBarButtonContext ctx) => ctx.Player != null;
    public int GetCount(ModTopBarButtonContext ctx) => -1;   // -1 隐藏角标
}
```

- 自动注册依赖 `RegisterModAssembly`；本地化键 `{MODID}_TOPBARBUTTON_{LOCALSTEM}`（`static_hover_tips.json`）。
- `IsOpen` 返回 true 时按钮持续摆动；`ButtonOrder` 越小越靠原版牌组按钮。
- 联机：本地 UI，显示的数据应取自已同步模型或存档。

## 通知（Toast）

非侵入浮层提示：加载成功、保存失败、新配方解锁等。

**API**：`RitsuToastService.ShowInfo / ShowWarning / ShowError`，或 `Show(RitsuToastRequest)` 自定义图标、时长、动画、点击动作。

```csharp
RitsuLibFramework.SubscribeLifecycle<GameReadyEvent>(_ =>
{
    RitsuToastService.ShowInfo("Mod 已加载");
    RitsuToastService.ShowError("保存失败。", onClick: () => Entry.Logger.Info("点击"));
});
```

- 框架在 `GameReadyEvent` 后才挂根节点：`Init` 里直接 `Show` 会没有宿主；已就绪时用 `replayCurrentState: true`。
- `durationSeconds` 为 null 时默认 3.5 秒；`onClick` 在主线程回调。
- 联机：Toast 只给本客户端看；全队提示需 Sidecar 广播、各端各自 `Show`。

## 额外角标

在能力 / 遗物 / 意图图标角落叠加数字或富文本（双计数、“触发 2 次”）。

**API**：实现 Provider，返回 `ExtraIconAmountLabelSpec` 列表。

```csharp
public IReadOnlyList<ExtraIconAmountLabelSpec> GetPowerExtraIconAmountLabelSpecs() =>
[
    ExtraIconAmountLabelSpec.Plain(ExtraIconAmountLabelCorner.TopLeft, Amount.ToString()),
    ExtraIconAmountLabelSpec.RichText(ExtraIconAmountLabelCorner.BottomLeft, "[color=gold]x2[/color]"),
];
// 遗物：IRelicExtraIconAmountLabelSpecsProvider，改值后 InvokeDisplayAmountChanged()
// 意图：IIntentExtraCornerAmountLabelsProvider → ExtraIconAmountLabelSlot.At(角落, "+2")
```

- 角落：`TopLeft` / `TopRight` / `BottomLeft` 空位多；`BottomRight` 原版放主计数；`Custom` 自给 `Rect2`。
- 刷新跟随 `DisplayAmountChanged`；不依赖它时用 `IRelicExtraIconAmountLabelsChangeSource` / `IIntentExtraCornerAmountLabelsChangeSource` 手动失效。

## 常用工具

```csharp
// 给已有枚举加分支（只加值，匹配逻辑与素材自己做）
static CardType Field = DynamicEnumValueRegistry<CardType>.For(ModId).RegisterOwned("FIELD").Value;

// 加权随机
var list = new WeightedList<RewardChoice> { new("gold", 5), new("card", 10), new("rare", 1) };
string id = list.GetRandom(rng).Id;                 // remove: true 不放回

// 挂载状态（不阻止 GC）
private static readonly AttachedState<Creature, int> Heat = new(() => 0);
Heat[creature] = 5;                                 // 索引器创建默认值

// 随存档保存的挂载状态
private static readonly SavedAttachedState<AbstractModel, bool> IsEcho = new("test_echo_copy", () => false);

// 悬浮提示追加
HoverTipHelper.AddTipToOwner(owner, "Test", "额外说明。");
```

- `SavedAttachedState` 只支持 `SavedProperties` 类型：`int`、`bool`、`string`、`ModelId`、枚举、`int[]`、枚举数组、`SerializableCard` 系列；其余自己转 `string`。
- `AttachedState` 基于 `ConditionalWeakTable`，key 回收即消失；`TryGetValue` 不会创建默认值。
- `WeightedList` 权重必须 > 0，空表 `GetRandom` 抛异常；实现 `IWeightedValue` 时权重自动读取。
- `DynamicEnumValueMinter<T>` 可稳定扩展 32 位枚举高位，`Mint("test:echo_card")`，ID 带命名空间防撞。
- `MaterialUtils` 提供 `CreateReplaceHueShaderMaterial`（保亮度饱和度换色）、`CreateHsvShaderMaterial`、`CreateDoomBarShaderMaterial` 等；`CreateRgbShaderMaterial` 已过时。

## 局内数据

一局范围内的持久数据，自带大厅暂存与多人同步。

**API**：`RunSavedData<T>`（全队共享）、`PlayerRunSavedData<T>`（按玩家）。

```csharp
using (RitsuLibFramework.BeginModDataRegistration(ModId))
{
    var store = RitsuLibFramework.GetRunSavedDataStore(ModId);
    Challenge = store.Register("challenge", () => new ChallengeRunState(), new RunSavedDataOptions
        { WritePolicy = RunSavedDataWritePolicy.WhenNonDefault, SyncLobbyOnChange = true, SchemaVersion = 2,
          Migrations = new IMigration[] { new ChallengeV1ToV2Migration() } });
    Player = store.RegisterPerPlayer("player", () => new PlayerRunState(), new RunSavedDataOptions
        { WritePolicy = RunSavedDataWritePolicy.WhenSet, SyncLobbyOnChange = true });
}

Challenge.Get(runState);
Challenge.Modify(runState, d => d.ElitesKilled += 1);
Player.Modify(player, d => d.DraftRerolls -= 1);
Player.Modify(runState, teammateNetId, d => d.LoadoutId = "x");
Challenge.Lobby.Modify(lobby, d => d.HardMode = true);   // 开局前无 RunState
```

- 写入策略：`WhenSet`（默认）、`WhenNonDefault`（与默认对象不同才写）、`AlwaysWhenRegistered`。
- 事件：`RunSavedDataLobbyStagingEvent`（`Reason` = `ContributionMerged` / `PlayerJoined` / `Manual` / `Committing`）、`RunSavedDataPreparingEvent`（快照导出前补齐）。
- `key` 发布后**绝不能改**，否则老档丢数据；改结构用 `SchemaVersion` + `IMigration`。
- 权威：共享槽只接受**主机 net id**；客户端只写自己的 `PlayerRunSavedData`，主机开局提交权威快照。

## 自定义奖励

奖励界面加自定义选项（代币、词条、服务），需处理读档与联机。

**API**：先注册 `RewardType`，再继承 `ModCustomReward`。

```csharp
TokenRewardType = ModRewardRegistry.For(ModId)
    .RegisterOwned("token", (save, player, json) => new MyTokenReward(player))
    .RewardType;                                  // ID: MYMOD_REWARD_TOKEN

public class MyTokenReward : ModCustomReward
{
    public MyTokenReward(Player player) : base(player) { }
    public override RewardType ModRewardType => Entry.TokenRewardType;
    protected override string? RewardIconPath => "res://MyMod/images/rewards/token.png";
    public override void MarkContentAsSeen() { }              // 必须
    protected override async Task<bool> OnSelect()            // 必须；false = 未领取
    {
        await PlayerCmd.GainGold(25, Player);
        return true;
    }
}

if (CombatState.RunState.CurrentRoom is CombatRoom room)       // 发放
    room.AddExtraReward(player, new MyTokenReward(player));
```

- 本地化 `gameplay_ui.json`，键为注册 ID；可改 `DescriptionLocTable` / `DescriptionLocKey`。
- 带随机状态（金币数、卡 ID）必须写 Payload：`RegisterOwned<TokenPayload>(...)` + 重写 `ToModRewardJson()`，否则 ESC 读档会刷新。
- Payload 只能 JSON 可序列化，别塞节点或图片。
- 联机：原版同步“谁点了收取”，但 `OnSelect()` 在**每个客户端各执行一次**——必须确定性，随机用 `RunState.Rng`，副作用走 `PlayerCmd.*`。

## 自定义目标

瞄准条件超出原版：只能打有护甲的敌人、所有带攻击意图的怪。

**API**：预置 `CustomTargetType.Anyone / Everyone / AnyAttackingEnemy / AllAttackingEnemies / AnyBlockingEnemy / AllBlockingEnemies / AllHighestHpEnemies / AllLowestHpEnemies`，可直接填 `TargetType`；不够再注册。

```csharp
WoundedEnemy = CustomTargetType.RegisterSingleTargetType(ModId, "WOUNDED_ENEMY",
    c => c is { IsMonster: true, IsAlive: true } && c.CurrentHp < c.MaxHp);
AllWoundedEnemies = CustomTargetType.RegisterMultiTargetType(ModId, "ALL_WOUNDED_ENEMIES",
    c => c is { IsMonster: true, IsAlive: true } && c.CurrentHp < c.MaxHp);

// 结算：单体 / 群体统一走 GetTargets
foreach (var target in this.GetTargets(play.Target))
    await DamageCmd.Attack(DynamicVars.Damage.BaseValue).FromCard(this).Targeting(target).Execute(ctx);
```

- 注册标识发布后**绝不能改**：框架据此算稳定枚举值写进存档，改名会让旧档目标对不上。
- `Register()` 要在 `Entry.Init()` 调一次；结算别把 `Target` 硬当单体。
- 联机：出牌由主机校验入队，predicate 别读本地专属状态。

## 右键交互

卡牌 / 遗物 / 能力 / 药水的右键行为（查看、切换、提示），框架处理多端同步、手柄、优先级。

**API**：模型实现接口；或 `ModRightClickRegistry.Register<TModel>(...)` 返回 `IDisposable`；或全局 `IModRightClickHandler`。

```csharp
public sealed class TestInfoPower : ModPowerTemplate, IModRightClickablePower
{
    public bool CanHandleRightClickLocal(ModRightClickContext ctx) => Amount > 0;   // 可选
    public async Task OnRightClick(ModRightClickExecutionContext ctx)               // 多端同步执行
        => RitsuToastService.ShowInfo($"当前层数：{Amount}");
}

var binding = ModRightClickRegistry.Register<CardModel>(ModId, "examine",
    canHandle: ctx => ctx.Model is CardModel c && c.Tags.Contains(CardTag.Strike),
    execute: async ctx => { }, priority: 0);
binding.Dispose();   // 注销
```

- 接口：`IModRightClickableCard / Relic / Power / Potion`；上下文 `ModRightClickContext(Player, Model, Trigger)`，`Trigger.IsController` 判手柄。
- 全局 handler 按 `Priority` 降序、先于模型绑定，`TryHandle` 返回 true 即消费；同模型多绑定按优先级执行。
- 自动注册需 `RegisterModAssembly`；`OnRightClick` 在所有客户端同步执行，逻辑必须确定性。

## 次要资源（能量 / 星星等）

第二套战斗资源（类似星辉）：额外费用、蓄能、怒气。**测试阶段**。

**API**：先注册定义，再用 `SecondaryResourceCmd` 操作。

```csharp
var registry = RitsuLibFramework.GetSecondaryResourceRegistry(ModId);
var mana = registry.Register("mana", new SecondaryResourceDefinition(
    0, 3, SecondaryResourceTurnStartPolicy.AddMaxToCurrent,
    SecondaryResourcePersistencePolicy.Run,
    "res://Test/images/mana_s.png", "res://Test/images/mana_l.png"));

SecondaryResourceCmd.GetMax(player, ManaId);           // 无上限返回 null
await SecondaryResourceCmd.Gain(player, ManaId, 2);    // 走 Gain Hook
bool ok = await SecondaryResourceCmd.Spend(player, ManaId, 3);
this.SecondaryCosts().Set(ManaId, 2);                  // 卡牌费用
int effect = play.SecondaryResources().Value(ManaId);  // OnPlay 里取 X 实际值
```

- `turnStartPolicy`：`None` / `ResetToMax` / `AddMaxToCurrent` / `Clear`；`persistencePolicy`：`None` / `Combat` / `Run`。
- 费用 `duration`：`ThisTurn` / `ThisCombat` / `UntilPlayed` 自动到期；X 用 `SecondaryResourceCost.X()`；`Free` / `Clear(id)`。
- Hook：`ISecondaryResourceHookListener`（全有默认实现）：`ModifyMaxSecondaryResource`、`ModifySecondaryResourceGain`、`ModifySecondaryResourceCost`、`ModifySecondaryResourceXValue`、`ShouldGain/ShouldSpend/ShouldReset`、`AfterSecondaryResourceChanged` 等；用 `context.Definition.Id` 区分。
- UI：`RegisterCombatUi(id, parent => NSecondaryResourceCounter.Create(def, style), ctx => ctx.Node.Bind(ctx.Player))`、`RegisterCardUi(...)`；`AlwaysShowInCombatUi(id)` 常驻。
- 本地化：`static_hover_tips.json` 的 `{resourceId}.title/.description`；卡面图标 `SecondaryResourceVars.For("Mana", id, 2)` + `{Mana:secondaryResourceIcons()}`。
- 数值变化只走 `SecondaryResourceCmd`；X 费用必须在 `OnPlay` 取值。联机：资源走命令同步，别用本地值结算。

## 网络联机

最多 4 人，主机权威、客户端请求。跨端通信（队友通知、皮肤同步、跨端效果）用网络 API。

**原版模型**：`NetGameType` = `None / Singleplayer / Host / Client / Replay`；`RunManager.Instance.NetService`（`NetId`、`Type`、`SendMessage<T>`）。动作走 `ActionQueueSynchronizer`：客户端发 `RequestEnqueueActionMessage` → 主机校验入队 → 回 `ActionEnqueuedMessage` → 客户端执行；消息经 `RunLocationTargetedMessageBuffer` 按场景缓冲。

**Sidecar（类型化消息，收到即回调）**

```csharp
static readonly RitsuLibSidecarMessageDescriptor<MyPing> Ping = new(
    ModuleId: ModId, MessageKey: "my_ping",
    Serialize: static m => JsonSerializer.SerializeToUtf8Bytes(m),
    Deserialize: static b => JsonSerializer.Deserialize<MyPing>(b));   // 默认 StableSync

RitsuLibSidecarTypedMessageRegistry.Subscribe(Ping, OnPing);   // 返回 IDisposable
RitsuLibSidecarTypedMessageRegistry.SendToHost(RunManager.Instance, Ping, msg);
RitsuLibSidecarTypedMessageRegistry.SendToPeer(netService, peerNetId, Ping, msg);
RitsuLibSidecarTypedMessageRegistry.Broadcast(RunManager.Instance, Ping, msg);
// 回调上下文：Message / SenderNetId / IsHostIngest
```

**ManagedNetAction（进原版动作队列，可回放）**

```csharp
var desc = new RitsuLibManagedNetActionDescriptor<MyPing>(ModId, "ping_action",
    Serialize, Deserialize, ExecutePingAsync, ActionType: GameActionType.Any);   // 必填
RitsuLibManagedNetActions.Register(desc);
RitsuLibManagedNetActions.Request(RunManager.Instance, desc, msg);   // true 仅表示已入队请求
```

- `ActionType`：`Combat`（离开战斗取消）、`CombatPlayPhaseOnly`（非出牌阶段延后）、`NonCombat`、`Any`（推荐）。
- 选型：只判状态 → 直接读 `NetService`；传任意数据 → Sidecar；需与出牌结算同序、可回放 → ManagedNetAction。
- 客户端不能直接执行动作；自己 `new GameAction` 会分叉。客户端消息在主机侧 `IsHostIngest == true`，主机需转发给其他队友，否则第三人看不到。
- 载荷上限 64 KB；`ownerNetId` 只能传本机。
- `RunManager.Instance` / `NetService` 在读档、回主菜单时可能为空，发送前判空。
- 联机**持久化**用 `RunSavedData`，别用 Sidecar 手搓。

> 来源：杀戮尖塔2 Mod 制作教程 <https://tutorials.sts2modding.com/docs/04-ritsulib/>，CC BY-NC-SA 4.0。本文为整理与摘编。
