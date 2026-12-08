# RitsuLib 模组工具

RitsuLib 的通用工程能力：持久化、生命周期、补丁、更新检查、热键、内容注册、节点附加、遥测、跨 Mod 联动。前置接入见 [ritsulib.md](ritsulib.md)；玩法系统见 [ritsulib-systems.md](ritsulib-systems.md)。

## 数据保存

**用途**：三层持久化。对象级 `SavedAttachedState`（卡牌 / 遗物实例上的计数，随对象存档）、单局 `RunSavedData` / `PlayerRunSavedData`、跨局 `ModDataStore`（解锁、统计、设置）。

```csharp
// 对象级：状态名在同类型内唯一，读档缺省用 defaultFactory
public static readonly SavedAttachedState<TestRelic, int> GameTurns = new("GameTurns", _ => 0);
GameTurns[this]++;                                    // 读 / 写
DynamicVars["GameTurns"].BaseValue = GameTurns[this]; // 同步到描述 {GameTurns}

// 跨局
var store = RitsuLibFramework.GetDataStore(ModId);
using (RitsuLibFramework.BeginModDataRegistration(ModId))
{
    store.Register<ModProgressData>(
        key: "mod_progress",                 // 存盘标识，定了别改
        fileName: "test_mod_progress.json",
        scope: SaveScope.Global,             // 或 SaveScope.Profile
        defaultFactory: () => new ModProgressData(),
        autoCreateIfMissing: true);
}

var data = store.Get<ModProgressData>("mod_progress");
store.Modify<ModProgressData>("mod_progress", d => d.GlobalMonstersKilled += 1);
store.Save("mod_progress");                  // 必须显式调用才落盘
```

**坑**

- `Save()` 不调用不会写盘；可多次 `Modify` 后统一 `Save`，别在高频回调里反复写。
- `SaveScope.Global` 所有存档位共用；`Profile` 跟随当前存档位，换档 / 删档会失效，读写时机参考 `ProfileDataReadyEvent`。
- `key`、`fileName` 发布后改动等于放弃老数据；`SavedAttachedState` 的值类型受 `SavedProperties` 限制。

## 生命周期事件

**用途**：在启动、引导、进局、战斗、存档等节点插入逻辑，替代靠 Harmony 抓时机。

```csharp
var sub = RitsuLibFramework.SubscribeLifecycle<GameReadyEvent>(evt =>
    Entry.Logger.Info($"游戏已就绪：{evt.Game}"));     // 返回 IDisposable

// 一个类处理多事件：实现 ILifecycleObserver.OnEvent(IFrameworkLifecycleEvent)
RitsuLibFramework.SubscribeLifecycle(new MyLifecycleObserver());
```

**常用事件（按阶段）**

- 引导：`FrameworkInitializedEvent`、`ProfileServicesInitializedEvent`、`ContentRegistrationClosedEvent`（此后**禁止**注册内容）、`ModelIdsInitializedEvent`（此后可 `ModelDb.GetId<T>()`）、`GameReadyEvent`。
- 局内 / 房间：`RunStartedEvent`、`RunLoadedEvent`、`RunEndedEvent`（`IsVictory` / `IsAbandoned`）、`RoomEnteringEvent` / `RoomEnteredEvent` / `RoomExitedEvent`、`ActEnteredEvent`。
- 战斗：`CombatStartingEvent`、`CombatVictoryEvent`、`CombatEndedEvent`、`SideTurnStartedEvent`、`CardPlayedEvent`、`CardDrawnEvent` / `CardDiscardedEvent` / `CardExhaustedEvent`、`CardMovedBetweenPilesEvent`、`BeforeFlushEvent` / `CardsFlushedEvent`、`CreatureDyingEvent` / `CreatureDiedEvent`。
- 奖励 / 解锁：`GoldGainedEvent`、`RelicObtainedEvent`、`PotionProcuredEvent`、`RewardTakenEvent`、`EpochRevealedEvent`、`UnlockIncrementedEvent`。
- 存档：`ProfileSwitchingEvent` / `ProfileSwitchedEvent`、`RunSavingEvent` / `RunSavedEvent`、`ProfileDataReadyEvent`（此时才能读写 `ModDataStore`）、`ProfileDataInvalidatedEvent`。

**坑**

