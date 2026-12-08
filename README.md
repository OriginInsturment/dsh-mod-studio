# 杀戮尖塔2创作台 / StS2 Creation Studio

杀戮尖塔 2 mod 创作页面（v1.0.25）。它可以直接新建 Godot 4.5.1 Mono mod 工程，也可以读取现有工程里的卡牌、状态（PowerModel）、遗物、角色、药水、事件、附魔与本地化，用可视化内容库、结构化预设和描述生成器制作新内容；设计文档可以解析为可复核的预设，并通过共享的语义代码管线生成 C#；概念设计文档可以解析为项目专属的设计参考；Agent 工具与 CLI 复用同一套 Host 操作。最后只在你明确同步时写入 C# 与本地化。

## 入口

左侧栏「杀戮尖塔2创作台」图标 → 主面板。没有工程时先选择包含 `project.godot` 与 `.csproj` 的文件夹（也支持手动输入绝对路径），或按「新建 Godot 工程」创建 Godot 4.5.1 Mono 工程。当前工程会保存在 `$DSH_HOME/mod-studio/state.json`。顶部工程栏右侧的「移除当前工程」只从创作台卸载，不删除工程文件，便于切换或新建工程。

## DSH 兼容性（v1.0.21）

- 目录选择先读取当前 Host 的 `directoryPicker.capability().kind`：`native` 使用原生选择器，`browse` 使用创作台内的目录浏览弹窗。源码目录、工程目录、新建工程父目录共用同一流程；始终支持输入绝对路径。
- 目录浏览支持面包屑、路径跳转、空目录、加载错误重试与截断提示；仅能确认已成功加载的当前目录。取消不会自动启动另一种选择器；过期目录请求与卸载后的结果会丢弃。
- 本机 Desktop 的原生选择优先使用 Desktop bridge，远程连接使用 Host 的选择接口；原生窗口显示在 Host 所在机器。
- Agent 工具入口按声明的参数结构检查类型、枚举、必填项及未知字段，避免原始工具注册绕过参数校验。
- Agent 工具在排队执行前及设计解析后写入前检查 DSH 取消信号；已进入文件写入阶段的操作仍按原有事务流程完成。
- `preview` 与 `drafts` 的模型可见输出包含内容数据，最多 100,000 字符，超出会明确提示截断。
- 对照接口版本：DSH `0.2.2-rc.5`；其他版本尚未做完整运行矩阵验证。

## 基础库与外部依赖

- 概览页可以手动选择当前工程的基础库：
  - `无（纯原版）`
  - `BaseLib`
  - `RitsuLib`
- 默认按 `.csproj` 与 Mod 清单自动检测；手动选择会覆盖检测结果并保存到 `$DSH_HOME/mod-studio/projects/<工程哈希>.json`。
- 代码生成和本地化键规则跟随选择：
  - BaseLib：命名空间前缀键，`Custom*Model` 骨架；
  - RitsuLib：`MOD_CATEGORY_CLASS` 键，`Mod*Template` 骨架；
  - 无：代码同步进入手动模式，不生成基础库代码；本地化使用类名键（`CLASS.title` 等），需自行接入原版注册。
- 外部库依赖可以在概览页添加/删除，会写入 Mod 清单的 `dependencies`，并保留已有 BaseLib/RitsuLib 依赖和版本字段。
- 创作台只生成所选基础库的代码；外部库的代码生成由外部库自行负责，创作台不会为它们生成类。

## 子页面

| 页面 | 作用 |
|---|---|
| 概览 | 顶部工作区使用工程角色的 `char_select_bg` / `CharacterSelectBg` 背景图（没有时回退渐变）；Mod 清单、基础库、卡牌基类、池、文档、本地化、入口检测、内容库统计、上次同步；快速操作（补全本地化、翻译本地化、创建 Enum）；日志在「控制台」查看 |
| 设计文档 | 多份设计/合法性/基线文档；**吸收工程 Markdown/文本** 或 **引用 DOCX/PDF**；从当前草稿生成基线；把概念设计文档解析为项目专属的**设计参考（仅供参考）** |
| 角色 | 大幅角色卡：图标、描述、HP/金币/性别、起始卡与起始遗物；**保存预设后可保留多条角色预设**，新建角色自带标准打击/防御各 4 张起手；**卡池/遗物池/药水池类名由角色类名自动派生**并随角色代码一并生成；「展开详情」查看类名、基类、池、本地化键与来源；可一键复制为创作台预设 |
| 卡牌库 | 读取代码中全部卡牌（卡图、本地化描述、费用/类型/稀有度、代码数值）；`库 / 新增卡牌预设` 两个子模式；按稀有度 + 名称排序 |
| 状态 | 读取代码中全部 `PowerModel` / `CustomPowerModel` / `ModPowerTemplate`；类型、叠层、图标、描述；可新增状态预设 |
| 遗物库 | 读取代码中全部遗物；`库 / 新增遗物预设`；预设字段参考 `RelicModel`，可按效果生成描述 |
| 事件 / 药水 / 附魔 | 读取工程现有内容 + 草稿；新增预设、编辑、删除 |
| 代码结构 | 默认只显示 **Manager / 单例 / 事件管理器** 等关键结构；可切换全部；显示基类、注解、文件:行 |
| 控制台 | 记录创作台执行过的操作、成功/失败状态和结果详情；支持筛选与清空 |
| 知识库 | 基础、RitsuLib 入门/总览/内容制作/玩法系统/模组工具、**代码生成规范**、卡牌描述规范、遗物描述与字段 |
| 更多 | 充能球、先古之民、怪物、时间线、音频等扩展位 |

## 内容库与同步状态

- 每张卡/状态/遗物都会合并两类来源：**代码中已有内容**（只读详细，可从该类创建草稿）和**创作台草稿**。
- 状态标记：
  - ✓ 已同步：生成文件记录在 `.modstudio/manifest.json`；
  - 红色 ! 未同步：只是预设，按「同步到代码」后才会写入；
  - 代码中：工程里已有该类，但不是创作台生成的文件。
- 库列表只显示名称、费用、稀有度、状态等简要信息；点击后在右侧查看完整描述、数值、本地化键与 `文件:行`。

## 卡牌预设

