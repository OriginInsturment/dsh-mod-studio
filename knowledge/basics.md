# 杀戮尖塔 2 mod 基础

来源：<https://tutorials.sts2modding.com/>（Reme 等作者，支持版本 `public-beta`）。本页是制作台内置速查，细节以原站为准。

## 1. 环境

- 《杀戮尖塔 2》使用 **Godot 4.5.1 Mono** 开发，编辑器必须选 `.NET` 版本。
- 安装 **.NET 9 SDK**（`net9.0`）；Rider 最适合新手，VS Code 亦可。
- 反编译游戏源码：`gdsdecomp` 导出整个项目；只看 C# 用 ILSpy / dnSpy 打开 `data_sts2_windows_x86_64/sts2.dll`。
- 游戏代码主要在 `MegaCrit.Sts2.Core.Models`；本地化在 `localization/zhs/*.json`。

## 2. 一个 mod 的组成

```
MyMod/
├── project.godot
├── MyMod.csproj
├── MyMod.json              // mod 清单，必须
├── MyMod.sln
├── Scripts/
│   └── Entry.cs            // [ModInitializer]
└── MyMod/                  // 与 modid 同名的资源/本地化文件夹
    ├── images/
    └── localization/zhs/
        ├── cards.json
        ├── relics.json
        └── ...
```

构建产物放进游戏 `mods/MyMod/`：`MyMod.dll`、`MyMod.pck`、`MyMod.json`。没有代码可以不要 dll，没有素材可以不要 pck，json 必须有。

## 3. mod 清单 `{modid}.json`

```json
{
  "id": "MyMod",
  "name": "我的 Mod",
  "author": "作者名",
  "description": "Mod 描述",
  "version": "0.1.0",
  "min_game_version": "0.107.1",
  "has_pck": true,
  "has_dll": true,
  "dependencies": [
    { "id": "STS2-RitsuLib", "min_version": "0.2.27" }
  ],
  "affects_gameplay": true
}
```

- `id` 唯一，建议与项目名一致；所有版本字符串必须是 `X.X.X` 语义化版本。
- 资源/本地化目录用 `id` 命名，不是项目根目录。

## 4. `.csproj` 关键配置

```xml
<Project Sdk="Godot.NET.Sdk/4.5.1">
  <PropertyGroup>
    <TargetFramework>net9.0</TargetFramework>
    <LangVersion>13.0</LangVersion>
    <Nullable>enable</Nullable>
    <Sts2Dir>D:\Steam\steamapps\common\Slay the Spire 2</Sts2Dir>
    <Sts2DataDir>$(Sts2Dir)\data_sts2_windows_x86_64</Sts2DataDir>
  </PropertyGroup>
  <ItemGroup>
    <Reference Include="sts2">
      <HintPath>$(Sts2DataDir)\sts2.dll</HintPath>
      <Private>false</Private>
    </Reference>
    <Reference Include="0Harmony">
      <HintPath>$(Sts2DataDir)\0Harmony.dll</HintPath>
      <Private>false</Private>
    </Reference>
  </ItemGroup>
</Project>
```

项目名、`project.godot` 的 `config/name` 与 `project/assembly_name`、csproj 名、mod json 名与 `id` 建议统一。

## 5. 入口 `Entry.cs`

```csharp
using HarmonyLib;
using MegaCrit.Sts2.Core.Logging;
using MegaCrit.Sts2.Core.Modding;

namespace MyMod.Scripts;

[ModInitializer(nameof(Init))]
public class Entry
{
    public static void Init()
    {
        var harmony = new Harmony("your.name.mymod");
        harmony.PatchAll();
        ScriptManagerBridge.LookupScriptsInAssembly(typeof(Entry).Assembly);
        Log.Info("Mod initialized!");
    }
}
```

- `[ModInitializer]` 是必须的注册属性，参数是初始化方法名。
- 用 Harmony 打 patch；`harmony.PatchAll()` 扫描当前程序集的所有 patch。
- `ScriptManagerBridge.LookupScriptsInAssembly` 让 tscn 能加载自定义脚本。

## 6. 构建、打包、调试

- `dotnet build` 生成 dll；csproj 的 `AfterTargets="PostBuildEvent"` 可把 dll/json 自动复制到 `mods/<modid>/`。
- PCK：Godot 项目 → 导出 → 添加 Windows 预设 → 导出 `.pck`（一定要 pck），输出到 `mods/<modid>/<modid>.pck`。
- 命令行导出：`godot --headless --export-pack "Windows Desktop" "<mods>/<modid>/<modid>.pck"`。
- 游戏内 `~` 打开控制台；`help` / `help card`；`card TEST_CARD_TEST_CARD` 把卡加入手牌。
- 日志：控制台 `open logs` / `showlog`（BaseLib），或在 `launch_xxx.bat` 加 `--log` 后运行。
- 本地联机：`--fastmp=host` / `--fastmp=join --clientId=1001`。

## 7. 项目改名清单

`project.godot` 的 `config/name` 与 `project/assembly_name`、`.csproj` 文件名、`{modid}.json` 文件名与 `id`、`.sln` 与其中的 csproj 引用、旧 mod 的 `mods` 目录。

## 8. 常见坑

- 忘记 `namespace`、忘记 `[ModInitializer]`、忘记 `ScriptManagerBridge.LookupScriptsInAssembly`。
- DLL/PCK/JSON 没有放进 `mods/<modid>/`，或 `has_dll` / `has_pck` 与实际不符。
- 本地化 JSON 文件名/键名大小写不匹配；RitsuLib 的 ID 规则是 `{MODID}_{CATEGORY}_{CLASS_SNAKE}`。
- 游戏版本与 RitsuLib 版本不匹配；看 RitsuLib releases 的 `Compat` 版本。

## 9. 参考

- 教程首页：<https://tutorials.sts2modding.com/>
- 环境配置：<https://tutorials.sts2modding.com/docs/01-env-setup/>
- 安装/看源码/patch：<https://tutorials.sts2modding.com/docs/02-install-view-source-and-patch/>
- RitsuLib：<https://github.com/BAKAOLC/STS2-RitsuLib>
- RitsuLib 模板：<https://github.com/alkaid616/RitsuLibModTemplate>
- Godot C#：<https://docs.godotengine.org/zh-cn/4.x/tutorials/scripting/c_sharp/c_sharp_basics.html>
- Harmony：<https://harmony.pardeike.net/articles/intro.html>