- 事件带 `OccurredAtUtc`；订阅晚于事件默认收不到。部分事件可加 `replayCurrentState: true` 补发当前状态（如 `GameReadyEvent`）。
- `CombatState` 等参数可能为 `null`，回调里先判空。
- 别在回调里长阻塞或 `async void`；异步要自己兜底日志。

## 补丁系统

**用途**：在 Harmony 之上统一声明、分组、失败处理，适合中大型项目；原生 Harmony 仍可用。

```csharp
public class LogReleaseGamePatch : IPatchMethod
{
    public static string PatchId => "test_log_release_game";   // 全局唯一
    public static string Description => "Print IsReleaseGame";
    public static bool IsCritical => false;                    // true 失败则整体报错
    public static ModPatchTarget[] GetTargets() =>
        [new(typeof(NGame), nameof(NGame.IsReleaseGame))];

    public static void Postfix(ref bool __result) => Entry.Logger.Info($"release={__result}");
}

// 初始化：一个逻辑区域一个 patcher，登记完统一 PatchAll
var patcher = RitsuLibFramework.CreatePatcher(ModId, "core-patches");
patcher.RegisterPatch<LogReleaseGamePatch>();
patcher.RegisterPatches<MyPatchSet>();        // IModPatches.AddTo(patcher) 批量登记
if (!patcher.PatchAll())
    throw new InvalidOperationException("Critical patches failed.");
```

```csharp
// 目标方法只在部分版本存在
return [new(typeof(NGame), "SomeOptionalMethod", ignoreIfMissing: true)];

// 运行时才发现目标：动态补丁
var builder = new DynamicPatchBuilder("my_dynamic").AddMethod(typeof(NGame),
    nameof(NGame.IsReleaseGame), DynamicPatchBuilder.FromMethod(typeof(MyRuntimePatch), "Postfix"));
patcher.ApplyDynamic(builder, rollbackOnCriticalFailure: false);
```

**坑**

- 先全部 `RegisterPatch`，最后统一 `PatchAll()`；不要边注册边补。
- `IsCritical => true` 的失败会让 `PatchAll()` 返回 false，按项目策略抛异常或降级；`PatchId` 要唯一（建议带 Mod 前缀）。

## 更新检查

**用途**：发现新版本时在主菜单弹 Toast 并跳转发布页。**不负责**下载、安装、替换文件。

```csharp
RitsuLibFramework.RegisterModUpdateCheck(new ModUpdateCheckRegistration
{
    ModId = Entry.ModId,
    DisplayName = "Test Mod",
    CurrentVersion = "1.2.0",
    ManifestUri = new Uri("https://cdn.example.com/test-mod/update.json"),  // 必须 https
    ReleasePageUri = new Uri("https://example.com/test-mod/releases"),
});
```

```json
{
  "schema": "ritsulib.update.v1",
  "latest_version": "1.2.3",
  "release_page_url": "https://example.com/test-mod/releases/tag/v1.2.3",
  "localized": {
    "eng": { "title": "Update available", "message": "Version {latest_version} is out." },
    "zhs": { "title": "Test Mod 有更新", "message": "{latest_version} 已发布，当前 {current_version}。" }
  }
}
```

- Toast 占位符：`{display_name}`、`{current_version}`、`{latest_version}`。
- 想自己控制反馈：`CheckForModUpdateAsync(...)` 返回 `Status`（`UpdateAvailable` / `UpToDate` / `InvalidData` / `RequestFailed`）与 `LatestVersion`、`Message`、`ReleasePageUri`，无 UI。

**坑**

- `ManifestUri` 必须是 https 绝对 URL；检查到新版本但两处都没有发布页 → `InvalidData`，不弹 Toast。
- `CurrentVersion` 要跟 `{modid}.json` 的版本号手动同步；常见做法是 GitHub Actions 用 Node 脚本读 manifest 生成 `update.json` 发到 Pages。

## 运行时热键

**用途**：游戏内可配置快捷键（重载配置、开面板、调试开关），自动进入设置界面。

```csharp
private static IRuntimeHotkeyHandle? _reloadHotkey;

_reloadHotkey = RuntimeHotkeyService.Register(
    "Ctrl+Shift+R",                    // 或 string[] 多键，重复绑定自动去重
    () => Entry.Logger.Info("热键已触发！"),
    new RuntimeHotkeyOptions
    {
        Id = "my_mod_reload",          // 稳定 ID，用于保存配置
        DisplayName = "重新加载配置",
        Description = "重新加载 Mod 配置文件。",
        Category = "My Mod",
        MarkInputHandled = false,               // true 则不再传给其他输入
        SuppressWhenTextInputFocused = true,    // 默认 true
        SuppressWhenDevConsoleVisible = true,   // 默认 true
    });

_reloadHotkey?.Unregister();           // 注销
```