- 结构化字段：类型/稀有度/目标/费用/卡池；攻击（伤害、次数、升级）；格挡；抽牌；能量；施加或获得状态（`Vulnerable`、`Weak`、`Strength`、项目自定义 Power 等）。
- 目标覆盖 `TargetType` 全枚举：任意敌人、全体敌人、随机敌人、任意非自身友方单位、全体友方单位、任意玩家、自身、无目标、指定位置（无生物）、奥斯提。
- 状态效果行明确区分「基础层数」与「升级增加」：第二个数字只影响升级后数值，右侧「显示升级后预览」会同步改变描述；状态行下方显示基础/升级后总层数和状态词条解释。
- 每个状态效果可单独覆盖目标（跟随卡牌目标、任意敌人、全体敌人、随机敌人、任意友方、全体友方、任意玩家、自身、奥斯提）。
- **描述生成**：按效果生成 `造成{Damage:diff()}点伤害。`、`获得{Block:diff()}点[gold]格挡[/gold]。`、`抽{Cards:diff()}张牌。`、`给出{...}` 等标准句式；可以手动改写，手动后不再自动覆盖。
- 卡图/卡框路径支持 `res://` 或工程相对路径，并可从工程图片中下拉选择、实时预览。
- 生成代码时，RitsuLib 工程写 `CardAssetProfile.PortraitPath` / `FramePath`；BaseLib 工程的卡框写入注释（基类没有公开的单卡卡框覆盖点）。

## 卡牌库画面

- 卡牌按游戏内卡牌比例（598×844）绘制：卡图、费用、名称缎带、类型角标、描述区。
- 默认素材已内置：卡牌未指定卡图时使用原版「打击」卡图 `card-default.png`；状态、附魔、遗物、药水未指定图标时使用 `power-default.png`。
- 卡框是插件内置素材（`assets/frames/` 的 attack/skill/power/ancient/quest/default 卡框与 banner/ancient-banner 缎带），不依赖源码区即可显示；技能/能力卡框会做色相区分。
- 卡牌描述在服务端把富文本解析为纯文本与彩色富文本：`{Damage:diff()}` 等占位符按代码中的 `DamageVar`/`BlockVar`/`CardsVar`/`EnergyVar`/`PowerVar`/自定义 Var 求值，`[gold]`/`[blue]` 渲染成颜色，`[img]res://...[/img]` 会直接渲染为内联图标。
- 无法静态求值的运行时变量显示为 `[gold]目标状态数[/gold]` 这类模糊描述，不会丢失语义。
- 每张卡同时提供**升级前 / 升级后**描述，默认升级前；**库内**工具栏和**详情卡**各自有独立切换，互不覆盖。升级值来自 `OnUpgrade` 中的 `UpgradeValueBy`，升级新增/移除的关键词（固有、保留、消耗等）和费用变化也会体现在卡面与详情中。
- 描述中的 `[gold]`/`[blue]` 关键内容会渲染成不同颜色；无法静态求值的变量会显示为 `[gold]目标状态数[/gold]` 之类的模糊描述，而不是空白或代码变量名。
- 搜索支持名称、类名、基础描述、升级后描述。

## 遗物预设

- 字段对应遗物基类：类名、名称、稀有度、池、起始遗物、小图标/轮廓/大图标、风味文本、动态数值与触发时机。
- 效果：抽牌、能量、格挡、治疗、最大生命、金币、状态、无；时机：回合开始、战斗结束、拾取时。
- 描述生成使用遗物文案习惯（`[blue]{Cards}[/blue]`、`{Energy:energyIcons()}`、`{Heal}` 等），可手动改写。
- 界面内附 `RelicModel` 字段参考；更详细说明见知识库「遗物描述与字段」。

## 状态（Power）子页面

- 扫描 `PowerModel`、`CustomPowerModel`、`ModPowerTemplate`，读取 `PowerType`、`PowerStackType`、`PowerInstanceType`、图标、描述与 `smartDescription`。
- 新增状态预设可生成 RitsuLib `ModPowerTemplate` 或 BaseLib `CustomPowerModel` 骨架（钩子仍需手写）。

## 一键翻译 zhs → en

概览页的「一键翻译 zhs → en」会：

- 读取 `<modid>/localization/zhs/` 下的 JSON 文本与 `.md/.markdown/.txt`；
- 保留 `{Damage:diff()}`、`[gold]`、`[img]...[/img]` 等占位符/标记，只翻译可见文字；
- 写入 `<modid>/localization/en/` 对应文件；
- 默认只补 en 中缺失的键，已有 en 文本不会被覆盖；再次点击会跳过；
- 优先使用批量机器翻译，网络不可用时用备用翻译接口；结果按文本缓存到 `$DSH_HOME/mod-studio/translation-cache.json`。

无法访问翻译服务时会报告失败条数，不会删除已有 en 文件。翻译会把 zhs 文本发送给第三方机器翻译服务（Google / MyMemory），仅用于生成 en 文件。

## 卡牌库（1.0.14）

- 稀有度与游戏 `CardRarity` 对齐：Basic / Common / Uncommon / Rare / Ancient / Event / Token / Status / Curse / Quest；不再使用 Special。筛选、排序、预设和生成代码同步使用这些值。
- 稀有度卡框：Ancient 使用原版远古卡框，Quest 使用原版任务卡框，其余按类型；`banner` / `ancient-banner` 也从原版图集提取为插件内置素材。
- 卡牌库、状态库、遗物库、药水库、附魔库、事件库、关键词/变量页和悬浮提示库在筛选后都会显示「总数 · 当前筛选数」。
- 卡面描述整体上下、左右居中；超出描述区域时自动缩小字号直到完整显示，悬停仍可看纯文本全文。
- 升级前后变化的数字、追加句和关键词会用不同颜色标出（升级后绿色、升级前琥珀色），不再用下划线点。
- 卡牌大小支持「小图标 / 大图标 / 超大图标 / 详细信息」四种模式，选择会保存到 localStorage；右侧详情可一键隐藏，让卡网格占满宽度。
- 能量描述按角色图标渲染：≤3 个显示多个图标，>3 用“数字 + 图标”；自动检测 `text_energy.png` / `*_energy_icon.png`。
- 概览的 Mod 清单等容器每行最多三个，超出自动换行；路径/依赖不再省略。
- 关键词按游戏 `CardKeywordOrder` 分为前序（描述上方：虚无、奇巧、保留、固有、不能被打出）和后序（描述下方：消耗、永恒），同类按英文名首字母排序。自定义关键词使用 `KeywordProperties(AutoKeywordPosition.Before/After)` 的位置。
- 卡牌库新增「关键词与变量」子页：合并源码区原版 `card_keywords.json` / `static_hover_tips.json`、当前 mod 同文件、工程中的 `[CustomEnum]` 关键词和 `DynamicVar` 类，并支持新增/编辑创作台预设。
- 卡牌预设新增关键词、升级追加/移除关键词、动态变量三组编辑器；缺少目标时可直接弹窗新增关键词预设、动态变量预设，或新增状态并同步进状态库。
- 导航新增「悬浮提示库」子页：查看所有自定义悬浮提示、引用次数（卡牌/遗物）、新增/编辑/删除；卡牌与遗物预设可直接引用或就地新增。
- 自定义提示同步写入 `static_hover_tips.json` 并生成 `HoverTips/ModHoverTips.cs`：BaseLib 用 `[CustomEnum]`，RitsuLib 用 `DynamicEnumValueRegistry<StaticHoverTip>`；卡牌/遗物通过 `HoverTipFactory.Static(ModHoverTips.X)` 引用，不直接 `new HoverTip`。
- 同步时会生成 `Scripts/Keywords/<类名>.cs`、`Scripts/DynamicVars/<类名>.cs`，并把关键词/变量标题与描述写入 `card_keywords.json` / `static_hover_tips.json`；卡牌代码会写 `CanonicalKeywords`、`AddKeyword`/`RemoveKeyword`、费用升级和自定义变量。

