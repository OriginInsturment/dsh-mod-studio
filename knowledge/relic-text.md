# 遗物描述与字段参考

> 依据：游戏原版 `localization/zhs/relics.json`（304 条 description）与遗物模型字段；示例统一使用通用 mod 遗物，不绑定具体工程。

## 1. RelicModel 成员与预设暴露

| 成员 | 位置 | 说明 | 预设 |
|---|---|---|---|
| `Rarity` | `RelicModel.cs:168`（abstract） | 稀有度，决定 `MerchantCost`（`:277`）与可交易性 | **必填**下拉：`None/Starter/Common/Uncommon/Rare/Shop/Event/Ancient`（`RelicRarity.cs:3-13`） |
| `Title` | `:48`（virtual） | 读 `relics` 表的 `{Id}.title`；一般不用改 | 暴露为「名称」文本（写本地化） |
| `Description` | `:67`（private） | 游戏基类里是私有属性，实际文本始终来自 `{Id}.description` | 暴露文本/模板，写进 `relics.json`，不生成赋值代码 |
| `Flavor` | `:63` | 读 `{Id}.flavor`，风味句 | 暴露为「风味文本」 |
| `IconBaseName` | `:124` | 图标基名，默认 id 小写 | 可选高级项 |
| `PackedIconPath` | `:126` | 小图标（原版为 `.tres` 图集；mod 直接给 `.png` 可用） | **必填**图标路径 |
| `PackedIconOutlinePath` | `:128` | 轮廓图标 | 暴露（可复用同一 png） |
| `BigIconPath` | `:130` | 大图，缺失时回退 beta 图/missing | 暴露 |
| `CanonicalVars` | `:275` | 数值变量源，描述里以 `{Id}` 引用 | 暴露变量表（ID/类型/初始值） |
| `IsAllowedInShops` | `:201` | 能否出现在商店 | 暴露开关（金币类遗物常设 `false`） |
| `HasUponPickupEffect` | `:223` | 拾取即结算 | 暴露开关；为 true 时 `IsTradable` 自动 false（`:172`） |
| `IsStackable` / `StackCount` | `:227` / `:259` | 能否叠层 | 一般不需暴露 |
| `IsUsedUp` | `:221` | 一次性遗物（用完置灰） | 高级/手写 |
| `ShowCounter` / `DisplayAmount` | `:320` / `:322` | 图标角标数字 | 暴露「显示计数」，取值手写 |
| `SpawnsPets` | `:225` | 生成宠物 | 手写 |
| `ExtraHoverTips` | `:349` | 额外悬浮提示（能力/卡/关键词）；RitsuLib 为 `AdditionalHoverTips` | 暴露「关联能力/关键词」列表 |
| `AfterObtained` | `:500` | 拾取后触发 | 暴露为触发器 |
| `AfterRemoved` | `:505` | 移除时清理（反注册事件） | 手写 |
| `BeforeCombatStart` | `AbstractModel.cs:246` | 每场战斗开始 | 暴露触发器 |
| `AfterPlayerTurnStart` | `:586` | 玩家回合开始 | 暴露触发器 |
| `AfterCombatVictory` | `:266` | 战斗胜利（"战斗结束时"文案对应它） | 暴露触发器 |
| `AfterCombatEnd` | `:256` | 战斗结束（含失败） | 手写/高级 |
| `ModifyMaxEnergy` | `:726` | 改能量上限，需自行判断 `player == Owner` | 暴露「能量上限 +/-」 |
| `IsAllowed` / `IsAllowedAtNeow` | `:396` / `:401` | 出现条件（楼层、角色） | 手写 |
| `MerchantCost` | `:277` | 商店价格，默认按稀有度 | 手写覆盖 |

BaseLib 的自定义遗物基类还可能提供 `GetUpgradeReplacement()`（升级为另一件遗物），属于扩展能力，需要手写。

## 2. 描述规范

