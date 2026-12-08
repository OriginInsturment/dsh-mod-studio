# Creation Studio 设计文档 → 预设管线

创作台把设计文档当作**可复核的输入**，而不是直接执行的自然语言。解析器只识别本文档列出的结构；无法确认的句子会保留为描述并产生 warning，永远不会被猜成游戏逻辑。

## 1. 文档结构

最少只需要一个类别标题和条目。支持三种写法。

### 标题 + 字段列表

```markdown
## 卡牌

### 烈焰斩
- 类名：FlameSlash
- 类型：攻击
- 稀有度：普通
- 费用：1
- 目标：所有敌人
- 效果：对所有敌人造成 6 点伤害，并施加 2 层易伤。
- 升级：伤害 +3
- 关键词：消耗
```

### 标题 + 表格

```markdown
## 卡牌

| 名称 | 类名 | 类型 | 费用 | 稀有度 | 目标 | 效果 |
| --- | --- | --- | --- | --- | --- | --- |
| 烈焰斩 | FlameSlash | 攻击 | 1 | 普通 | 所有敌人 | 造成 6 点伤害并施加 2 层易伤。 |
```

### 紧凑列表

```markdown
## 卡牌
- 烈焰斩：1 费攻击牌，造成 6 点伤害，抽 1 张牌。
```

类别标题支持：角色、卡牌、遗物、状态、药水、事件、附魔；也接受英文 `character / cards / relics / powers / potions / events / enchantments`。

字段名支持中英文，例如 `类名 / className`、`类型 / type`、`费用 / cost`、`目标 / target`、`效果 / effect`、`升级 / upgrade`、`稀有度 / rarity`、`关键词 / keywords`。

## 2. 类名规则

- 优先使用 `类名` / `className` / `英文名`。
- 没有显式类名时，从 ASCII 名称生成 PascalCase。
- 中文等非 ASCII 名称会生成 `Card1`、`Relic1` 等占位类名，并给出 warning。导入后请在预设中改成合法类名。
- 类名与已有草稿或工程类冲突时，导入器会跳过该候选并在 skipped 中报告 `class-already-exists`，不会覆盖或静默改名。

## 3. 效果语法

支持的效果动作：

| 动作 | 中文写法示例 | 生成 |
| --- | --- | --- |
| `damage` | 造成 6 点伤害；造成 6 点伤害 2 次 | `DamageCmd.Attack` |
| `block` | 获得 5 点格挡 | `CreatureCmd.GainBlock` |
| `draw` | 抽 2 张牌 | `CardPileCmd.Draw` |
| `energy` | 获得 1 点能量 | `PlayerCmd.GainEnergy` |
| `stars` | 获得 1 颗星星 | `PlayerCmd.GainStars` |
| `power` | 施加 2 层易伤；获得 2 点力量 | `PowerCmd.Apply<T>` |
| `heal` | 回复 5 点生命 | `CreatureCmd.Heal` |
| `maxhp` | 最大生命 +3 | `CreatureCmd.GainMaxHp` |
| `gold` | 获得 20 金币 | `PlayerCmd.GainGold` |
| `losehp` | 失去 3 点生命 | `CreatureCmd.Damage(...Unpowered...)` |
| `forge` | 铸造 2 | `ForgeCmd.Forge` |
| `summon` | 召唤 1 | `OstyCmd.Summon` |

目标词：`任意敌人 / 所有敌人 / 随机敌人 / 任意友方 / 所有友方 / 任意玩家 / 自身 / 无目标 / 指定位置 / 奥斯提`，以及对应英文。

状态名映射：易伤、虚弱、脆弱、中毒、力量、敏捷、人工制品、再生、荆棘、无实体、燃烧。未列出的状态可在高级效果中直接写类名。

### 升级语法

`升级` 字段支持相对值和绝对值：

```markdown
- 升级：伤害 +3，费用 -1
- 升级后造成 9 点伤害
- 升级后获得 5 点格挡
- 升级后获得 固有
- 升级后失去 消耗
```

## 4. 高级语义效果

结构化字段只覆盖卡牌/遗物/药水最常用的效果。其余动作写入预设的 `semanticEffects`，在卡牌、遗物、药水预设的「语义效果」编辑器中每行一个：

```text
heal 5
maxhp 3
gold 20
power 2 Vulnerable x1 AllEnemies
```

行格式：`动作 数值 [状态类名] [x次数] [目标]`。

- 卡牌支持全部动作。
- 药水支持全部动作。
- 遗物只对 `turn-start` 时机稳定生成需要 `PlayerChoiceContext` 的动作；其他时机产生 warning，并生成 TODO。
- 事件选项的效果目前只保存和提示，不生成战斗命令。

## 5. 导入与预览

浏览器：设计文档页 →「解析为预设」→ 复核候选 → 「预览生成」或「导入选中」。

Agent：`mod_studio` 工具的 `parse`、`import`、`preview`、`sync` 使用同一套解析和生成代码。

CLI：

```bash
mod-studio parse DESIGN.md --json
mod-studio import DESIGN.md --write --sync
mod-studio preview --json --content
```

## 6. 诊断

`preview-generation` 和同步报告都会包含 diagnostics：

- `error`：生成结果一定缺少目标/状态类等关键信息。
- `warning`：某个动作在当前上下文只能生成 TODO，或名称/类名需要人工修正。
- `info`：纯原版模式、BaseLib 药水/附魔手动生成等预期行为。

诊断不会阻止同步；冲突和用户手改仍由所有权清单单独保护。