## 事件预设

- 事件预设至少包含初始阶段 `INITIAL` 和结束阶段 `END`；结束阶段没有选项。
- 事件预设包含名称、章节、事件故事、初始背景图，背景场景/布局场景，以及任意数量的中间阶段。
- 每个阶段可单独设置背景图或背景场景，并拥有独立页面文本；只有非结束阶段有选项。
- 每个选项包含选项键、标题、结果文本和跳转目标：
  - 结束阶段：生成 `SetEventFinished(...)`，使用结束阶段页面文本；
  - 其他页面 ID：生成 `SetEventState(...)` 并调用 `Open<PAGE>()`。
- 同步时按教程约定生成：
  - `events.json`：`.title`、`.description`、`.pages.INITIAL.description`、`.pages.<PAGE>.description`；
  - RitsuLib 选项键：`.pages.<PAGE>.options.<OPTION>`（单键文本）；同时写 `.title/.description` 供 BaseLib 显式 `LocString` 使用；
  - C#：BaseLib 生成 `CustomEventModel` + `Option(...)` + `PageDescription(...)`；RitsuLib 生成 `InitialOptionKey` / `ModOptionKey`、`SetEventState` 和 `SetEventFinished`；
  - `EventAssetProfile`：初始背景图、`BackgroundScenePath`、`LayoutScenePath`；
  - 各阶段背景图会通过 `SetEventState` 覆写 `Portrait` 纹理；阶段背景场景需要自定义布局场景实现。
- 初始页 ID 固定为 `INITIAL`；结束阶段没有「添加选项」按钮，也不会生成选项方法。

## 药水 / 附魔

- 两个子页面已按卡牌库/遗物库的结构重做：图标网格、稀有度/使用方式筛选、详情大图、富文本描述、数值与来源信息、预设编辑和实时预览。
- 药水代码会写 `PotionUsage`、`TargetType`、图片/轮廓路径和 `CardsVar`/`EnergyVar`/`HealVar`；附魔代码会写 `ShowAmount` 与图标路径。

## 描述与富文本

- 支持 `[gold]`、`[blue]`、`[red]`、`[green]`、`[purple]`、`[orange]`、`[aqua]`、`[pink]`、`[img]...[/img]`；预览按 RichTextLabel 渲染。
- 支持 `{Damage:diff()}`、`{Block:diff()}`、`{Cards:diff()}`、`{Energy:energyIcons()}`、`{Stars:starIcons()}`、`{IfUpgraded:show:...|...}`、`{X:cond:>0?...|...}`、`{X:choose(1|2|3):...}` 等占位/格式化写法。
- 工程里有 `text_energy.png` 或 `*_energy_icon.png` 时，能量描述按游戏规则显示图标：≤3 个重复图标，>3 用“数字 + 图标”；辉星同理。
- 卡牌/遗物预设可勾选静态悬浮提示，也可新增自定义悬浮提示预设；同步时写入 `static_hover_tips.json` 并生成 `ExtraHoverTips`（RitsuLib 为 `AdditionalHoverTips`）：能量使用 `HoverTipFactory.ForEnergy(this)`，格挡/铸造/召唤等使用 `HoverTipFactory.Static(StaticHoverTip.X)`，状态使用 `HoverTipFactory.FromPower<T>()`，自定义提示使用 `HoverTipFactory.Static(ModHoverTips.X)`。
- 关键词写入 `CanonicalKeywords`，自定义动态变量写入 `CanonicalVars`；卡牌/遗物/药水的自动描述在同步时保留占位符与富文本标记。
- 卡面描述区域会自动缩放字号，确保文字完整显示；描述整体上下、左右居中。

## 源码区

- 创作台导航第一项「源码区」整合了原独立源码区面板，位于「概览」上方；文件树、只读预览、类/信号/资源搜索、换目录和清除都在这里完成。
- **新增或指定 mod 工程前必须先挂载源码区**（包含 `project.godot` 的原游戏目录）；未挂载时引导页只显示源码区选择，服务端 `set-project` 也会拒绝。
- 源码区始终只读，不复制、不修改原游戏工程；路径保存在 `$DSH_HOME/source-area.json`。
- 原独立源码区插件已从 profile 移除；源码区完全由创作台管理，代理不再获得全局 `source_area` 工具，避免其他项目误用源码。
- 卡框素材和知识库已内置到插件包（`assets/frames/`、`knowledge/`），移植插件后不依赖源码区或网站。

## 设计文档

- 工程文档列表来自 `.md / .markdown / .txt / .docx / .pdf`；也支持在「外部文档」输入绝对路径或 `~/...`，吸收外部 Markdown/文本，或把外部 DOCX/PDF 登记为来源引用。
- Markdown/文本可直接「吸收」为新设计文档，或「追加到当前」文档；DOCX/PDF 登记为来源引用并保留路径/大小。
- 设计文档支持类型、版本、状态（草稿/待审/已定稿）、Markdown 正文、审查/验收要点。
- 文档随草稿保存到 `$DSH_HOME/mod-studio/drafts/<工程哈希>.json`，并在浏览器 localStorage 保留镜像。

