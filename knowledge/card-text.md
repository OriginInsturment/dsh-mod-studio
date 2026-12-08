# 卡牌描述规范

> 依据：游戏原版 `localization/zhs/cards.json`（587 条 description）与卡牌模型变量注入逻辑；括号里的数字是原版命中条数，可直接当取舍标准。示例统一使用通用 mod 卡牌，不绑定具体工程。

## 1. 基本规则

| # | 规则 | 做法 | 原版证据 |
|---|------|------|----------|
| 1 | 一句一行 | 子句之间用 `\n`；不写 `-`、`•`、`1.` | 300/587 是多行 |
| 2 | 整段以 `。` 收尾 | 每个效果子句自带句号；不要用 `：` 或 `；` 收句 | 560/587 以 `。` 结尾，0 条以 `：` 结尾 |
| 3 | 中文全角标点 | 正文用 `，。：、`；只有 `{...}` 内部才用半角 | 仅 6 条出现半角 `,` |
| 4 | 术语染金 | 状态/牌堆/动作名用 `[gold]...[/gold]`，数字与量词不染 | 416/587 含 `[gold]` |
| 5 | 数值走变量 | 可升级/被能力改写的值写 `{X:diff()}`；固定值写阿拉伯数字（`2张`、`3层`） | `抽1张牌` 10 次、`抽一张牌` 2 次 |
| 6 | 不留英文空格 | `获得{Block:diff()}点[gold]格挡[/gold]。` | — |
| 7 | 关键词不进正文 | `消耗`/`虚无`/`固有`等交给 `CanonicalKeywords`，正文只在需要时点名 | — |

关键词染色频次（原版）：格挡 119、手牌 107、抽牌堆 37、力量 31、易伤 29、生成 28、消耗 23、虚弱 22、弃牌堆 21；其次灾厄、铸造、中毒、小刀、召唤、升级、虚无、敏捷、保留、变化。动作名（`[gold]变化[/gold]`、`[gold]召唤[/gold]`）同样染金。

### 1.1 变量与 formatter

变量由 `CanonicalVars` 里的 `DynamicVar` 提供（`CardModel.cs:453`），ID 即占位符名；`DynamicVars.Damage/Block/Cards/Energy/Heal` 是便捷访问器（`DynamicVarSet.cs:24-70`）。

| 占位符 | var 类 | 典型写法 |
|---|---|---|
| `{Damage}` | `DamageVar(12m, ValueProp.Move)` | `造成{Damage:diff()}点伤害。` |
| `{Block}` | `BlockVar(10m, ValueProp.Unpowered)` | `获得{Block:diff()}点[gold]格挡[/gold]。` |
| `{Cards}` | `CardsVar(2)` | `抽{Cards:diff()}张牌。` |
| `{Energy}` | `EnergyVar(1)` | `获得{Energy:energyIcons()}。` |
| `{energyPrefix}` | 自动注入 | `获得{energyPrefix:energyIcons(1)}。`（固定 1 费） |
| `{Repeat}` | `RepeatVar(3)` | `造成{Damage:diff()}点伤害{Repeat:diff()}次。` |
| `{Heal}` `{HpLoss}` `{MaxHp}` `{Gold}` | 同名 Var | `回复{Heal:diff()}点生命。`、`失去{HpLoss:diff()}点生命。` |
| `{StrengthPower}` / `{DexterityPower}` | `PowerVar<StrengthPower>` | `获得{StrengthPower:diff()}点[gold]力量[/gold]。` |
| `{VulnerablePower}` / `{WeakPower}` / `{PoisonPower}` / `{DoomPower}` | `PowerVar<T>` | `给予{VulnerablePower:diff()}层[gold]易伤[/gold]。` |
| `{Summon}` / `{Forge}` / `{Stars}` | 同名 Var | `[gold]召唤[/gold]{Summon:diff()}。`、`获得{Stars:starIcons()}。` |
| `{CalculatedDamage}` | `CalculatedDamageVar` | `造成{CalculatedDamage:diff()}点伤害。`（全身撞击） |

