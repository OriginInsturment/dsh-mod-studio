# 变量与动态描述（卡牌 / 遗物 / 药水 / 附魔 / 能力）

来源：杀戮尖塔 2 Mod 制作教程《变量与描述》
<https://tutorials.sts2modding.com/docs/05-variable-and-description/>（CC BY-NC-SA 4.0）
以及游戏源码 `MegaCrit.Sts2.Core.Localization` / `Formatters` / `HoverTips`。

## 1. 描述是 RichTextLabel

本地化文本会作为 Godot 的 RichTextLabel 解析，所以 BBCode 和游戏自定义 tag 都能用：

| 标签 | 作用 |
| --- | --- |
| `[b]…[/b]` / `[i]…[/i]` / `[u]…[/u]` | 粗体 / 斜体 / 下划线 |
| `[color=red]…[/color]` | 任意颜色 |
| `[gold]…[/gold]` `[blue]…[/blue]` `[red]…[/red]` `[green]…[/green]` | 游戏常用颜色 |
| `[purple]…[/purple]` `[orange]…[/orange]` `[pink]…[/pink]` `[aqua]…[/aqua]` | 更多游戏颜色 |
| `[img]res://…[/img]` | 内联图片/图标 |
| `[jitter]…[/jitter]` `[sine]…[/sine]` `[rainbow]…[/rainbow]` | 动画文字 |

创作台在预览中支持 `gold/blue/red/green/purple/orange/aqua/pink` 和 `[img]`；
未知 tag 会被安全移除，不会把标记直接显示给玩家。

## 2. 占位变量

`{Name}` 会被 `DynamicVars` 中同 ID 的变量替换，可以带 formatter：`{Name:diff()}`。

| 占位符 | 对应变量类 | 示例 |
| --- | --- | --- |
| `{Damage}` | `DamageVar` | `造成{Damage:diff()}点伤害。` |
| `{Block}` | `BlockVar` | `获得{Block:diff()}点格挡。` |
| `{Cards}` | `CardsVar` | `抽{Cards:diff()}张牌。` |
| `{Energy}` | `EnergyVar` | `获得{Energy:energyIcons()}。` |
| `{energyPrefix}` | 固定数值能量前缀 | `获得{energyPrefix:energyIcons(1)}。` |
| `{Repeat}` | `RepeatVar` | `造成{Damage:diff()}点伤害{Repeat:diff()}次。` |
| `{Heal}` | `HealVar` | `回复{Heal:diff()}点生命。` |
| `{HpLoss}` | `HpLossVar` | `失去{HpLoss:inverseDiff()}点生命。` |
| `{MaxHp}` | `MaxHpVar` | `获得{MaxHp:diff()}点最大生命。` |
| `{Gold}` | `GoldVar` | `获得{Gold:diff()}金币。` |
| `{Summon}` | `SummonVar` | `召唤{Summon:diff()}。` |
| `{Forge}` | `ForgeVar` | `铸造{Forge:diff()}。` |
| `{Stars}` | `StarsVar` | `获得{Stars:starIcons()}。` |
| `{StrengthPower}` | `PowerVar<StrengthPower>` | `获得{StrengthPower:diff()}点力量。` |
| `{WeakPower}` | `PowerVar<WeakPower>` | `给予{WeakPower:diff()}层虚弱。` |
| `{CalculatedDamage}` | `CalculatedDamageVar` | `（造成{CalculatedDamage:diff()}点伤害）` |
| `{CalculatedBlock}` | `CalculatedBlockVar` | `（获得{CalculatedBlock:diff()}点格挡）` |

卡牌上下文中还会注入 `singleStarIcon`、`InCombat`、`IsTargeting`、`OnTable`、`IfUpgraded`。
能力上下文会注入 `Amount`、`OnPlayer`、`IsMultiplayer`、`PlayerCount`、`OwnerName`、
`ApplierName`、`TargetName`。

## 3. formatter