## 知识库

- 来源：杀戮尖塔 2 Mod 制作教程 RitsuLib 章节 <https://tutorials.sts2modding.com/docs/04-ritsulib/>（CC BY-NC-SA 4.0）。
- 已按主题整理为 `knowledge/` 下的多份文档：入门、内容制作、玩法系统、模组工具、**代码生成规范（生成器契约）**、卡牌描述规范、遗物字段与文案、变量与富文本描述；BaseLib 专题页已移除（BaseLib 代码生成仍保留以兼容使用 BaseLib 的工程）。
- 「代码生成规范」逐条记录 RitsuLib 的抽象成员契约（角色基类、三类池必填成员、`LocalStartingDeck` 初始卡组、关键词/变量命名空间），生成器以该文为准，避免生成无法编译的重写成员。
- 页面内支持标题、列表、代码块、表格、引用和链接渲染。

## 快速操作

- **补全本地化**：只写 `<modid>/localization/zhs/*.json`，不写代码；结果写入控制台。
- **一键翻译 zhs → en**：写入 `localization/en`，翻译/跳过/失败数量写入控制台。
- **创建 Enum**：弹出字段编辑窗口，可增删字段名和对应值，生成 `Scripts/Enums/<Name>.cs`。

## 草稿与同步

- 草稿保存在 `$DSH_HOME/mod-studio/drafts/<工程哈希>.json`，编辑后约 1 秒自动保存。
- 「同步到代码」是唯一的批量代码写入入口，点击后需要二次确认。
- 生成路径：`Scripts/{Characters,Cards,Powers,Relics,Potions,Events,Enchantments,Keywords,DynamicVars,HoverTips,Enums}/`；本地化写入 `<modid>/localization/zhs/{cards,powers,relics,potions,events,enchantments,card_keywords,static_hover_tips}.json`。
- `.modstudio/manifest.json` 记录插件拥有的文件与本地化键：未改动的生成文件可更新/删除；手动改过（哈希不一致）会跳过并报告 `user-edited`；同名用户类会报告 `class-already-exists`。
- 本地化只增删自己生成的键，保留手写键。

## 生成代码说明

生成的是**可编译的骨架**：

- 攻击牌：`DamageVar` + `DamageCmd.Attack`（多段 `.WithHitCount(n)`，全体 `.TargetingAllOpponents`）。
- 格挡：`BlockVar` + `CreatureCmd.GainBlock`。
- 抽牌/能量：`CardsVar` + `CardPileCmd.Draw`、`EnergyVar` + `PlayerCmd.GainEnergy`。
- 状态：`PowerVar<T>` + `PowerCmd.Apply<T>`；升级写 `UpgradeValueBy`。
- 遗物：`CanonicalVars` + `AfterPlayerTurnStart` / `AfterCombatVictory` / `AfterObtained` 骨架。
- 药水/附魔：RitsuLib 生成最小骨架；BaseLib 下药水/附魔仍标注 `base-*-manual`（只写草稿与本地化）。事件在 BaseLib 下生成 `CustomEventModel` 骨架。
- 角色：RitsuLib 用 `Ironclad` 占位资源；BaseLib 在三个池都存在时生成 `PlaceholderCharacterModel`。
- 生成后请在 Rider/VS Code 编译；游戏处于抢先体验，API 可能变化。

## 1.0.3 修复与兼容说明

- 工程请求串行处理，草稿保存绑定工程路径；切换工程前等待保存，旧请求不得写入新工程。
- 同步写入与清理预先检查路径、目录链接和 JSON；游戏源码目录不得用作可写 mod 工程。
- 所有权清单升级为 v2，本地化逐键记录内容哈希；用户改过的代码和词条保留并报告冲突。
- 旧版清单只有词条键名，无法证明当前文本是否经过手改，因此保守报告 `legacy-localization-ownership`，不自动覆盖或删除这些词条。
- 修复任意 Power 的动态变量索引、零基础伤害/格挡升级、同名悬浮提示字段引用。
- 改名或生成目标存在冲突时，延期清理旧生成文件和旧本地化键，保留原产物。
- 同步先持久化恢复日志，每个文件采用临时文件原子替换；中断后根据写入前后哈希恢复所有权。人工修改仍报告冲突，旧日志不得覆盖更新的清单。
- 重新扫描一次性发布工程元数据、代码索引、内容库与清单；保留未保存草稿。切换工程清空上次同步报告。
- 同步支持中断恢复，但不是跨文件回滚事务；外部编辑与同步同时发生仍需检查冲突报告。代码生成继续属于骨架生成，不替代游戏内编译和运行验证。

## 1.0.4 修复

- 起始卡组只扫描 `StartingDeck` / `StartingRelics` 初始化器，保留重复卡牌与遗物数量；角色页以 `卡名 ×数量` 显示。
- 扫描已有卡牌的 `RegisterCharacterStarterCard` 属性和数量；卡牌预设新增「起始数量」，同步时写入对应数量。
- 禁用角色时，起始卡/遗物不再生成指向该角色的注册属性；禁用角色也不再写角色本地化。
- 手动填写自动生成卡池名时保留生成池；RitsuLib 自动池名和显式池名都能正确复用。
- BaseLib 角色卡池为空时回退到工程已有卡池，角色与卡牌不再注册到不同池；角色的遗物池/药水池字段现在真正生效。
- 「无目标」/「指定位置（无生物）」目标不再把攻击错误地打向自己，也不再生成空目标引用；不兼容的状态目标会被拦下并给 TODO。
- 状态目标选项按卡牌目标动态限制；重复状态行会合并数量，生成单一 `PowerVar`。
- 切换卡牌类型为能力/状态/诅咒/任务时，自动给出合理默认目标。

## 1.0.5 事件预设

- 事件预设新增名称、章节、事件故事、背景图、背景场景和布局场景字段。
- 事件可以有任意阶段；每个阶段有独立页面 ID、页面文本、阶段背景图和背景场景。
- 每个阶段有任意数量选项；每个选项包含选项键、标题、结果文本，以及结束事件或跳转到其他页面 ID 的目标。
- 同步生成完整 `events.json` 页面/选项键，以及 `GenerateInitialOptions`、`Open<Page>`、`SetEventState`、`SetEventFinished` 和选项 `Task` 方法。
- 阶段背景图通过生成的 `SetEventState` 覆写 `Portrait` 纹理；背景场景与布局场景写入 `EventAssetProfile`，跨阶段场景切换需要自定义布局场景。
- 已支持导入现有事件的背景、阶段和选项键；选项目标会从生成的 `Open<Page>()` 调用中解析。