formatter：`:diff()` 高于基础值变绿、低于变红（升级/战斗预览用）；`:inverseDiff()` 反向；`:energyIcons()`、`:starIcons()` 渲染成图标；`{X:cond:>0?甲|乙}` 条件分支；`{X:choose(1|2):一|二|其他}`；`{IfUpgraded:show:升级文本|未升级文本}`。

### 1.2 颜色与标签

- `[gold]` 是**术语**标记，不是强调标记；由它触发的悬浮提示靠 `ExtraHoverTips` 补（RitsuLib 为 `AdditionalHoverTips`），不靠文字本身。
- `[blue]` 在原版卡牌里只有 1 处（`DEPRECATED_CARD` 的整句弃用说明），说明"数值不要套蓝"。少数 mod 会用它强调非术语短语（如“抽牌堆顶”“技能牌”）。**结论**：卡牌正文默认不用 `[blue]`；确需强调短语时才用，且不要与 `[gold]` 叠在同一词上。
- `[img]res://<modid>/images/packs/sprite_font/xxx_power.png[/img]` 只用于**自定义能力图标**。原版卡牌 0 处 `[img]`（能力有打包图集）；mod 能力没有打包图集时，可用 `[img]` 引用自己的图标，如 `获得{<PowerName>:diff()}[img]res://<modid>/images/packs/sprite_font/<icon>.png[/img]。`
- `[purple]` 由引擎自动追加附魔词条（`CardModel.cs:1091-1094`），卡面正文不要手写。

### 1.3 自动注入的上下文变量

`GetDescriptionForPile` 会注入（`CardModel.cs:1065-1076`）：`IfUpgraded`、`OnTable`、`InCombat`、`IsTargeting`、`TargetType`、`GainsBlock`、`energyPrefix`、`singleStarIcon`。所以不需要为它们写 `CanonicalVars`。常用写法：

- `{IfUpgraded:show:所有牌|一张牌}`（武装 ARMAMENTS）；也可用它塞整句：`{IfUpgraded:show:\n抽一张牌。|}`
- `{InCombat:\n（命中{CalculatedHits:diff()}次）|}`：只在战斗中追加预览
- `{IsTargeting:\n（造成{CalculatedDamage:diff()}点伤害）|}`：选中目标时才显示实际值

## 2. 按效果的子句模板

| 效果 | 模板 | 出处 |
|---|---|---|
| 单体伤害 | `造成{Damage:diff()}点伤害。` | `STRIKE_IRONCLAD` |
| 多段（固定 2） | `造成{Damage:diff()}点伤害两次。` | `TWIN_STRIKE`、`DAGGER_SPRAY` |
| 多段（变量） | `造成{Damage:diff()}点伤害{Repeat:diff()}次。` / `…伤害X次。` | `SWORD_BOOMERANG`、`WHIRLWIND` |
| 多段（固定 3） | `造成{Damage:diff()}点伤害3次。` | 自定义卡牌通用写法 |
| 全体伤害 | `对所有敌人造成{Damage:diff()}点伤害。` | `HAZE` |
| 格挡 | `获得{Block:diff()}点[gold]格挡[/gold]。` | `DEFEND_IRONCLAD` |
| 抽牌 | `抽{Cards:diff()}张牌。`（固定则 `抽1张牌。`） | `SHRUG_IT_OFF`、`DAGGER_THROW` |
| 能量 | `获得{Energy:energyIcons()}。` | `ADRENALINE`、`ALIGNMENT` |
| 施加负面（单体） | `给予{VulnerablePower:diff()}层[gold]易伤[/gold]。` | `BASH`、`DEADLY_POISON` |
| 施加负面（全体） | `给予所有敌人{PoisonPower:diff()}层[gold]中毒[/gold]。` | `HAZE` |
| 多个负面（同句） | `给予所有敌人{Power:diff()}层[gold]虚弱[/gold]和[gold]易伤[/gold]。` | `SHOCKWAVE` |
| 获得增益 | `获得{StrengthPower:diff()}点[gold]力量[/gold]。` | `INFLAME`、`FOOTWORK` |
| 条件/升级差异 | `如果…，则…。` / `{IfUpgraded:show:…\|…}` | `BUBBLE_BUBBLE`、`ARMAMENTS` |
| 自定义/触发 | 以触发时机开头：`在你的回合开始时，…。` | `DEMON_FORM`、`HELLO_WORLD` |