**坑**

- `Id` 发布后别改，玩家的键位绑定靠它找回。
- 回调在输入阶段触发，别做耗时操作；重活丢到下一帧或后台。
- 文本输入框、开发者控制台默认屏蔽；手柄 / 触屏需另做 UI。

## 内容注册

**用途**：卡牌、遗物、能力、角色、卡池、关键词的三种注册方式，按项目风格选。

```csharp
// 1) 注解：内容与注册关系天然在一起
[RegisterCard(typeof(TestCardPool))]
[RegisterCharacterStarterCard(typeof(TestCharacter), 4)]
public sealed class BlazingStrike : ModCardTemplate(1, CardType.Attack, CardRarity.Common, TargetType.AnyEnemy) { }

// 2) ContentPack：集中、可读、有依赖顺序
RitsuLibFramework.CreateContentPack(ModId)
    .Character<TestCharacter>(c => c.AddStartingRelic<TestStarterRelic>(1).AddStartingCard<BlazingStrike>(4))
    .Card<TestCardPool, BlazingStrike>()
    .Power<TestPower>()
    .Epoch<TestEpoch>()
    .RequireEpoch<TestRareCard, TestEpoch>()
    .Apply();                             // 只在最后调用一次

// 3) 直接注册器
RitsuLibFramework.GetContentRegistry(ModId).RegisterCard<TestCardPool, BlazingStrike>();
RitsuLibFramework.GetKeywordRegistry(ModId).RegisterCardKeywordOwnedByLocNamespace("burning",
    iconPath: "res://Test/images/keywords/burning.png");
RitsuLibFramework.GetCardTagRegistry(ModId).RegisterOwned("heavy");
```

**坑**

- 注解方式必须先 `ModTypeDiscoveryHub.RegisterModAssembly(ModId, assembly)`，否则全部失效。
- Builder 按添加顺序执行：被规则引用的模型（角色、卡池、Epoch）要先注册。
- 注册必须在 `ContentRegistrationClosedEvent` 之前，`Init` 之后动态补注册会抛错。
- ID 与本地化键统一 `{modid}_{类别}_{类名}` 前缀，改名等于换内容（旧档 ID 对不上）。

## 节点附加

**用途**：给原版 Godot 节点挂子节点（战斗 UI 小面板、血条调试层），相当于“场景补丁”。

```csharp
ModNodeAttachmentRegistry.For(ModId)
    .RegisterReadyChild<NCombatUi, TestCombatUiBadge>(
        "combat_ui_badge",
        static _ => new TestCombatUiBadge(),
        static (parent, node) => node.Bind(parent),
        new NodeAttachmentOptions
        {
            Name = "TestCombatUiBadge",
            Order = 10,                                   // 同父节点上越小越先
            DuplicatePolicy = NodeAttachmentDuplicatePolicy.ReuseExistingByName,
            SetupTiming = NodeAttachmentSetupTiming.AfterAdd,
        });

// 从场景 / 取回
ModNodeAttachmentRegistry.For(ModId).RegisterReadyChildFromScene<NCombatUi, Control>(
    "panel", "res://Test/scenes/ui/panel.tscn", setup);
ModNodeAttachmentRegistry.For(ModId).TryGetAttached<NCombatUi, TestCombatUiBadge>(
    ui, "combat_ui_badge", out var badge);
```

- 属性式：`[RegisterNodeAttachment(typeof(NCombatUi), "turn_counter", NodeName = "TestTurnCounter", DuplicatePolicy = ...)]` + `INodeAttachmentSetup.Setup(parent, node)`；另有 `FromScene` / `FromConvertedScene` 变体（`TNode` 需公开无参构造）。
- 选项：`Order`、`DuplicatePolicy`、`AddMode`（默认 `AddChildSafely`）、`SetupTiming`、`ChildIndex` / `InsertBeforeName` / `InsertAfterName`（三选一）、`UniqueNameInOwner`。

**坑**

- 注册只登记规则，真正挂载在父节点 ready 时；`TryGetAttached` 不会触发创建。
- `DuplicatePolicy` 不是 `AllowDuplicateName` 时必须设 `Name` / `NodeName`。
- 父节点释放后节点引用失效，别长期缓存节点指针。