## 1.0.6 事件补丁

- 修复生成事件在无阶段背景图时引用未声明 _currentPage 的问题；页面字段现在始终生成。
- 事件背景解析不再被通用装饰器覆盖；导入事件可以读到 InitialPortraitPath。
- 阶段背景图通过 SetEventState 切换 Portrait 纹理；无图事件只生成页面/选项代码。

## 1.0.7 BaseLib 事件

- BaseLib 工程的事件预设现在生成 CustomEventModel、Acts、Option(...)、PageDescription(...) 和多阶段选项方法，不再跳过事件代码。
- RitsuLib 事件继续生成 ModEventTemplate / InitialOptionKey / ModOptionKey / SetEventState。
- 两种库共用同一套事件页面/选项本地化键。

## 1.0.9 本地化修复

- BaseLib 本地化键改用命名空间第一段（例如 LEIHENG-TEST_CARD），不再误用 modId；保留旧 modId 键作为读取回退。
- 卡牌/遗物在自动模式下重新生成描述，避免字段改动后写入旧描述；效果无法推导时保留原文本。
- 遗物兼容旧的 cards 字段，正确生成抽牌描述；空风味文本不再写空键。
- 状态预设新增 .remoteDescription 字段与本地化键。
- 事件初始页没有单独文本时回退到事件故事，.pages.START.description 不再为空。
- 补充卡牌目标/状态目标的自动描述，减少错误的目标文案。

## 1.0.10 事件页面补全

- 事件默认包含 INITIAL 初始页和 END 结束页；旧事件会自动补结束页。
- 结束阶段没有选项，不能添加选项，也不会生成 OpenEND。
- 修复「添加选项」按钮只尝试更新现有行、不追加新行的问题。
- 选择结束阶段生成 SetEventFinished(...)，使用结束阶段页面文本。
- 初始页改为教程约定的 INITIAL，选项本地化同时写 RitsuLib 单键 .options.<OPTION> 与 BaseLib .title/.description。
- 导入事件会识别无选项结束页和 SetEventFinished 目标。

## 1.0.11 基础库与外部依赖

- 概览页新增基础库选择：无（纯原版）、BaseLib、RitsuLib；默认自动检测，手动选择持久化并按所选规则生成。
- BaseLib 使用命名空间键与 Custom*Model；RitsuLib 使用 MOD_CATEGORY_CLASS 键与 Mod*Template；无基础库时停止生成框架代码，只保留草稿和类名键本地化。
- 概览页可添加/删除外部库依赖，写入 Mod 清单 dependencies，保留已有 BaseLib/RitsuLib 依赖和版本字段。
- 外部库只作为依赖展示和写入，创作台不生成它们的代码。
- 选择的基础库尚未出现在清单依赖时，概览页会提示。

## 1.0.12 代码分类与界面整理

- 移除概览中的 RitsuLib 入口检测残余，入口信息改为通用的 `[ModInitializer]` 检测。
- 代码结构与概览的代码类分类固定包含 Manager、单例、事件管理器、卡牌基类、各类池和 Other，即使工程中数量为 0 也显示。
- Manager 按类名识别，事件管理器按事件/钩子类名识别，单例按 `SingletonModel` / `RunModel` 等基类识别；代码页选择具体分类时不再被「只看关键结构」过滤。
- 概览新增「管理器 / 单例 / 事件管理器」总数。
- 提高概览字号并收窄字号范围：正文、提示、标签、统计卡、键值行统一加大，标题与小字差距不再过大。
- 工程设置卡继续显示基础库检测/手动选择、外部依赖与纯原版提示。

## 1.0.13 控制台与 Enum 窗口

- 新增「控制台」子页，记录创作台操作的成功/失败、时间、操作类型和结果详情。
- 补全本地化、翻译本地化、同步、工程设置、打开工程、创建 Enum 等操作都会写入控制台。
- 补全本地化显示写入文件数量与文件列表；翻译显示翻译/跳过/失败数量与文件列表。
- 控制台支持按全部/成功/失败筛选和清空，日志保存在浏览器本地存储中。
- 创建 Enum 改为预设式弹窗：可编辑 Enum 类名，增删字段名和对应值；值支持整数、十六进制或留空自动编号。
- 移除「创建事件管理器」快速操作及其后台动作；事件内容请使用事件预设。

## 1.0.14 卡牌与遗物池分类

- 卡牌库扫描当前 Mod 的全部卡牌，包括创作台生成并已同步的卡牌。
- 卡牌从 `[Pool(typeof(...))]` / `[RegisterCard(typeof(...))]` 读取池类，并沿基类继承解析。
- 卡牌库按池类型分组：
  - 角色卡池
  - 无色卡池
  - 衍生 / Token 卡池
  - 其他自定义卡池
- 新增池类型汇总按钮、池类型筛选和具体池类筛选；卡牌详情显示池类。
- 遗物库同样扫描全部遗物并按角色遗物池、共享遗物池、事件 / 先古遗物池和其他池分类。
- 没有显式池的卡牌/遗物会归入工程默认池或未分类，不会静默丢失。

## 1.0.15 Agent API、设计解析与语义代码管线

- 新增 `mod_studio` Agent 工具：`status / open / docs / parse / import / preview / sync / localize / drafts / knowledge`。
  - `import` 默认只解析；`write=true` 才保存草稿。
  - `sync` 默认 dry-run；`write=true` 才写 C# 与本地化。
  - 与浏览器面板共用 Host store、所有权清单和冲突检查。
- 新增 `mod-studio` CLI（`bin/mod-studio.mjs`）：
  - `open`、`status`、`docs`、`parse`、`import --write`、`preview`、`sync --write`、`localize`；
  - 支持 `--json`、`--project`、`--source`、`--kinds`；
  - 详见 `docs/AGENT-API.md`。
- 设计文档页新增「解析为预设」：
  - 支持类别标题 + 字段列表、标题 + 表格、紧凑列表；
  - 生成可复核候选，显示类型、类名、置信度、效果摘要和 warning；
  - 可勾选导入、预览生成管线和诊断；
  - 解析规则与限制见 `docs/DESIGN-PIPELINE.md`。