**数字风格**：固定次数用「两次」（9 处）而不是「2次」；`{Repeat:diff()}次`（14 处）承载可变次数；mod 也可以统一用「2次/3次/4次/6次」，但同一个 mod 内不要三种混用。

## 3. 子句顺序

推荐流水线（生成器按此排序）：

`代价（失去生命/消耗/弃牌） → 条件与装填（若…/子弹激发/前置增益） → 伤害/格挡 → 抽牌/能量 → 施加状态 → 自定义或延迟效果`

原版两两先后统计（任意距离，非仅相邻）：

| 对比 | 前者在前 : 后者在前 | 结论 |
|---|---|---|
| 伤害 vs 施加状态 | 19 : 0 | 伤害先写 |
| 伤害 vs 抽牌/牌堆操作 | 25 : 0 | 伤害先写 |
| 伤害 vs 能量 | 15 : 0 | 伤害先写 |
| 格挡 vs 抽牌 | 16 : 1 | 格挡先写 |
| 能量 vs 抽牌 | 8 : 4 | 能量多在前 |
| 失去生命 vs 能量 | 3 : 1 | 代价最前 |
| 条件 vs 能量 | 10 : 5 | 条件先写 |

三条硬规则：**代价在最前**（`BLOODLETTING`、`OFFERING`）、**伤害/格挡在资源句之前**（`POMMEL_STRIKE`、`BACKFLIP`）、**资源句在状态句之前**。第三条证据最弱：原版同时含两者的只有 5 张（`SCOURGE` 先状态后抽牌，`NEUROSURGE` 先抽牌后状态），按推荐顺序写即可。

**例外**：当状态会影响本次伤害时，把它提到伤害句前面。原版 `BASH` 是"伤害→易伤"（19:0 的主流），但若某张自定义卡先给予“使本次伤害放大”的状态，就应先写状态再写伤害；判断标准：**读者是否需要先知道这个状态才能理解伤害数字**。

## 4. 生成器字段映射

| 效果字段 | 生成的中文行 |
|---|---|
| `damageValue` + 单体 | `造成{Damage:diff()}点伤害。` |
| `damageHits = 2` | `造成{Damage:diff()}点伤害两次。` |
| `damageHits > 2` 固定 | `造成{Damage:diff()}点伤害{n}次。` |
| `damageHits` 变量 | `造成{Damage:diff()}点伤害{Repeat:diff()}次。`（或 `X次`） |
| `target = AllEnemies` | 把 `造成` 换成 `对所有敌人造成`：`对所有敌人造成{Damage:diff()}点伤害。` |
| `blockValue` | `获得{Block:diff()}点[gold]格挡[/gold]。` |
| `drawCards` | `抽{Cards:diff()}张牌。`；等于 1 且固定时 `抽1张牌。` |
| `energyGain` | `获得{Energy:energyIcons()}。`；固定 1 点 `获得{energyPrefix:energyIcons(1)}。` |
| `applyPower`（Debuff） | `给予{<PowerName>:diff()}层[gold]<中文名>[/gold]。`；全体加 `给予所有敌人` |
| `gainPower`（Buff） | `获得{<PowerName>:diff()}点[gold]<中文名>[/gold]。`（层数型：`层`） |
| `hpLoss` | `失去{HpLoss:diff()}点生命。` |
| `heal / maxHp / gold` | `回复{Heal:diff()}点生命。` / `获得{MaxHp:diff()}点最大生命。` / `获得{Gold:diff()}金币。` |
| `customPowerIcon` | `获得{<PowerName>:diff()}[img]res://<modid>/images/packs/sprite_font/<icon>.png[/img]。` |
| `upgradeOnlyText` | `{IfUpgraded:show:<升级后文本>\|}`，需要时把 `\n` 放进分支 |
| `customText` | 原样追加为最后一行（仍是 `。` 收尾） |

