# RitsuLib 入门

RitsuLib 是统一注册新内容的底层库（作者 BAKAOLC）：负责内容发现与注册、Godot 场景脚本注入、本地化、动态变量、FMOD 音频、时间线等。本文只讲"能跑起来"的最小闭环：引依赖 → 写入口 → 注册 → 写 ID 与文本。

- 仓库：<https://github.com/BAKAOLC/STS2-RitsuLib>
- 具体内容类型的骨架见 `ritsulib-content.md`。

---

## 1. 引入依赖

### 1.1 NuGet（推荐）

```xml
<PropertyGroup>
  <!-- 其余省略：构建后自动部署到 mods 目录 -->
  <RitsuLibDeployDir>$(Sts2Dir)/mods/STS2-RitsuLib/</RitsuLibDeployDir>
</PropertyGroup>

<ItemGroup>
  <Reference Include="sts2">
    <HintPath>$(Sts2DataDir)/sts2.dll</HintPath>
    <Private>false</Private>
  </Reference>
  <Reference Include="0Harmony">
    <HintPath>$(Sts2DataDir)/0Harmony.dll</HintPath>
    <Private>false</Private>
  </Reference>

  <PackageReference Include="STS2.RitsuLib" Version="*" />
  <!-- 在其他游戏版本上开发时，指定兼容包：
  <PackageReference Include="STS2.RitsuLib.Compat.0.103.2" Version="*" /> -->
</ItemGroup>
```

### 1.2 本地 DLL

