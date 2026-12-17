# 杀戮尖塔2创作台 / StS2 Creation Studio

在 DeepSeek Harness（DSH）或 Codex 里制作《杀戮尖塔 2》Mod：打开 Godot 4.5.1 Mono 工程，用可视化预设编辑卡牌、遗物、能力、药水、事件、附魔与角色，把设计文档解析成可复核的内容，**预览后才写入** C# 与本地化文件。

**[下载创作台 1.3.0](https://github.com/OriginInsturment/dsh-mod-studio/releases/tag/v1.3.0)** · [仓库内安装包](docs/installers/1.3.0/) · [双端更新记录](CHANGELOG-DUAL.md)

选择与宿主对应的一份安装包。升级前请保存表单，并备份工程和草稿。GitHub 自动生成的 Source code 压缩包用于查阅源码。

| 宿主 | 安装包 | 说明 |
| --- | --- | --- |
| DeepSeek Harness（DSH） | [dsh-mod-studio-1.3.0.tgz](https://github.com/OriginInsturment/dsh-mod-studio/releases/download/v1.3.0/dsh-mod-studio-1.3.0.tgz) | [原生版使用说明](adapters/dsh-native/docs/DETAIL.md) |
| Codex Desktop | [dsh-mod-studio-codex-1.3.0.zip](https://github.com/OriginInsturment/dsh-mod-studio/releases/download/v1.3.0/dsh-mod-studio-codex-1.3.0.zip) | [配置与安装](adapters/codex/release/README-zh.md) |

## 可选的 AI Bridge

只用单端创作台时无需安装桥接。双端协作请在同一条 [1.3.0 发布页](https://github.com/OriginInsturment/dsh-mod-studio/releases/tag/v1.3.0) 下载以下三个附件。使用普通版 DSH、Node.js 22.19 或更高版本和已配置的本机 Codex CLI。

1. ai-bridge-service-0.2.1.zip 解压到固定目录，启动 start.cmd。升级旧版请先处理未完成任务，停用旧 DSH 桥接服务。
2. Codex 加载 codex-ai-bridge-0.2.1.zip 中的市场，普通 DSH 安装 dsh-ai-bridge-0.2.1.tgz。
3. 重新加载插件，两端在「AI 协作」绑定同一已保存工程。请先用示例工程验证。不要让旧版同时写入同一工程。模型调用可能产生费用。

## 分支

- [main](https://github.com/OriginInsturment/dsh-mod-studio/tree/main) 保存创作台双端源码和正式安装包。维护分支 [codex](https://github.com/OriginInsturment/dsh-mod-studio/tree/codex) 和 [dsh](https://github.com/OriginInsturment/dsh-mod-studio/tree/dsh) 从同一版本开始，保留共用代码，适配入口分别在 [adapters/codex](adapters/codex/) 与 [adapters/dsh-native](adapters/dsh-native/)。
- [ai-bridge](https://github.com/OriginInsturment/dsh-mod-studio/tree/ai-bridge) 是独立的双向协作插件。创作台不依赖它。

## 1.3.0 · 机制管理、素材资源与多模型协作 · 2026-12-17

- 在「机制管理」按玩法组织文档、卡牌、状态和细则，查看生命周期、依赖和实现进度。工程结构支持查看完整源码，调整目录与命名空间前可核对引用和影响范围。
- 新增「素材资源」，支持卡面取景、卡框与立绘对照、特效序列帧、Spine 静态图集检查、音乐和音效用途管理。提示词可配参考图，第三方生图接口需单独配置并确认发送。
- 卡牌等内容页收起低频操作和待补全列表。侧栏底部工程操作独立占位。
- 跨端协作支持文档分配、卡牌分工、只读审查、任务看板、依赖关系和结果复核。可按全局、工程、本批或单项选择执行和复核模型、推理强度，保存常用模板。需要配套的 AI Bridge 0.2.1。

## 1.2.1 · 双端协作版 · 2026-12-16

- 工程结构按目录和命名空间浏览。待实现设计单列，新建机制提供类名、命名空间和目标文件预览。新增代码不加注释，保留原有注释。
- 快速与深度识别均可选按类别或按文档并行。按类别时各组会读取已确认全文。支持全文复核、按篇结果和失败重试。
- 两端统一「AI 解析」「AI 写入」入口，补齐规则核对、字段同步、联动预览和正式包校验。普通 DSH 的 AI 写入默认使用本端，可手动选本机 Codex CLI。
- 可选 AI Bridge 0.2.0 支持选区识别、卡牌分工、依赖确认和跨端复核。未保存草稿留在原端。先核对发送材料，再预览差异并确认写入。

## 1.2.0 · 双端设计识别与复核 · 2026-12-15

- DSH 在「设计文档 → 识别栏」默认使用 DSH 会话，也可切换到 Codex CLI。确认发送后按步骤创建独立会话、发送所选材料并回收结果。深度识别和多 AI 分工会使用多次模型请求。普通「交给 AI」仍只生成草稿。
- Codex 可使用后台 CLI 或聊天识别。按工程与 Mod ID 记住选择。聊天模式可复用此前完成的专用聊天，每轮仍需在面板放行。结果直接回到「提取复核」。
- 两端可选择快速、深度或多 AI 分工。复核时查看原文依据与终审差异，确认后才导入。支持单项、批量或按批次撤回导入。导入预设与写入工程代码分开确认。
- 后台 CLI 使用本机 Codex 配置的模型服务。确认前请核对服务和材料范围。更改本机配置可能使旧计划和断点失效，已完成的复核记录仍可查看。

后台 CLI 需要本机已登录的 Codex CLI 和可用的 gpt-* 模型。仅靠环境变量传入 API 密钥的配置可能无法使用。请在确认发送前核对模型服务，服务商可能保留材料或按量计费。

## 1.1.10 更新

1. 在卡牌库选中一张卡，在详情中编辑简体中文描述和动态变量。两列填写**升级前和升级后的最终值**，例如 7 和 10。创作台会换算成 +3，并在能安全定位时补充升级语句。计算结果随基数更新，复杂逻辑只读。
2. 详情卡图会一起预览文案和数值。顶部切换控制列表与详情的升级状态。已写入的卡在列表中仍显示磁盘版本，长描述根据卡框自动调整字号。
3. 手写卡点「预览本卡修改」查看差异，确认后才备份、更新对应的 C# 数值或现有 `zhs` 描述键。未写入时可「撤销修改」；写入后，本次面板会话中可「撤回上次写入」。文件已另行改变时不会覆盖。预设卡仍需保存本卡预设，再「预览并写入」。

例如把描述改成 `造成{Damage:diff()}点伤害。`，卡图会显示当前伤害值。改成 `造成10点伤害。` 则只是改了文字，实际伤害不会改变。没有动态数值的卡也可以单独修改已有描述。

## 1.1.9 更新

- 设计文档右侧按类别列出当前文档的名称，支持展开、收起和点击定位。写作或导入正文时在本地更新目录，不会自动发送给 AI。
- 点击「AI 提取」后在右栏确认发送。结果返回时自动打开本次物品预览；如果你已继续写作或切换文档，只提示完成。点击「确认写入内容页」才导入，不生成代码。

## 1.1.7 更新

- 在完成 1.1.6 的控制台、逻辑解析及结构图适配后，统一两端的业务规则、工程验收用例和打包入口，宿主通信和私有数据独立。
- 修复角色改名后只删预设可能误删旧代码、删除角色或卡牌时夹带其他未确认修改的问题。检测到未完成的同步或仍在使用的角色池时会阻止操作。
- 快速切页按顺序保存；保留历史 AI 结果，避免普通回复挤掉已生成的网络图。完整变更与输入基线见 [双端说明](CHANGELOG-DUAL.md)。

## 1.1.6 更新

- **AI 分析**：固定输入区尺寸，优化窄屏布局。切换到「控制台」可按级别、文件名和错误码筛选当前工程的操作与编译记录，输入 `help` 查看内置命令。
- **逻辑结构图**：改进中文分层、组件表格与调用链识别，长名称自动换行，跨层连线绕开卡片。旧参考在查看时按已保存的原文重绘，不修改原文件。

## 1.1.5 更新（1.1.4 修复补丁）

- **角色页**：新建预设在切换页面后多出一组重复的「载入 / 生成 / 删除预设」按钮；删除预设或角色后，切换页面再回来又出现。现在每个操作只出现一次，删除后刷新不再回来；删除角色时创作台生成的角色类与资源池文件先备份再删除，手写文件保留并列出。
- **设计页**：逻辑结构图拖动时整页黑屏；概念参考页空白过多；代码结构网络移除 Archify 依赖，改为自绘。
- 完整列表见 [CHANGELOG.md](CHANGELOG.md)。

## 1.1.4 更新

- **代码着色**：代码结构 →「文件」的只读查看支持 C# / JSON / XML 语法着色（关键字、类型、方法、字符串、数字、注释、特性、预处理指令），配色跟随 DSH 明暗主题；超大文件自动退回纯文本。
- **修复**：原生打包在复用旧原生包为基线时会重复打补丁、删掉引擎常量，导致产出的插件无法加载；源码区失效会让工作室整体不可用；Agent 工具的 `clear`、`git-status`、`commit-draft` 返回空结果或假成功；文件读取遇到并发改写会静默截断；不可读子目录会让整份文件列表失败；问题记录锁在崩溃后永久阻塞；刷新外部引用会覆盖期间输入；切换工程会覆盖目标工程记住的页面等。
- 完整列表与已知问题见 [CHANGELOG.md](CHANGELOG.md)。

## 功能

| 区域 | 能做什么 |
|---|---|
| 概览 | 工程清单、基础库（无 / BaseLib / RitsuLib）、依赖、扫描结果、待写入统计、上次同步；快速补全/翻译本地化、创建 Enum；角色背景图 |
| 设计文档 | 多份设计/合法性/基线文档；吸收 Markdown/文本/DOCX（PDF 只登记来源）；从文档解析出可复核的预设；机制解析与 C# 骨架 |
| 概念与逻辑参考 | 概念设计文档 → 设计理念/体系支柱/核心循环/词条；逻辑结构文档 → 自绘分层结构图、分层清单与调用列表；两类原文都可回看 |
| 内容库 | 角色、卡牌、状态（PowerModel）、遗物、药水、事件、附魔、先古、怪物、充能球、机制、词条；代码中已有内容 + 创作台预设合并显示 |
| 代码结构 | 机制/文件/正文三栏；**只读代码查看与语法着色**；数据流网络、结构分层网络（AI 生成后缓存）；流程图；扫描列表 |
| 同步 | 预览差异 → 确认写入；所有权清单保证只管理创作台生成的文件；冲突项跳过、手改文件不覆盖；条目黄点提示未写入 |
| 本地化 | `zhs` 为主语言；补全缺失键、按语言统计覆盖、在线翻译（显式确认后发送）；只写创作台管理的键 |
| 验证 | 真实 `dotnet build` 结果与诊断；版本适配（游戏 / 工程 / BaseLib / RitsuLib / compat）；依赖仓库标签检查 |
| AI 分析 | 记录实测问题、选择分析资料；在只读控制台查看操作记录、最近编译诊断和输出末尾 |
| 工程与发布 | 工程设置（基础库、依赖、编辑器）；本地 Git 状态、提交草稿、提交/标签；Steam 创意工坊 `item.vdf` 与 `steamcmd` 发布 |
| Agent | `mod_studio`（只读/预览）与 `mod_studio_write`（显式写入）两个工具，复用同一套宿主操作 |

面板里的「交给 AI」只把上下文放进新的对话草稿，由你在对话中确认发送；设计识别另有发送确认，确认后可自动执行多个阶段。

## 安装

Codex 用户请解压版本化 ZIP，按 [安装说明](adapters/codex/release/README-zh.md) 配置工作区和本地插件市场。以下步骤适用于 DSH。设计识别的 DSH 会话通道以普通版 DeepSeek Harness 0.3.0-rc.2 验证，旧版缺少接口时会提示不可用。

要求：DSH `>= 0.2.1`、Node `>= 22`。

1. 从 [Releases](https://github.com/OriginInsturment/dsh-mod-studio/releases/tag/v1.3.0) 下载 `dsh-mod-studio-1.3.0.tgz`；
2. 在 DSH 里安装本地 bundle：

```text
plugin_manager install_bundle target=file:<tarball 绝对路径>
```

本地测试使用本轮构建报告列出的 TGZ；不要把测试版与正式版混装。安装目录与数据目录分离：

- 插件：DSH profile 的 `node_modules/dsh-mod-studio`；
- 数据：默认 `DSH_HOME/studio-workspace/.studio`，可用插件配置的 `workspace`、`data`、`excludedRoots` 调整；
- 旧的 `dsh-mod-studio@1.0.x` 与 1.1.x 原生版不要同时启用。

## 快速开始

1. 侧栏打开「杀戮尖塔2创作台」；首次使用先在「源码区」把游戏源码目录挂载为**只读**参考（1.1.x 在打开工程前要求已配置源码区）。
2. 打开工程：选择包含 `project.godot` 或 `.csproj` 的工程根目录；最近工程会保留，重启后自动恢复。
3. 在设计文档里写内容，或直接在内容库新建预设；需要时用「机制解析」把设计转成机制条目并生成可编译的 C# 骨架。
4. 按「同步到代码」查看差异：取消不写入，冲突项不覆盖；确认后写入 C# 与本地化。
5. 在验证页编译、在工程设置里选编辑器；Git/创意工坊操作都需要你明确触发。

## 代码结构与着色

「代码结构 → 文件」是只读浏览器：左侧按机制/全部列出工程可读文件，右侧显示带行号的正文。

- C#：关键字、类型、方法调用、字符串（含 `@"…"` 逐字字符串与跨行块注释）、数字、注释、特性、`#if/#region` 等预处理指令；
- JSON：键与值分色；XML（`.csproj` 等）：标签、属性、值、注释；
- 行号、滚动位置、「打开文件」按钮与只读提示保持不变；超过 300 KB 或 8000 行的文件自动改用纯文本渲染，避免卡顿；
- 同一页面还提供数据流网络 / 结构分层网络（AI 生成，写回后缓存）与手绘流程图。

## Agent 工具

- `mod_studio`：只读，`write=true` 会被拒绝。动作：`status`、`defaults`、`docs`、`drafts`、`knowledge`、`parse`、`preview`、`import`（默认 dry run）、`sync`（dry run）、`git-status`、`commit-draft`、`ai-result`（预览）、`concept`、`concept-import`。
- `mod_studio_write`：写入。动作：`open`（源码区仍只读）、`create`、`import`、`sync`、`localize`、`ai-result`（凭预览 token）、`concept-import`、`clear`。

约定：先用 `mod_studio` 预览，再用 `mod_studio_write` 写入；`sync` 跳过冲突、绝不覆盖手改文件；`clear` 会校验 `projectRoot` 与当前工程一致，失败会返回宿主错误而不是假成功。

## 安全与边界

- **预览优先**：草稿保存在数据目录，不写入工程；只有你确认的同步/写入才会落到工程文件。
- **所有权**：生成文件记录在 `.modstudio/manifest.json`；删除预览只解除归属，不会误删下一次同步仍需要的文件。
- **只读源码区**：源码目录只读挂载，创作台不会写入游戏安装目录。
- **不自动操作**：不自动提交/推送 Git，不自动发布创意工坊；在线翻译会先把中文本地化内容发送到翻译服务，需显式确认。
- **失败可见**：启动时工程失效、源码区失效、草稿损坏都会报告到面板/启动提示，不会静默改写数据（损坏的暂存草稿会明确报错而不是清空）。

## 已知限制

- PDF 只登记为来源引用，不抽取正文；DOCX 读取段落与表格。
- 切页后立刻切换工程时，最后一次排队中的设计自动保存可能被宿主拒绝；界面会显示保存失败，请重试保存后再切换。
- 暂存草稿文件（`<data>/codex/edit-buffers/*.json`）若被外部改坏，表单编辑器会停止读取并在界面报错，需要手动删除该文件后重新录入。
- 编辑器启动仅支持 Windows 上常见的 VS Code / Cursor / Notepad++ / Sublime / Rider；其他平台请复制文件路径。
- 游戏内运行、真实 `steamcmd` 上传与桌面端人工点击需在目标机器验证；创作台只对真实 `dotnet build` 结果负责。

## 仓库结构

```text
.
├─ adapters/
│  ├─ codex/            Codex 适配器（1.1.x）与共享面板源码（src/shell）
│  └─ dsh-native/       DSH 原生适配器：build-native.mjs、src/、docs/
├─ assets/              卡框、图标等面板素材
├─ bin/                 mod-studio CLI
├─ docs/                Agent API、设计管线、概念参考说明
├─ knowledge/           面板内知识库（RitsuLib 等）
├─ locale/              插件中英文元数据
├─ tools/               生成、部署、测试脚本
├─ index.js …           旧版独立插件（1.0.25），保留兼容
└─ package.json
```

## 从源码构建

参照 [双端接手说明](AI-START.md) 与 [版本清单](version.json)。根目录运行：

```sh
npm run verify:source
npm run setup
npm test
npm run build:all
```

只需一端时用 `npm run build:codex` 或 `npm run build:dsh`。输出在新建的 `studio-out/` 子目录；无需将另一端的安装包当作构建基线。随包的 `source-lock.json` 按实际文件计算。用 Git 维护时请完整取回固定提交，不用浅克隆；没有 Git 历史时请使用 `npm run pack:source` 导出的独立源码 ZIP。

## 版本

- DSH 原生版：`1.3.0`（`v1.3.0`）
- Codex 适配器：`1.3.0`（`v1.3.0`）
- 旧版独立插件：`1.0.x`（仓库根目录）

历史改动见 [CHANGELOG.md](CHANGELOG.md)，发布包见 [Releases](https://github.com/OriginInsturment/dsh-mod-studio/releases)。

## 许可

MIT。第三方素材与依赖许可见仓库根目录 `LICENSE`、`NOTICE.md`，以及发布包内的 `THIRD-PARTY-NOTICES.txt`。