拼接顺序 = 第 3 节流水线；面向玩家的文本里不要出现 `Target`、`AllEnemies` 等枚举名。

## 5. 示例

```
TWIN_STRIKE（原版·双重打击）
"造成{Damage:diff()}点伤害两次。"
固定两段写「两次」，不加 `{Repeat}`。
```

```
BACKFLIP（原版·后空翻）
"获得{Block:diff()}点[gold]格挡[/gold]。\n抽2张牌。"
格挡在前、抽牌在后；固定 2 张直接写数字。
```

```
BASH（原版·痛击）
"造成{Damage:diff()}点伤害。\n给予{VulnerablePower:diff()}层[gold]易伤[/gold]。"
伤害→状态的标准型；状态是给目标的、不影响本段伤害。
```

```
MOD-CUSTOM_RESOURCE_CARD（自定义·资源卡）
"[gold]装填[/gold]{<CustomVar>:diff()}。\n造成{Damage:diff()}点伤害2次。"
装填句在最前，伤害 2 次用阿拉伯数字。
```

```
MOD-UPGRADE_CARD（自定义·升级追加文本）
"获得{<PowerName>:diff()}[img]res://<modid>/images/packs/sprite_font/<icon>.png[/img]。{IfUpgraded:show:\n抽一张牌。|}"
自定义能力用 [img] 代图标；升级追加整句用 IfUpgraded 包住换行。
```

## 6. 反模式

| 反模式 | 问题 | 改法 |
|---|---|---|
| `给予易伤2层,造成伤害。` | 半角逗号 + 一句塞两效果 | 拆两行、全角句号 |
| `[gold]伤害[/gold]{Damage:diff()}` | 数值与量词被染金，原版不这样做 | `造成{Damage:diff()}点伤害。` |
| `获得{Block:diff()}点格挡` | 缺句号 | 补 `。` |
| `造成2点伤害。` 但升级 +3 | 写死数字，升级预览不会变绿 | 改 `造成{Damage:diff()}点伤害。` |
| 同段混用 `2次` 与 `两次` 与 `{Repeat:diff()}次` | 阅读不一致 | 固定值统一「两次」，变量统一 `{Repeat:diff()}次` |
| `{Block}` 不带 `:diff()` 却指望变绿 | `:diff()` 才是变色开关 | 补 formatter |
| 用 `[blue]` 标关键词（如 `[blue]易伤[/blue]`） | 蓝色是强调、金色才是术语 | 术语换 `[gold]` |
| 手动写 `[purple]` 附魔句 | 引擎会自动追加，重复 | 删掉，交给 `enchantments.json` |

## 7. 落地清单

1. `localization/zhs/cards.json` 键：`{MODID}-{CLASS_SNAKE}.title` / `.description`（键格式取决于所使用的前置库）。
2. 每个动态值在 `CanonicalVars` 建 var，描述用同名占位符 + `:diff()`，`OnUpgrade` 里 `UpgradeValueBy`。
3. 关键词/提示走 `CanonicalKeywords` + `ExtraHoverTips`（RitsuLib 为 `AdditionalHoverTips`）；自定义能力图标放 `res://<modid>/images/packs/sprite_font/` 并用 `[img]` 引用。