## 数据遥测

**用途**：收集使用数据。RitsuLib 只提供发送端，**不提供收集服务与服务器**；玩家先收到授权请求，同意后才发送。

```csharp
TelemetryRegistry.RegisterApplicant(new TelemetryApplicant
{
    ApplicantId = ModId,
    OwnerModId = ModId,
    DisplayName = "Test Mod",
    Adapter = new HttpJsonTelemetryAdapter("https://example.com/v1/ingest"),
    Requests =
    [
        TelemetryRequest.BasicUsage(ModSettingsText.Literal("发送版本、平台、语言和匿名安装 ID。")),
        TelemetryRequest.RunHistory(ModSettingsText.Literal("发送已结束跑局数据。"),
            captureFilter: evt => !evt.IsAbandoned),
        TelemetryRequest.Diagnostics(ModSettingsText.Literal("发送异常与诊断上下文。")),
        TelemetryRequest.Custom("balance_event", ModSettingsText.Literal("发送平衡性事件。")),
    ],
});
var client = TelemetryApi.GetClient(ModId);

client.Capture("draft.rerolled", "balance_event", new Dictionary<string, object?> { ["i"] = 2 });
client.CapturePayload("challenge.selected", "balance_event", payload: json, properties: props);
client.CaptureException(ex, new Dictionary<string, object?> { ["tool"] = "preview" });
```

- 请求类别：`BasicUsage`（`basic_usage`）、`ModInventory`、`RunHistory`、`Diagnostics`、`Custom`（自定义 ID）。
- `RunHistory` + `captureFilter` 自动采集原版 `SerializableRun`；手动上传用 `TelemetryApi.CaptureVanillaRunHistory(ModId, runHistory, applicantPayload, properties)`。
- 上下文插件 `ITelemetryContributionProvider`（`ContributorModId` / `ContributionId` / `Category` / `Visibility` / `Build(context)`）：私有只附加到本申请方，共享需来源单独授权。

**坑**

- 未授权 / 撤销授权时所有发送是 no-op，只记日志；不要绕过授权“确保上报”。
- `Description` 写清楚数据类别和用途，别写“改进体验”这类空话。
- `properties` 是扁平字段适合建索引，`payload` 是结构化 JSON 适合完整上下文；都别放本地路径、昵称、账号 ID、完整日志。

## 模组联动

**用途**：可选依赖——目标 Mod 存在就调用，不存在退回占位实现，不必在 `csproj` 硬引用对方 dll。

```csharp
[ModInterop("target-mod", "TargetMod.Api.PublicApi")]     // modid + 完整类名
public static class TargetModApiInterop
{
    public static bool IsReady => false;                  // 目标不存在时为 false
    public static int GetBonusLevel(string playerId) => 0;
    public static void GrantBadge(string badgeId) { }     // 占位要安全，别抛异常
}

// 本地命名不一致 / 包装实例类时手动指定
[ModInterop("target-mod")]
public static class TargetCatalogInterop
{
    [InteropTarget("TargetMod.Api.Catalog", "FindById")]
    public static EntryRef Find(string id) => throw new NotSupportedException();

    [InteropTarget("TargetMod.Api.Entry")]
    public sealed class EntryRef : InteropClassWrapper { public string DisplayName => ""; }
}

if (TargetModApiInterop.IsReady) TargetModApiInterop.GrantBadge("test:veteran");
```

- 调任意 CLR 程序集用 `[AssemblyInterop("Target.Lib.Api, TargetLib")]`（**推荐**）：类型名带程序集名，用法相同，`[InteropTarget]` 也照用。
- 框架按类型名是否含 `,` 自动分流：含逗号走 `AssemblyInterop`，否则走 `ModInterop`，两种可共存。

**坑**

- 当前程序集须先 `RegisterModAssembly`，代理才生效。
- 占位方法在目标缺失时**不要抛异常**（尤其 `IsReady` 路径），否则调用方要处处 try；只有真正会崩的调用才抛 `NotSupportedException`。
- 目标 API 改签名 / 改名时编译不报错、运行期才失败；代理要跟版本走，并始终用 `IsReady` 做特性探测。

> 来源：杀戮尖塔2 Mod 制作教程 <https://tutorials.sts2modding.com/docs/04-ritsulib/>，CC BY-NC-SA 4.0。本文为整理与摘编。