| formatter | 说明 | 示例 |
| --- | --- | --- |
| `diff()` | 高于基础值变绿、低于变红 | `造成{Damage:diff()}点伤害。` |
| `inverseDiff()` | 反向：高于基础值变红 | `失去{HpLoss:inverseDiff()}点生命。` |
| `energyIcons()` | 把数值渲染成角色能量图标；≤3 个时重复图标，>3 时“数字 + 图标” | `获得{Energy:energyIcons()}。` |
| `starIcons()` | 渲染辉星图标，规则同上 | `获得{Stars:starIcons()}。` |
| `IfUpgraded:show` | 升级/未升级分支 | `{IfUpgraded:show:升级文本|未升级文本}` |
| `cond` | 条件分支 | `{IsTemporary:cond:>0?\n战斗结束时移除|}` |
| `choose` | 按索引/值选择 | `{X:choose(1|2|3):one|two|three|other}` |
| `abs` / `percentMore` / `percentLess` | 绝对值 / 百分比 | `额外造成{Boost:percentMore()}%伤害。` |
| `plural` / `list` | 英文复数 / 列表拼接 | `Draw {Cards} {Cards:plural:card|cards}.` |

`energyIcons` 的真实图标路径来自角色卡池：

```text
[img]res://images/packed/sprite_fonts/<prefix>_energy_icon.png[/img]
```

BaseLib 自定义池通常提供 `TextEnergyIconPath`（例如 `res://<modid>/images/charui/text_energy.png`）。
创作台会优先用工程里的 `text_energy.png`，其次 `*_energy_icon.png`，再退回文字“X 点能量”。

## 4. 代码中的写法

```csharp
protected override IEnumerable<DynamicVar> CanonicalVars => [
    new DamageVar(12, ValueProp.Move),
    new CardsVar(2),
];
```

```json
{
  "MOD_CARD_X.description": "造成[blue]{Damage:diff()}[/blue]点伤害。\n抽[blue]{Cards:diff()}[/blue]张牌。"
}
```

升级变化：

```csharp
protected override void OnUpgrade()
{
    DynamicVars.Damage.UpgradeValueBy(3);
    DynamicVars.Cards.UpgradeValueBy(1);
    base.EnergyCost.UpgradeBy(-1);
    AddKeyword(CardKeyword.Innate);
}
```

## 5. ExtraHoverTips

描述里的关键词/状态/格挡/能量通常需要额外悬浮提示：

```csharp
using MegaCrit.Sts2.Core.HoverTips;

protected override IEnumerable<IHoverTip> ExtraHoverTips => [
    HoverTipFactory.FromKeyword(CardKeyword.Innate),
    HoverTipFactory.FromPower<VulnerablePower>(),
    HoverTipFactory.ForEnergy(this),
    HoverTipFactory.Static(StaticHoverTip.Block),
];
```

遗物/药水/能力同样有 `ExtraHoverTips`；`ForEnergy(this)` 会使用对应角色池的能量图标。

自定义静态提示不要直接 `new HoverTip(...)`：BaseLib 用 `[CustomEnum("CUSTOM_TIP")] public static StaticHoverTip CustomTip;` 声明枚举值，再用 `HoverTipFactory.Static(ModHoverTips.CustomTip)` 生成；RitsuLib 用 `DynamicEnumValueRegistry<StaticHoverTip>` 注册后同样通过 `HoverTipFactory.Static` 引用。`static_hover_tips.json` 键为 `{MODPREFIX}-{CUSTOM_TIP}.title/.description`。

## 6. 创作台约定

- 卡牌/遗物/药水/附魔的自动描述都保留 `{Damage:diff()}`、`{Energy:energyIcons()}`
  这类占位符，让游戏在运行时按角色和升级状态计算。
- 预览会把占位符解析成当前工程的数值、颜色和内联图标；搜索/纯文本索引使用去掉标记的文字。
- 同步到本地化时，自动描述（未手动改写）会写入带富文本标记的字符串，而不是纯文本。
- 自定义动态变量同步后写入 `static_hover_tips.json`；卡牌/遗物代码通过
  `CanonicalVars` / `ExtraHoverTips` 关联这些提示。