从 [Releases](https://github.com/BAKAOLC/STS2-RitsuLib/releases) 下载稳定版（形如 `STS2.RitsuLib.X.X.X.github.zip`，**不要** Development build），解压进 `mods` 文件夹，然后引用：

```xml
<ItemGroup>
  <Reference Include="STS2-RitsuLib">
    <HintPath>$(Sts2Dir)/mods/RitsuLib/STS2-RitsuLib.dll</HintPath>
    <Private>false</Private>
  </Reference>
</ItemGroup>
```

版本对应关系：

| 包/文件名 | 对应游戏版本 |
| --- | --- |
| `STS2.RitsuLib.X.X.X` | 跟随测试版（main 分支） |
| `STS2.RitsuLib.Compat.0.103.2.X` | 兼容正式版 0.103.2 |

分发时可以把 `STS2-RitsuLib.XXX.variant-pack.zip` 解压后一起打包，它会自检游戏版本并选库。

### 1.3 `{modid}.json` 声明依赖

```json
"dependencies": [
  { "id": "STS2-RitsuLib", "min_version": "0.2.27" }
]
```

`id` 必须和 RitsuLib 的 manifest id 一致；`min_version` 写你实际用到的 API 所对应的最低版本。缺这条，玩家侧会先加载你的 mod 而库还没到，注册全线失败。

---

## 2. 初始化入口

```csharp
using System.Reflection;
using MegaCrit.Sts2.Core.Logging;
using MegaCrit.Sts2.Core.Modding;
using STS2RitsuLib;
using STS2RitsuLib.Interop;

namespace Test.Scripts;

[ModInitializer(nameof(Init))]
public class Entry
{
    public const string ModId = "test";
    public static readonly Logger Logger = RitsuLibFramework.CreateLogger(ModId);

    public static void Init()
    {
        var assembly = Assembly.GetExecutingAssembly();

        // 1) 让 RitsuLib 给程序集里带 Godot 脚本的类做场景注入
        RitsuLibFramework.EnsureGodotScriptsRegistered(assembly, Logger);

        // 2) 扫描本程序集的 [RegisterXxx] 注解并注册内容
        ModTypeDiscoveryHub.RegisterModAssembly(ModId, assembly);

        // Harmony 可用，但推荐 RitsuLib 封装的 patch 系统
        // new Harmony("com.example.testmod").PatchAll();
    }
}
```

要点：

- `[ModInitializer(nameof(Init))]` 是游戏侧入口；`Init` 必须是 `static`（游戏用反射找 `Static | Public | NonPublic`），返回 `void`、无参。非 static 会直接报错并跳过整个 mod。
- 先 `EnsureGodotScriptsRegistered`，再 `RegisterModAssembly`。前者管场景/脚本，后者管内容表。
- `ModId` 小写，和 `{modid}.json` 的 `id`、资源目录名三者一致。
- 没有第 2 步，所有 `[RegisterCard]` 之类的注解静默失效（表现：内容里什么都没有）。

---

## 3. 注册内容：注解自动 vs ContentPack 显式

### 3.1 自动注册（注解）

```csharp
// 注册进指定卡池
[RegisterCard(typeof(ColorlessCardPool))]
// 同时登记为某角色的起始卡（数量 5）；不做起始卡就删掉
[RegisterCharacterStarterCard(typeof(TestCharacter), 5)]
public class TestCard : ModCardTemplate { /* ... */ }
```

基类 + `Inherit = true` 可以让一整族类自动继承注册，适合统一管理资源路径：

```csharp
[RegisterCard(typeof(TestCardPool), Inherit = true)]
public abstract class TestCardModel : ModCardTemplate { /* 统一 AssetProfile / 卡框 */ }
```

### 3.2 显式 ContentPack

```csharp
RitsuLibFramework.CreateContentPack(ModId)
    .Card<TestCardPool, TestCard>()
    .Relic<TestRelicPool, TestRelic>()
    .Character<TestCharacter>()
    .ActEncounter<Glory, TestEncounter>()
    .Apply();
```

| 场景 | 建议 |
| --- | --- |
| 常规内容、单个类 | 注解，代码就近可读 |
| 同族内容批量、路径统一 | 抽象基类 + `Inherit = true` |
| 需要集中控制顺序/条件 | ContentPack 显式注册 |
| 只注册单个模型 | `RitsuLibFramework.GetContentRegistry(ModId).RegisterCard<...>()` |

两种方式可混用，但同一个类不要注册两次。

---

## 4. ID 与本地化键规则

### 4.1 ID

RitsuLib 注册的内容 ID = `{MODID}_{CATEGORY}_{CLASS_SNAKE_CASE}`。

| 内容 | CATEGORY | 类名 | 生成 ID | 本地化文件（`zhs/` 下） |
| --- | --- | --- | --- | --- |
| 卡牌 | `CARD` | `TestCard` | `TEST_CARD_TEST_CARD` | `cards.json` |
| 遗物 | `RELIC` | `TestRelic` | `TEST_RELIC_TEST_RELIC` | `relics.json` |
| 能力 | `POWER` | `TestPower` | `TEST_POWER_TEST_POWER` | `powers.json` |
| 药水 | `POTION` | `TestPotion` | `TEST_POTION_TEST_POTION` | `potions.json` |
| 附魔 | `ENCHANTMENT` | `TestEnchantment` | `TEST_ENCHANTMENT_TEST_ENCHANTMENT` | `enchantments.json` |
| 角色 | `CHARACTER` | `TestCharacter` | `TEST_CHARACTER_TEST_CHARACTER` | `characters.json` |
| 事件 | `EVENT` | `TestEvent` | `TEST_EVENT_TEST_EVENT` | `events.json` |

同理：充能球 `ORB`→`orbs.json`、怪物 `MONSTER`→`monsters.json`、时间线 `epochs.json`、先古之民 `ancients.json`、关键词 `KEYWORD`→`card_keywords.json`。组件类稍特殊，为 `{MODID}_MODEL_CAPABILITY_{类名 SNAKE}`。

注意卡牌这条：类名 `TestCard` 本身就是大写 snake 后的 `TEST_CARD`，加上前缀类目 `CARD`，于是出现"重复一遍"的 `TEST_CARD_TEST_CARD`。这是最常见的踩坑点——本地化键写错一个字符就查不到文本。

### 4.2 本地化文件位置

引擎侧读取路径固定为 `res://{modid}/localization/{language}/{file}`（见 `src/Core/Modding/ModManager.cs` 的 `GetModLocTables`）：

```
Test/                          <- 项目里的 modid 文件夹（不是项目根！）
├── localization
│   └── zhs
│       ├── cards.json
│       ├── relics.json
│       ├── powers.json
│       ├── potions.json
│       ├── characters.json
│       ├── events.json
│       ├── enchantments.json
│       ├── orbs.json
│       ├── monsters.json
│       ├── epochs.json                 # 时间线
│       ├── ancients.json               # 先古之民
│       ├── card_keywords.json          # 自定义关键词
│       ├── static_hover_tips.json      # 自定义变量的提示文本
│       └── card_library.json           # 图鉴卡池筛选标签
└── images
    ├── cards/TestCard.png
    └── relics/TestRelic.png
```

`zhs` = 简体中文；`eng`、`zh_TW` 同规则。缺语言的条目会回落到原版引擎的缺失文本（通常直接显示键名或空）。

### 4.3 JSON 示例

```json
{
  "TEST_CARD_TEST_CARD.title": "测试卡牌",
  "TEST_CARD_TEST_CARD.description": "[gold]汲取[/gold]{Leech:diff()}。\n造成{Damage:diff()}点伤害。"
}
```

```json
{
  "TEST_RELIC_TEST_RELIC.title": "测试遗物",
  "TEST_RELIC_TEST_RELIC.description": "每回合开始时，抽[blue]{Cards}[/blue]张牌。",
  "TEST_RELIC_TEST_RELIC.flavor": "觉得很眼熟？"
}
```

```json
{
  "TEST_POWER_TEST_POWER.title": "邪火",
  "TEST_POWER_TEST_POWER.description": "每次抽牌时，获得一点[gold]力量[/gold]。",
  "TEST_POWER_TEST_POWER.smartDescription": "每次抽牌时，获得[blue]{Amount}[/blue]点[gold]力量[/gold]。"
}
```

调试：游戏内按 `~` 打开控制台。

| 命令 | 作用 |
| --- | --- |
| `card TEST_CARD_TEST_CARD` | 战斗中把卡加入手牌 |
| `power TEST_POWER_TEST_POWER 1 0` | 施加能力 |
| `enchant TEST_ENCHANTMENT_TEST_ENCHANTMENT 2 0` | 给手牌第 0 张附魔 |

图鉴里显示 `???` 是正常现象（只是没遇到过），不是注册失败。

---

## 5. CanonicalVars 与描述占位符

### 5.1 CanonicalVars

`CanonicalVars` 是"规范值"，即模型的**基础数值**，描述里的占位符由它填充：

```csharp
protected override IEnumerable<DynamicVar> CanonicalVars => [
    new DamageVar(12, ValueProp.Move),     // ID = "Damage"
    new BlockVar(5, ValueProp.Move),       // ID = "Block"
    new CardsVar(2),                       // ID = "Cards"
    ModCardVars.Int("Leech", 3)            // 自定义：ID = "Leech"
];
```

- 读取：`DynamicVars.Damage.BaseValue`、`DynamicVars["Leech"].BaseValue`（或 `.IntValue`）。
- 升级时显式改值：`DynamicVars.Damage.UpgradeValueBy(4)`（写在 `OnUpgrade` 里）。
- 值依赖目标/预览/升级时才需要计算型变量，见 `ritsulib-content.md` 的「计算动态变量」。

### 5.2 占位符与 formatter

| 占位符 | 变量类 | 写法 |
| --- | --- | --- |
| `{Damage}` | `DamageVar` | `造成{Damage:diff()}点伤害。` |
| `{Block}` | `BlockVar` | `获得{Block:diff()}点格挡。` |
| `{Cards}` | `CardsVar` | `抽{Cards:diff()}张牌。` |
| `{Energy}` | `EnergyVar` | `获得{Energy:energyIcons()}。` |
| `{Repeat}` | `RepeatVar` | `…{Repeat:diff()}次。` |
| `{Heal}` / `{HpLoss}` / `{MaxHp}` | `HealVar` / `HpLossVar` / `MaxHpVar` | `回复{Heal:diff()}点生命。` |
| `{Gold}` | `GoldVar` | `获得{Gold:diff()}金币。` |
| `{Stars}` | `StarsVar` | `获得{Stars:starIcons()}。` |
| `{StrengthPower}` | `PowerVar<StrengthPower>` | `获得{StrengthPower:diff()}点力量。` |
| `{CalculatedDamage}` | `CalculatedDamageVar` | `（造成{CalculatedDamage:diff()}点伤害）` |

常用 formatter：

| formatter | 含义 |
| --- | --- |
| `diff()` | 高于基础值变绿、低于变红（战斗/升级预览） |
| `inverseDiff()` | 反向：越高越红（如失去生命） |
| `energyIcons()` / `starIcons()` | 数值渲染成能量/辉星图标 |
| `IfUpgraded:show:升级文本\|未升级文本` | 按升级状态切换文本 |
| `abs()` / `percentMore()` / `percentLess()` | 绝对值 / 百分比 |

SmartFormat 内置的 `cond` / `choose` / `plural` 也可用，组合示例：`{FanOfKnivesAmount:cond:>0? 对所有敌人|}造成{Damage:diff()}点伤害。`

### 5.3 三种能力描述

`powers.json` 里通常写三条：

| 键 | 用途 | 可用变量 |
| --- | --- | --- |
| `.description` | 静态描述（不可变能力、从卡牌弹出的提示） | 无注入 |
| `.smartDescription` | 动态描述（可叠加能力，悬浮角色时） | `{Amount}` `{OnPlayer}` `{OwnerName}` `{ApplierName}` `{TargetName}` `{IsMultiplayer}` `{PlayerCount}` + 自身 `DynamicVars` |
| `.remoteDescription` | 联机时被他人施加，替换 `smartDescription` | 同上 |

典型写法：`获得[blue]{Amount}[/blue]点[gold]力量[/gold]。`

### 5.4 标记与换行

- 用游戏自定义 tag 收色/加动画：`[gold]`、`[blue]`、`[green]`、`[red]`、`[aqua]`、`[purple]`、`[orange]`、`[pink]`，以及 `[sine]`、`[jitter]`、`[rainbow freq=0.3]` 等；Godot BBCode 的 `[b]` `[i]` `[font_size=22]` 也能用。
- 换行统一用 `\n`（JSON 转义），不要写 `<br>`；块间距用 `\n\n`。
- 关键词统一 `[gold]关键词[/gold]`，装饰性数值 `[blue]…[/blue]`。
- 卡牌描述里还有上下文变量：`{InCombat:…|}`、`{IsTargeting:…|}`、`{OnTable:…|}`、`{IfUpgraded:…}`、`{singleStarIcon}`。
- 描述里出现关键词但卡牌本身没该关键词时，提示框要靠 `AdditionalHoverTips` 补：

```csharp
protected override IEnumerable<IHoverTip> AdditionalHoverTips => [
    HoverTipFactory.FromCard<Shiv>(),
    HoverTipFactory.FromPower<TestPower>(),
    HoverTipFactory.FromKeyword(CardKeyword.Exhaust),
];
```

自定义关键词、自定义动态变量、卡牌 tag 的完整写法见教程 `04-card-properties.md`；变量/描述体系与 formatter 全表见 `basics-variable-description.md`。

---

## 6. 从 BaseLib 迁移

| 项 | BaseLib | RitsuLib |
| --- | --- | --- |
| ID 规则 | `{命名空间首段大写}-{原ID}`，如 `TEST-TEST_CARD` | `{MODID}_{CATEGORY}_{原ID}`，如 `TEST_CARD_TEST_CARD` |
| 注解 | `[Pool(typeof(TestCardPool))]` | `[RegisterCard(typeof(TestCardPool))]` |
| 卡牌基类 | `CustomCardModel` | `ModCardTemplate` |
| 其他基类 | `CustomRelicModel` / `CustomPotionModel` / `CustomPowerModel` / `CustomEnchantmentModel` / `CustomEncounterModel` | `ModRelicTemplate` / `ModPotionTemplate` / `ModPowerTemplate` / `ModEnchantmentTemplate` / `ModEncounterTemplate` |
| 人物基类 | `PlaceholderCharacterModel` | `ModCharacterTemplate<TCardPool, TRelicPool, TPotionPool>` |
| 卡池 | `CustomCardPoolModel` | `TypeListCardPoolModel` |
| 提示文本 | `ExtraHoverTips` | `AdditionalHoverTips` |
| 自定义关键词声明 | `[CustomEnum("UNIQUE")]` | `[RegisterOwnedCardKeyword("Unique")]` |
| 变量提示文本绑定 | `.WithTooltip` | `.WithSharedTooltip` |
| 初始卡组/遗物 | `StartingDeck` / `StartingRelics` | `StartingDeckEntries` / `StartingRelicTypes`，或 `[RegisterCharacterStarterCard]` / `[RegisterCharacterStarterRelic]` |
| 古老牙齿/欧洛巴斯之触 | 实现 `ITranscendenceCard` / 重载升级替换 | `[RegisterArchaicToothTranscendence(typeof(X))]` / `[RegisterTouchOfOrobasRefinement(typeof(X))]` |
| 场景 | 大部分全自动 | 半自动：重载 `TryCreateCreatureVisuals`；能量表盘全自动 |

迁移步骤：

1. csproj 换 `STS2.RitsuLib`；`{modid}.json` 加依赖。
2. `Entry.Init` 补 `EnsureGodotScriptsRegistered` + `ModTypeDiscoveryHub.RegisterModAssembly`。
3. 基类与注解改名：`Custom*Model` → `Mod*Template`，`[Pool]` → `[RegisterXxx]`。
4. **所有本地化键重写**：ID 规则变了，旧翻译必须按新前缀重建，否则文本全丢。
5. 补 `TryCreateCreatureVisuals` 等半自动场景钩子，逐个进游戏验证。

---

## 7. 排错清单

- 内容里完全没有这张卡，或有一张空白卡挤在左上角 → 注册没生效：检查 `RegisterModAssembly`、类是否 `public`、是否被 `Inherit` 基类漏掉。
- 有内容但文本是键名/空白 → 本地化目录或键前缀错（`{modid}/localization/zhs/...`，ID 双前缀）。
- 描述里的数字不动 → `CanonicalVars` 的 ID 与占位符不一致，或忘了 `.WithSharedTooltip`（自定义变量）。
- 场景崩/黑屏 → `EnsureGodotScriptsRegistered` 没调，或 `.tscn` 节点名/唯一名被改。
- 音频无声 → `.bank` / `GUIDs.txt` 没勾选"筛选导出非资源文件"，pck 里缺失。
- 改了素材没生效 → 只 build 了 dll，忘了重新导出 pck。
- 库与游戏版本不匹配 → 优先用对应 `Compat` 版本。

> 来源：杀戮尖塔2 Mod 制作教程 <https://tutorials.sts2modding.com/docs/04-ritsulib/>，CC BY-NC-SA 4.0。本文为整理与摘编。