- **触发词开头**，再接效果：`拾起时，…`（74 条）、`在每场战斗开始时，…`（44 条）、`在你的回合开始时，…`（31 条）、`在战斗结束时，…`（6 条）。
- **数值用 `[blue]{Var}[/blue]`**：214/304 条如此（卡牌是裸 `{Damage:diff()}`，遗物反过来）。固定常量也套蓝：`[blue]20[/blue]`、`[blue]10[/blue]`。
- **治疗用 `[green]{Heal}[/green]`**（13 条）；能量用 `{Energy:energyIcons()}`（29 条），不套蓝也不套绿。
- **术语用 `[gold]`**（203 条）：`[gold]格挡[/gold]`、`[gold]力量[/gold]`、`[gold]牌组[/gold]`、`[gold]精英[/gold]`、`[gold]升级[/gold]`。
- **遗物描述不用 `:diff()`**（304 条里仅 1 条），因为遗物数值不随升级预览变化；写了也不会变色。
- **整段以 `。` 收尾**（288/304）；多条信息可写 1–2 句，第 2 句常是常驻效果，如 `BIG_MUSHROOM`："拾起时，将你的最大生命值提升[blue]{MaxHp}[/blue]。在每场战斗开始时，少抽[blue]{Cards}[/blue]张牌。"
- 可选键 `eventDescription`（`:65`）：事件奖励页用的短版；`selectionScreenPrompt`（`:69`）用于选择界面。
- **风味 `flavor`**：原版 302/304 仍是占位 `[red]这个遗物的细节将在未来揭晓……[/red]`，只有 `CHEMICAL_X`、`CIRCLET` 有真文本（`CHEMICAL_X.flavor` = "警告：严禁与糖、香料还有一切美好的味道混合在一起。"）。mod 应自写一句设定，全角句号收尾，可含 `[gold]`。

## 3. 效果 → 描述模板

| 触发 | 效果 | 模板 | 原版例 |
|---|---|---|---|
| 每场战斗开始 | 格挡 | `每场战斗开始时获得[blue]{Block}[/blue]点[gold]格挡[/gold]。` | `ANCHOR` |
| 每场战斗开始 | 抽牌 | `在每场战斗开始时，额外抽[blue]{Cards}[/blue]张牌。` | `BAG_OF_PREPARATION` |
| 每场战斗开始 | 上负面 | `在每场战斗开始时，给予所有敌人[blue]{VulnerablePower}[/blue]层[gold]易伤[/gold]。` | `BAG_OF_MARBLES` |
| 每回合开始 | 能量 | `在每回合开始时获得{Energy:energyIcons()}。` | `BLESSED_ANTLER` |
| 每回合开始 | 力量/敏捷 | `在你的回合开始时，获得[blue]{StrengthPower}[/blue]点[gold]力量[/gold]。` | `BRIMSTONE` |
| 战斗结束 | 治疗 | `在战斗结束时，回复[green]{Heal}[/green]点生命。` | `BLACK_BLOOD` |
| 拾取时 | 最大生命 | `拾起时，将你的最大生命值提升[blue]{MaxHp}[/blue]。` | `BIG_MUSHROOM` |
| 拾取时 | 加牌入组 | `拾起时，将一张随机[gold]稀有牌[/gold]加入你的[gold]牌组[/gold]。` | `ARCANE_SCROLL` |
| 常驻 | 金币 | `敌人额外掉落[blue]{Gold}[/blue][gold]金币[/gold]。` | `AMETHYST_AUBERGINE` |
| 常驻 | 金币% | `额外获得[blue]{GoldIncrease:percentMore()}%[/blue]的[gold]金币[/gold]。` | `BOWLER_HAT` |
| 条件 | 敏捷 | `当你没有药水时，你额外拥有[blue]{DexterityPower}[/blue]点[gold]敏捷[/gold]。` | `BELT_BUCKLE` |
| 自定义 | 计数/特殊 | 直接陈述规则 + `[blue]常量[/blue]` | `PEN_NIB`（第 [blue]10[/blue] 张攻击牌双倍伤害） |

触发器与代码对应：`拾起时` → `AfterObtained`；`每场战斗开始时` → `BeforeCombatStart`；`在你的回合开始时` → `AfterPlayerTurnStart`；`在战斗结束时` → `AfterCombatVictory`。改文案时同步改触发器，否则描述与行为不一致。