- 设计解析覆盖卡牌、遗物、状态、药水、事件、附魔、角色；中文名称没有英文类名时会生成占位类名并提示人工修正。
- 新增语义效果 AST 与生成管线：
  - 支持 `damage / block / draw / energy / stars / power / heal / maxhp / gold / losehp / forge / summon`；
  - 解析中文/英文效果句，卡牌/遗物/药水预设可编辑高级「语义效果」；
  - 生成器按目标与上下文降级为 `DamageCmd`、`CreatureCmd`、`PlayerCmd`、`PowerCmd`、`ForgeCmd`、`OstyCmd` 等命令；
  - 当前上下文无法安全生成时输出 TODO 与 diagnostic，不伪造逻辑。
- 药水生成从纯 TODO 升级为可执行骨架：抽牌、能量、治疗、伤害、格挡、状态、最大生命、金币、铸造、召唤等。
- 遗物支持多效果；需要 `PlayerChoiceContext` 的效果只在回合开始时机生成，其他时机报告 diagnostic。
- 同步报告、预览和 Agent 工具都会返回生成诊断；冲突处理与用户手改保护保持不变。
- 设计文档导入的类名冲突现在会跳过，不会静默追加后缀覆盖或复制同名内容。
- 新增 `docs/AGENT-API.md`、`docs/DESIGN-PIPELINE.md`。

## 1.0.16 设计解析目标修正

- 群体卡牌写作「对所有敌人造成伤害并施加状态」时，状态效果会跟随卡牌目标，不再只命中单个目标。
- 补全「所有友方单位 / 一名友方单位 / 任意友方单位」等目标别名。

## 1.0.17 新建 Godot 4.5.1 Mono 工程

- 新增「新建 Godot 工程」向导，可从欢迎页或工程页顶部按钮打开。
- 向导字段：显示名称、Mod ID、根命名空间、文件夹名、作者、版本、父目录、游戏安装目录、基础库（无 / BaseLib）、.sln、.gitignore。
- 自动检测 Steam / 常见 SteamLibrary 目录中的 `Slay the Spire 2` 安装（要求存在 `data_sts2_windows_x86_64/sts2.dll`）。
- 生成：
  - `project.godot`：Godot 4.5、C#、Mobile 渲染；
  - `<ModId>.csproj`：`Godot.NET.Sdk/4.5.1`、`net9.0`、游戏 DLL 引用、BaseLib 包、构建后复制；
  - `<ModId>.sln`、`.gitignore`、`icon.svg`、`README.md`；
  - `<ModId>.json` Mod 清单；
  - `MainFile.cs` 入口类（位于工程根目录，与 `LeiHengModInitializer.cs` 等实际工程一致）；
  - `localization/zhs` 与 `images` 目录。
- 目标目录必须不存在或为空；不会覆盖已有工程。
- 创建后自动在创作台打开；无法打开时保留已创建目录并提示。
- Agent 工具新增 `defaults`、`create`；CLI 新增 `defaults`、`new`：
  ```bash
  mod-studio defaults
  mod-studio new --parent "C:\Projects" --mod-id MyMod --name "My Mod" --library base
  ```
- 当前 Godot 版本固定为 **4.5.1 Mono**。

## 1.0.18 新建工程编译修正

- 新建工程的 `MainFile.cs` 使用完整限定名 `MegaCrit.Sts2.Core.Logging.Logger`，避免与 `Godot.Logger` 产生 CS0104 歧义。
- 新建工程同时生成空的 `cards.json`、`relics.json`、`powers.json`、`characters.json`、`potions.json`、`events.json`、`enchantments.json`，让 ModAnalyzers 的本地化检查通过，构建警告为 0。
- 已用 `dotnet build` 实际验证生成工程可编译。

## 1.0.19 RitsuLib 与游戏版本选择

- 新建工程的基础库增加 **RitsuLib**：
  - BaseLib：读取 Workshop `3737335127/BaseLib` 的 `BaseLib.dll`、`BaseLibCompatibilityHelper.dll`；
  - RitsuLib：读取 Workshop `3747602295` 的 `compat/<版本>/` 与 `shared/` 引用；
  - 无：只引用游戏 DLL。
- 新建向导增加「目标游戏版本」：
  - 从当前安装的 `release_info.json`、Steam ACF 的 `BetaKey`、RitsuLib `compat` 目录动态获取；
  - 显示正式版、测试版、过往版本，以及当前已安装版本；
  - 只有 RitsuLib 工程可以选择版本；
  - BaseLib 固定为当前测试版；
  - 纯原版不锁定框架兼容目标。
- BaseLib 工程不再使用旧 NuGet 包，改为直接引用用户安装的 Workshop BaseLib DLL。
- RitsuLib 工程直接引用所选 `compat/<版本>/STS2-RitsuLib*.dll` 与 `shared/` 下的共享程序集。
- Mod 清单会写入对应依赖与目标 `min_game_version`；`.csproj` 写入 `Sts2GameVersion`。
- 已实际编译验证：
  - BaseLib 工程 0 warning / 0 error；
  - RitsuLib 0.113.0 工程 0 warning / 0 error。
- Agent 工具与 CLI 新增 `gameVersion` / `--game-version`，基础库支持 `ritsu`。

## 1.0.22 概念设计参考

- 新增「概念设计参考」：把自由格式的概念设计文档解析为**项目专属、仅供参考**的设计参考。
  - 支持 `.docx`（直接解析正文与表格）、`.md`、`.markdown`、`.txt`；PDF 需先转换。
  - 支持工程内文档、任意绝对路径或粘贴文本。
- 解析内容：
  - 设计理念：有「设计理念 / 核心体验 / 设计原则 / 非目标」章节时按原文提取；没有时由体系、资源、词条结构推断，并标注 `derived`。
  - 体系支柱：识别「第 N 体系机制：…」，并为每条支柱保留原文行号证据。
  - 核心循环、资源层、机制词条、设计原则、待定方向。
  - 不替作者补造非目标，不把推断写成硬性要求。
- 参考语义固定为 `authority: advisory`、`binding: false`、`mutable: true`：
  - 不参与 Sync 的冲突检查与诊断，不会阻止任何生成或写入；
  - 实现偏离概念设计时只需说明，不需要强制对齐；
  - 文档修改后点「从来源刷新」生成新修订（revision +1），保留最近 20 次摘要历史。
