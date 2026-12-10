# RitsuLib 总览

来源：杀戮尖塔 2 Mod 制作教程 RitsuLib 章节 <https://tutorials.sts2modding.com/docs/04-ritsulib/>（CC BY-NC-SA 4.0），以及 <https://github.com/BAKAOLC/STS2-RitsuLib>。本文是创作台内置索引与要点整理，完整代码请继续看同目录的专题页。

## 这套知识库怎么用

| 页面 | 用途 |
| --- | --- |
| [RitsuLib 入门](ritsulib-start.md) | 依赖、入口、注册、ID 与本地化、动态变量、从 BaseLib 迁移 |
| [内容制作](ritsulib-content.md) | 卡牌、遗物、能力、药水、事件、附魔、角色、卡池、球、先古、时间线、音频、怪物、单例、组件、计算变量 |
| [玩法系统](ritsulib-systems.md) | 血条、手牌、牌堆、顶栏、通知、奖励、目标、右键、次要资源、联机 |
| [模组工具](ritsulib-tools.md) | 数据保存、生命周期、补丁、更新检查、热键、内容注册、节点附加、遥测、联动 |
| [卡牌描述规范](card-text.md) / [遗物描述与字段](relic-text.md) | 生成符合原版与通用 mod 风格的本地化文本 |

## 一分钟理解 RitsuLib

RitsuLib 是统一注册新内容的框架库：

- 通过 `[RegisterCard]`、`[RegisterRelic]`、`[RegisterPower]`、`[RegisterPotion]`、`[RegisterCharacter]` 等注解声明内容；
- 在 `Entry.Init()` 中调用 `ModTypeDiscoveryHub.RegisterModAssembly(ModId, assembly)` 后，注解才会被扫描；
- 也可以用 `RitsuLibFramework.CreateContentPack(ModId).Card<...>().Apply()` 显式注册；
- 内容继承 `ModCardTemplate`、`ModRelicTemplate`、`ModPowerTemplate`、`ModPotionTemplate`、`ModEventTemplate`、`ModEnchantmentTemplate`、`ModCharacterTemplate<...>` 等模板类；
- 资源放在 `<modid>/images/...`，本地化放在 `<modid>/localization/<lang>/<table>.json`；
- 内容 id 规则为 `{MODID}_{CATEGORY}_{CLASS_SNAKE}`，本地化键使用同一前缀。

## 最小入口

```csharp
using System.Reflection;
using MegaCrit.Sts2.Core.Modding;
using STS2RitsuLib;
using STS2RitsuLib.Interop;

namespace MyMod.Scripts;

[ModInitializer(nameof(Init))]
public class Entry
{
    public const string ModId = "mymod";

    public static void Init()
    {
        var assembly = Assembly.GetExecutingAssembly();
        RitsuLibFramework.EnsureGodotScriptsRegistered(assembly, RitsuLibFramework.CreateLogger(ModId));
        ModTypeDiscoveryHub.RegisterModAssembly(ModId, assembly);
    }
}
```

## 与创作台的关系

- 创作台生成的卡牌/遗物/状态/角色代码默认使用 RitsuLib 模板（工程检测到 RitsuLib 时）。
- 生成文件按内容类型写入 `Scripts/{Cards,Relics,Powers,Characters,Events,Keywords,DynamicVars,HoverTips}/`，本地化写入 `<modid>/localization/zhs/`。
- 卡牌描述生成使用 `{Damage:diff()}`、`{Block:diff()}`、`{Cards:diff()}`、`{Energy:energyIcons()}` 等动态变量；规范见 [卡牌描述规范](card-text.md)。
- 遗物预设的字段与触发时机见 [遗物描述与字段](relic-text.md)。

## 常用入口

- 总览：<https://tutorials.sts2modding.com/docs/04-ritsulib/>
- 添加卡牌：<https://tutorials.sts2modding.com/docs/04-ritsulib/04-01-add-card/>
- 添加遗物：<https://tutorials.sts2modding.com/docs/04-ritsulib/04-03-add-relic/>
- 添加能力：<https://tutorials.sts2modding.com/docs/04-ritsulib/04-05-add-power/>
- 添加人物：<https://tutorials.sts2modding.com/docs/04-ritsulib/04-14-add-new-character/>
- 内容注册：<https://tutorials.sts2modding.com/docs/04-ritsulib/04-27-content-registry/>

> 本文为整理与摘编；原文版权归教程作者所有，采用 CC BY-NC-SA 4.0。