## 4. 示例

```
ANCHOR（原版·锚）
"每场战斗开始时获得[blue]{Block}[/blue]点[gold]格挡[/gold]。"
代码：CanonicalVars => [new BlockVar(10m, ValueProp.Unpowered)]；BeforeCombatStart 里 CreatureCmd.GainBlock(Owner.Creature, DynamicVars.Block, null)。
```

```
BLACK_BLOOD（原版·黑暗之血）
"在战斗结束时，回复[green]{Heal}[/green]点生命。"
代码：new HealVar(12m)；AfterCombatVictory 里先判 `!Owner.Creature.IsDead` 再 CreatureCmd.Heal。
```

```
MOD-RESOURCE_RELIC（自定义·资源遗物）
描述：在每场战斗开始时获得3[img]res://<modid>/images/packs/sprite_font/<resource>.png[/img]与6颗备弹。
代码：Rarity=Starter；图标路径为 res://<modid>/images/relics/*.png；CanonicalVars 为 new DynamicVar("<Resource>",3)/("<Ammo>",6)。
注：该条用半角逗号且无句号，属于反例，新文本应写「，」和「。」。
```

```
MOD-EVENT_RELIC（自定义·事件订阅）
"使[gold]<状态>[/gold]在[gold]<触发>[/gold]后的层数减少改为-1"
代码：AfterObtained 注册对应事件，AfterRemoved 反注册——静态增益型遗物的标准成对写法。
```

## 5. 遗物预设该暴露什么

**直接暴露（生成器可安全生成）**

- 名称/描述/风味三条本地化文本，键格式取决于前置库（常见为 `{MODID}-{CLASS_SNAKE}.title`、`.description`、`.flavor`）。
- `Rarity` 下拉 + 三个图标路径（小图/轮廓/大图）。
- `CanonicalVars` 变量表：变量 ID、Var 类型（`BlockVar`/`DamageVar`/`CardsVar`/`EnergyVar`/`HealVar`/`MaxHpVar`/`GoldVar`/`PowerVar<T>`/`DynamicVar`）、初始值；据此生成描述模板。
- `IsAllowedInShops`、`HasUponPickupEffect`、`IsStackable`、`ShowCounter` 四个布尔。
- 触发器选择（拾取/战斗开始/回合开始/战斗胜利）+ 一个能力或卡牌的 `HoverTipFactory` 关联。
- `ModifyMaxEnergy` 的固定增量（生成时带上 `player != Owner` 判断）。

**必须手写代码**

- 条件型出现规则（`IsAllowed`/`IsAllowedAtNeow`）、自定义 `MerchantCost`。
- 事件订阅的注册与 `AfterRemoved` 反注册、宠物生成、`DisplayAmount` 的计算属性。
- 需要读战斗状态的效果（如 `MEAT_ON_THE_BONE` 的血量阈值、`SWORD_OF_STONE` 的计数替换）。
- `GetUpgradeReplacement`（BaseLib 扩展）、自定义 `Flavor` 动态化。

## 6. 反模式

| 反模式 | 问题 | 改法 |
|---|---|---|
| `获得{Block:diff()}点格挡` | 遗物不加 `:diff()`，且未套蓝、未染金 | `获得[blue]{Block}[/blue]点[gold]格挡[/gold]。` |
| 描述无句号、半角逗号（部分 mod 文本常见） | 与游戏内其它文本不一致 | 全角「，」+「。」 |
| 描述写"每回合"但代码用 `BeforeCombatStart` | 文案与行为不符 | 文案/触发器成对修改 |
| 拾取类效果没设 `HasUponPickupEffect` | 可被交易/复制，逻辑错乱 | 置 `true` |
| 图标给 `.tres` 图集路径 | mod 没有打包图集 | 直接给 `res://<modid>/images/relics/*.png` |
| `ModifyMaxEnergy` 不判 `player == Owner` | 多人游戏给所有人加能量 | 先判断归属 |
| 描述里手写 `[purple]` 附魔名 | 遗物没有附魔词条机制 | 删掉 |