- 存储：`$DSH_HOME/mod-studio/concepts/<project-hash>.json`，按工程隔离；切换工程自动加载。
- 来源变化检测：记录文件大小与修改时间，页面提示「来源已变化」；来源缺失时保留已存参考。
- Agent 工具新增 `concept`、`concept-import`（`write=true` 才保存）；CLI 新增 `concept`、`concept-import --write`。
- 详见 `docs/CONCEPT-REFERENCE.md`。

## 1.0.23 角色预设、逐条生成与依赖写入

- **依赖清单自动写入**：
  - 新建工程的基础库（BaseLib / RitsuLib）会写入 mod 清单 `dependencies`；
  - 新建向导新增「附加依赖库 ID」，创建时一并写入；
  - 在概览页切换基础库或增删外部依赖后，清单 `dependencies` 立即同步，不再只保存到创作台设置。
- **角色预设可保存、可多条**：
  - 角色页改为「保存预设」流程：编辑表单后点「保存预设」才加入「已保存的角色预设」列表，可以继续新建其他角色预设；
  - 已保存预设显示名称、类名、HP、卡池等基本信息，可载入继续编辑或删除；
  - 旧版单角色草稿会自动迁移为一条已保存预设。
- **所有预设支持逐条生成**：
  - 角色、卡牌、状态、遗物、药水、事件、附魔的详情/列表右侧新增「生成」按钮；
  - 点击后先保存当前草稿，再生成该预设对应的 C# 与本地化，并显示生成文件数；
  - 仍复用所有权清单与冲突保护，不会覆盖用户手改文件。
- **起始卡绑定角色**：起始卡记录 `starterFor`，只有当前角色匹配时才进入该角色的初始卡组，多角色预设不会互相串卡。
- 新增角色仍默认加入标准打击/防御各 4 张起手（1.0.23 早前改动）。

## 1.0.25 从设计生成预设、依赖清单跟随、入口类归位

- **从设计生成预设**：角色/卡牌/状态/遗物/药水/事件/附魔七个预设页都新增「从设计生成」按钮。
  - 选择工程内的一份设计文档并解析，按该内容类型列出候选；支持逐条勾选后一次性导入。
  - **词条不足时明确拦截**：缺少必填词条（角色：最大生命、初始金币；卡牌：费用、类型；遗物/药水：稀有度、效果；状态/事件/附魔：描述）
    时，候选标记为「条件不足」并逐条列出缺失词条与填写示例，且不可勾选导入。
  - **重名自动避让**：候选类名与已有预设或工程内已有类冲突时，提示「名称已被占用」，并按 Card → Card1 → Card2…
    的规则给出建议名称；可勾选「使用建议名称」后直接生成，也可取消勾选放弃该条。
  - 服务端解析结果统一带 missing（缺失词条）、eady（是否可生成）、duplicate/suggestion（重名与建议名）。
- **依赖清单跟随选择**：概述里切换基础库或增删依赖会立即写入 {modid}.json；切换时移除其它框架条目
  （不再出现 BaseLib 与 STS2-RitsuLib 同时存在），并记住框架的 min_version（切走再切回不会降版本）。
- **入口类归位**：新建工程的在入口类从 Script/MainFile.cs 移到工程根目录 MainFile.cs，命名空间去掉 .Script。
- 界面：预设页新增按钮置于各自操作行内（自动换行）；「从设计生成」弹窗支持文档选择、候选列表滚动与逐条状态着色。

## 1.0.24 删除角色、编译测试、池子管理与终端控制台

- **删除角色（级联）**：删除按钮位于**工程角色卡片**上（作用于工程里的角色类，而不是预设）。
  点击后二次确认，弹窗明确提示「删除角色可能会导致整个工程发生不可逆的重大改变。」，并列出会连带删除的范围。
  - 一并删除：**该角色类**、`<角色>CardPool` / `<角色>RelicPool` / `<角色>PotionPool` 三个池类、
    这三个池里的卡牌/遗物/药水预设与生成文件、指向该角色的初始卡组条目、对应本地化键；
  - **工程本身不受影响**：其它角色、其它池、手写文件都保留；
  - 实现方式：先改草稿再走同步，因此**只 retired 创作台拥有的文件**——手改过的文件保留并报冲突；
  - 手写文件里仍引用该角色/池的地方不会被改写，删除结果会在角色页与控制台列出这些文件与行号。
  - 修复（同版本补丁）：删除接口之前返回的载荷缺少工程快照，界面会误判为「工程已卸载」而退回引导页；
    现在删除后仍停留在原工程。
- **概览新增「编译测试」**：用 `dotnet build -t:Compile` 编译整个工程（只编译，不执行 PostBuild 拷贝，
  不会写入游戏 mods 目录），把文件、行号、错误码与原因写入控制台；控制台里绿/红分行显示。
- **控制台改为终端文本界面**：深色终端外观、`PS mod-studio >` 提示行、等宽字体、
  每行 `>`/`!!` 前缀、时间与动作着色，错误行整行高亮。
- **池子管理（卡牌库 / 遗物库 / 药水库）**：三个库新增「池子」子页。
  - 列出**原版池 + mod 池**：原版池从已挂载源码区读取（`src/Core/Models/{CardPools,RelicPools,PotionPools}`），
    标记为「原版」且**不可删除**；mod 池位于 `Scripts/Pools/`，可新增、可删除。
  - 仍被预设引用的池会拒绝删除，并提示先移出。
- **批量编辑**：同一子页提供多选（全选/取消）、批量移动到指定池、批量移出池、批量删除，
  改动只写草稿，确认后由「同步到代码」落盘。

## 1.0.23 角色池自动派生与初始卡组（已并入 v1.0.24 发布）
- **池类名由角色类名派生**：`<角色>CardPool` / `<角色>RelicPool` / `<角色>PotionPool`；
  三个池类随角色一起生成，并在生成角色类时直接挂到 `ModCharacterTemplate<...>` 的三个类型参数上，
  不再需要手填池名。改名角色时，未被手改过的池字段会跟着改名。
- **三类池按各自契约生成**：
  - 卡池 `TypeListCardPoolModel` 重写 `Title`、`EnergyColorName`、`DeckEntryCardColor`、`IsColorless`（+ `EnergyOutlineColor`）；
  - 遗物池 `TypeListRelicPoolModel`、药水池 `TypeListPotionPoolModel` 只重写必需的 `EnergyColorName`，
    不再沿用 BaseLib 的 `LabOutlineColor` 之类成员（RitsuLib 上不存在，会编译失败）。
- **初始卡组字段**：角色类生成 `protected override IEnumerable<CardModel> LocalStartingDeck => [...]`，
  每条都是模型工厂产出的真实实例；标准开局为 `ModelDb.Card<Strike>()` ×4 + `ModelDb.Card<Defend>()` ×4。
- **起始卡归入角色卡池**：打击/防御生成到 `Scripts/Cards/`，并以 `[RegisterCard(typeof(<角色>CardPool))]`
  注册进角色卡池；RitsuLib 工程不再叠加 `[RegisterCharacterStarterCard]`（否则初始卡组会翻倍），
  该属性仅保留给 BaseLib 工程。
- **知识库新增「代码生成规范」**：把上述契约（含抽象成员清单、legacy API 提示、生成后自检清单）写成
  `knowledge/code-generation.md`，生成器以此为准，便于作者核对生成结果。
- **角色页布局修复**：预设编辑面板出现时不再压缩角色卡（滚动页内的面板保持自然高度，
  角色卡最小高度锁定），避免头像与文字错位。

## 本地插件更新（每次改动必做）

创作台在 profile 里是**按 tarball 安装**的：`$DSH_HOME/profiles/<profile>/package.json` 里写的是
`"dsh-mod-studio": "file:<workspace>/dist/dsh-mod-studio-<版本>.tgz"`。
因此只把文件复制进 `node_modules/dsh-mod-studio` 不会改变插件版本，下次 `pnpm install` 还会被 tarball 覆盖。

每次改完代码都要先更新本地插件，再决定是否上传：

```bash
node tools/deploy-local.mjs --install
```

- 打包当前仓库到 `dist/dsh-mod-studio-<package.json 版本>.tgz`；
- 把 profile 的依赖指向新 tarball 并安装；
- 结束时校验 profile 内的版本与仓库一致，不一致会报错。

在 DSH 内的等价做法是 `plugin_manager install_bundle target=file:<tgz 绝对路径>`。
装好后：**界面改动刷新创作台页面即可，Host 侧改动（index.js）需要重启 DSH**。

## 验证

```bash
node tools/mod-studio.test.mjs
node tools/mod-studio.v3.test.mjs
node tools/mod-studio.scaffold.test.mjs
node tools/mod-studio.design.test.mjs
node tools/mod-studio.cli.test.mjs
node tools/mod-studio.client.test.mjs
node tools/mod-studio.localization.test.mjs
node tools/mod-studio.sync-safety.test.mjs
node tools/mod-studio.host-regressions.test.mjs
node tools/mod-studio.client-races.test.mjs
node tools/mod-studio.compat.test.mjs
node tools/mod-studio.concept.test.mjs
node tools/mod-studio.character-defaults.test.mjs
node tools/mod-studio.presets.test.mjs
```

以上测试使用独立临时工程。`tools/mod-studio.leiheng.test.mjs` 是依赖本机 LeiHeng 工程路径的可选集成测试，不属于通用验证清单。

### 生成物编译校验（可选，但最能兜住契约漂移）

文本断言看不出「重载改签名」「抽象成员没实现」「特性只能标在类上」这类问题，只有真编译能。设置两个路径后可用真实程序集验证全部生成内容：

```bash
MOD_STUDIO_STS2_DATA="<游戏>/data_sts2_windows_x86_64" \
MOD_STUDIO_RITSU="<创意工坊>/2868840/<RitsuLib>" \
node tools/mod-studio.gen-compile.mjs
```

未设置环境变量时脚本输出 SKIP，不参与通用验证。

覆盖：RitsuLib fixture 全流程、BaseLib 工程解析与生成、关键词/动态变量库、关键词位置与升级差异、项目图片读取、本地化键、快速操作、客户端工厂/双语键/依赖检查。

## 限制

- 只扫描 C#；不解析 GDScript / tscn 资源。
- 不生成图片/PCK；只写代码与本地化。
- 代码结构使用正则扫描，不做 Roslyn 语义分析。
- 卡牌/遗物描述生成是模板化的，复杂条件、动态公式仍需手写；创作台只生成自定义关键词/动态变量的**定义类**，实际战斗逻辑仍要在卡牌/状态里实现。
- 设计解析是**结构化解析**，不是通用自然语言理解：只识别文档列出的字段、表格、紧凑行和效果句式；无法识别的正文保留并给出 warning。
- 设计文档中的 DOCX/PDF 不会被自动解析为预设；需要先吸收为 Markdown 或粘贴正文。概念设计参考可以直接解析 DOCX，但不解析 PDF。
- 语义管线只生成已列出的动作；事件选项效果目前只保存/提示，不生成战斗命令。
- Agent 工具和 CLI 的 `import`、`sync` 默认仅解析或预览；写入必须显式 `write=true` / `--write`，且同步仍受所有权清单约束。`create`、`open`、`localize` 按各自操作创建工程、保存选择或补全本地化。
- 关键词位置默认取游戏源码 `CardKeywordOrder`：虚无在描述上方，消耗在描述下方；如需改位置，请使用自定义关键词预设的 `before/after`。
- 自定义关键词目前生成新的持有类；要往已有 `xxxKeyword` 类里追加字段，需要手动合并（同名类会被 `class-already-exists` 跳过）。
- 富文本解析覆盖常见变量与 `IfUpgraded`/`InCombat`/`choose`，无法静态求值的运行时变量会保留变量名。
- BaseLib 的药水/附魔代码骨架尚未实现；BaseLib 事件已生成 `CustomEventModel` + `Option`/`PageDescription` 骨架。
- 一个工程只管理一个角色；多角色需要后续扩展。

## 素材与许可

- 导航/状态图标来自 [Lucide](https://lucide.dev/)（ISC）。
- 卡框预览 PNG 已内置在插件 `assets/frames/` 中，版权归 Mega Crit，仅用于本地预览；插件移植后无需源码区也能显示。
- 知识库文本整理自教程站点（CC BY-NC-SA 4.0），仅用于个人非商业 mod 开发参考。
- 详见 [NOTICE.md](NOTICE.md)。






















