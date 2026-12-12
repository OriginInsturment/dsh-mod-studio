# Creation Studio for Codex

双端开发请先读 [根目录 AI-START](../../AI-START.md)。推荐使用根目录的 `npm run build:codex` 或 `npm run build:all`，不会修改本机市场 dist。本文的旧本机安装流程仅供已获确认的本机安装使用。源码 ZIP 中不提供历史原型素材和维护仓库的辅助提取工具。

**Codex 1.1.10** · 基于 DSH v1.1.6 的共享核心，携带双端写入保护。按 [中文安装说明](release/README-zh.md) 配置。不要将自动生成的仓库源码 ZIP 当作插件安装包。

To package a portable copy, build to a fresh --out-dir without --workspace, then copy the three files from release/ to its root and zip the entire directory including .agents/. Refresh the dependency license notices when the lockfile changes.

Codex host adapter for dsh-mod-studio. The original studio UI, parser, semantic
generator and Host operations are reused; the DSH package remains unchanged.

Current reviewed core package: **1.0.25**, source commit `8c6ad26`; Codex
release: **1.1.10**, adapted to DSH `v1.1.6`. The pinned source adds
external document references, DOCX/code-text decoding, mechanism parsing and
skeleton previews, card deletion, and on-demand concept text. The Codex host
keeps project identity checks, explicit write confirmation, and separate data
storage. The panel also restores the last page per project, caches inspection
results against project files, and marks changed entries until they are written.

Previous t1 validation: 24/24 adapter tests, five synthetic upstream test suites, and official
AppBridge + real stdio MCP checks for source/project selection, dark/light theme
notifications and a 440px viewport. Screenshots were inspected. These checks use
new examples; native Codex window and actual game compilation remain unverified.

The Codex release number is independent of the pinned DSH version.
Development builds historically follow `<upstream-version>-codex-t<iteration>`, for example
`1.0.21-codex-t1` and `1.0.21-codex-t2`. The base version must match
the reviewed source recorded in `upstream.json`; a newer upstream release does
not change this number until its source has been integrated and verified.
Development copies stay in the private repository until the owner approves
public synchronization or publication. A test version is not a release tag.

The card icon uses one lightweight SVG, `assets/cards.svg`, for both the plugin
manifest and MCP server. The desktop sidebar is monochrome;
the redundant PNG is omitted and removed from reused build outputs. No game
icon artwork is copied.

Requires Node.js 22+. Run `npm ci`, `npm run build`, then `npm test` here.
The build produces a self-contained local Codex plugin in `dist/plugin`.

Set `STUDIO_WORKSPACE` to the absolute workspace allowed for project creation.
`STUDIO_DATA` defaults to `studio-data` inside that workspace; it does not use
the DSH profile or its selected project. Optional `STUDIO_EXCLUDED_ROOTS` is a
JSON array of paths that must not be opened. Local settings are never published.

For a local install, run `node build.mjs --workspace <absolute-workspace>`,
then `codex plugin marketplace add ./dist` and
`codex plugin add dsh-mod-studio-codex@master-studio-local`.
The generated local manifest binds that workspace; it is ignored by Git.
Reload the plugin or start a new Codex chat if the current chat has not loaded
its tools. Open it from the plugin entry or ask to open the Creation Studio.

`mod_studio` provides read/preview and dry-run operations. Mutating operations
use `mod_studio_write`; import/sync still require explicit `write: true`.
The original UI confirms synchronization before requesting the write.

Upstream version and source commit are pinned in `upstream.json`. Check upstream
changes with `node update-upstream.mjs --check`; merge and rebuild explicitly.
Do not replace an installed plugin with unverified remote code.

After reviewing an upstream update, merge the reported branch explicitly.
Run `node update-upstream.mjs --record origin/main` to pin that merged source,
then rebuild, run tests and reinstall. Recording rejects core files that do
not match the selected Git revision. DSH startup never triggers an automatic
Codex adapter update. Keep debugging on the private `codex-studio` branch;
public synchronization, PRs and releases require the owner's request.

To update an existing local installation after reviewing changes on your feature
branch, run `npm ci` and `npm test`, then rebuild with the same absolute workspace
and run `codex plugin add dsh-mod-studio-codex@master-studio-local` again. Preserve
any local MCP environment settings, including excluded roots, when rebuilding.
The marketplace registration is needed only once. Reload the plugin or open a
new chat to load the updated tools. A Git push updates the branch and its open
PR when one exists; it does not update installed plugin copies.

UI resources use the package version in their URI so a new release has a new
template cache key. The panel subtitle and open-tool response expose the running
version. If an existing panel or tool still shows the previous version after
installation, fully exit and reopen the desktop app to replace that instance.
Previously advertised panel URIs also remain readable for existing sidebar
entries; they return the current UI instead of failing after an upgrade.

Package tests build into a temporary marketplace with `build.mjs --out-dir
<absolute-directory>`. They leave the local `dist/plugin` installation candidate
and its workspace/environment settings unchanged. Local installation still
requires a build with `--workspace` (or an explicit runtime workspace setting).

The directory picker can browse drives for both source and existing projects.
An existing project may be outside the configured workspace; select its actual
root with project.godot or a .csproj. Documents and images from that selected
project remain available, while unrelated external files and studio data stay
outside its file operations. Independent data and new-project defaults still
use the configured workspace. The build retains the namespace compatibility
fix for namespace discovery to the generated vendor copy; pinned upstream files
are unchanged.

Code retains the repository MIT license. Game artwork, Lucide icons and knowledge
pages retain the distinct terms in the root `NOTICE.md`.

## STS2 knowledge (t2)

The knowledge tab starts with a Chinese tutorial index. Use mod_studio with action=knowledge and topic=sts2-index, sts2-guide or sts2-t000 through sts2-t082. The ten upstream topics remain available. The bundled Markdown is a reviewed snapshot, with sources and license in each page. It is static guidance, not a guarantee of game compatibility.

To refresh after reviewing the workspace notes, run node sync-knowledge.mjs <absolute-path-to-sts2-tutorials>, review the knowledge directory diff and run npm test. The normal build uses the checked-in pages and never requires the workspace or a network connection.

## 1.1.0 整合界面

- 先解析跨行 C# 主构造与工程内基类关系，再识别卡牌、角色池注册、成员过滤和额外装备池。特殊分组只读，可筛选和定位，不用于移入、删除或作为生成目标。源码静态解析不执行 Mod；运行时条件、反射和动态类型无法可靠还原时请核对源码。
- 内容详情的来源区将文件名和目录分行显示，同名类不重复列出。

- 左侧黄点按当前工程写入预览的实际文件差异标记。保存预设、退出预览都不是正式写入。未纳入预览的临时草稿和仅冲突项不点亮；写入后重新检查，悬停可查看当前类别的待写入文件数。

- 以 1K 桌面和宿主可用高度为准。设计文档编辑与预览共享固定工作区，正文、目录、识别结果分别滚动；恢复位置和选区。卡牌库及词条独立滚动，编辑器沿用双栏，保存预设放在编辑标题行，没有横跨整个窗口的新增底栏。
- 问题、清单、发布记录的未保存输入在当前面板会话中按工程隔离，切换页面不等于写盘，关闭、刷新或重启前请显式保存。问题记录写入核对版本；遇到冲突先保存自己的文本再重新载入。不会自动发送 AI、推送 Git 或发布。
- 知识库可筛选标题、分类和编号；源码结果标出命中行；诊断可复制位置，支持定位的本机编辑器另有跳转入口。运行 node verify-ui.mjs --suite desktop 检查 45 张卡的网格、跨页返回和六类编辑器在桌面窗口中的可达性。

- 识别结果先核对文档、原文位置和名称或别名，再进入统计、关联和导入。原文修改、失效、歧义会提示复核；名称匹配并不证明语义正确，导入仍须人工选择。
- 卡牌出现方式是预设标记，不变更生成和起始牌配置。卡面角标显示预设、代码和冲突；读取效果时精确区分动态变量，不能从一句本地化文字推断升级值。
- 概览和语言页区分主语言、英文翻译、其他语言。手写中文缺项可逐条确认补全；生成或曾由创作台管理的键不允许直接补写。新增、移除依赖以当前清单和版本为准，外部变更后须重新核对。
- 预览的冲突操作在对比区之前，确认写入仍跳过冲突。提示类型、批次、出现幕、发布状态、失效路径和验证时间均采用可读信息。

- 新建文档创建一篇可自由编辑的设计稿，可切换分类。设计分类中有正文且已勾选的文档参与提取，参考及废案不参与；草稿与定稿仅标识进度。插入模板只添加正文，角色、卡牌、状态、遗物、药水、事件和附魔可走规则解析或 AI 提取；机制、先古、怪物和充能球供 AI 提取，不能直接导入为预设。

- 首屏在工程入口之前选择或输入源码目录。概览常驻待处理区域，迁移使用单层确认框。角色关联仅展示当前角色的设计、机制、本地化和源码证据，角色操作直接显示，代码起始项分别标注只读来源和实际数量。

- 界面基于 Claude 整合原型（SHA-256 前缀 4fa0664c）。在主工作区执行适配目录下的 node extract-prototype.mjs 可重新提取分页面样式、导航与图标。构建只读取已生成的资源，不运行原型脚本，也不载入演示工程。页面结构由 React 组件按原型绑定真实状态与操作；空工程与只读源码不会生成虚构记录。

- 卡牌、状态、遗物、药水、事件和附魔使用分区编辑器。未保存的表单按工程与条目隔离，保存在本机数据目录的 `codex/edit-buffers/`。草稿可恢复，正式预设要显式保存。预览不会自动纳入其他未完成条目。旧草稿与预设冲突时先保留输入，可复制为新条目。
- 设计文档可以为空。先古、怪物和充能球分别查看设计与可定位的源码证据，不能识别的动态计算需要人工核对。只有能确认类型和类身份的文件才计作实现。引导或遭遇关联的额外查找有 32 个候选文件上限，未完整扫描会在页面提示。
- 翻译须确认后才会发送 zhs 目录下小写 `.json` 的缺译文本；保留 en 中已有译文。Git 和发布记录均针对当前 Mod。
- 在适配目录设置 `STUDIO_VERIFY_DIST` 指向独立绝对输出路径，设置 `PLAYWRIGHT_MODULE` 指向 Playwright 的 index.mjs。执行 `node build.mjs --out-dir $env:STUDIO_VERIFY_DIST`，再运行 `node --test test/*.test.mjs`、`node verify-ui.mjs`。专项命令为 `node verify-ui.mjs --suite shell`，可将 shell 替换为 project、content、design、workflows、baseline。
- 原型对照另需主工作区的 2026-12-09-integrated-prototype.html 和已保留的 t7 基线截图。使用同一个 `STUDIO_RUN_ID` 运行 `node verify-ui.mjs --suite acceptance`，检查画册、几何记录和近似参照说明。只读安装检查使用 `node test/installed-readback.mjs <安装根> <独立空目录>`，安装根必须与本机 dist/plugin 逐文件一致。

## t5 操作与边界（历史）

- 五组导航、十类内容。设计文档保存在工程内的 .modstudio/design/workspace.json。第一次转换保留 original-drafts.json。设计、参考、废案分开管理，只有设计参与提取。
- 卡牌和角色支持分区编辑，其他内容复用上游表单。先古、怪物和充能球按设计及关联文件管理。标有人工实现的行为要在代码里完成。
- AI 分析保留操作记录入口。交给 AI 前预览资料，确认后才调用宿主。宿主不支持时可复制文字，图片需要另附。所有问题及附件合计上限 6 MiB。模型用 mod_studio 预览 ai-result，再用 mod_studio_write 携同一工程、batch、token 和 write=true 写回。批次按唯一编号存入 design/ai-history.json。刷新结果后复核再应用，设计摘要变更需重新提取。
- 顶栏待写入数、预览和确认均依据同一份文件检查。清单、预设或文件变化会使旧确认失效。手改冲突保留。在线补译需单独确认，会向 Google 或 MyMemory 发送待翻译文本。
- Git 页面作用于当前 Mod。可建立本地仓库或关联已有远端。复用父仓库时仅提交工程范围，含子模块时请在外部 Git 客户端打标签。发布页按版本、基础库与迁移批次保存证据。发布位置手动填写。
- 原生 Codex 消息交付、真实 Mod 远端推送、联机翻译、游戏安装和实测均需另行验收。

## 历史版本 t3 的外壳与工程记录

首屏可以打开、新建或从最近五个工程中选择。先挂载游戏源码区。
若上次选择的工程路径不可用，宿主会先将选择文件备份为
`<data>/mod-studio/state.json.bak`，再清空选择并显示原因。
这份备份仅包含选择信息。移除最近记录不会删除工程。

- 工程内的 `.modstudio/design/` 和 `.modstudio/records/` 分别供设计数据和记录使用。
  本版基础库切换可追加 records/migrations.json，旧设计文档仍使用原存储。
- 本机 `<data>/codex/recent.json` 保存最近列表，`<data>/codex/compile/`
  按工程路径保存最近一次编译结果。编译通过只说明代码能编译。
- 面板动作 `startup-issue`、`recent-list`、`recent-forget` 无需 projectRoot。
  recent-forget 的 root 指要从列表移除的工程。
- `compile-record`、`project-file-read`、`project-record-read`、
  `project-record-append`、`pending-summary` 要求 projectRoot 与当前工程一致。
  文本读取上限 512 KiB，追加只允许 records。取消编译用 `cancel-compile`，
  同时匹配正在执行的 projectRoot 和 compileId。
- 待写入数比较代码预览和磁盘内容。翻译缺项按磁盘上 zhs 文件与已有语言目录的键计算。
  迁移确认会修改基础库配置和清单依赖，手写代码仍需自行迁移。

使用临时工程在 Edge、官方 AppBridge 和 stdio MCP 中检查首屏、概览、迁移、验证、
最近列表、知识库和明暗主题。延迟创建、旧编译结果使用模拟响应验证。
未验收原生 Codex 窗口、真实工程编译或游戏运行。

## 1.1.7（基于 DSH 1.1.6）

- AI 分析新增当前工程控制台；逻辑图支持中文分层、表格、调用链和长名称。旧参考只从已保存的快照重绘。

- 沿用上游 Codex 适配中的游戏/依赖版本检查、创意工坊内容准备与发布流程，以及配套界面调整。
- 纳入 v1.1.2/v1.1.3 核心变化：DOCX 与代码文本读取、概念正文读取、机制解析与 C# 骨架预览/新建、卡牌删除；适配独立的 Codex 文件边界和状态存储。
- v1.1.4–1.1.5：切换工程恢复目标页；代码阅读器支持 C#、JSON 和 XML 着色。概念设计、逻辑结构两种参考分别保存，逻辑图可拖拽和复位。数据流与结构分层网络通过 AI 结果预览、确认写回，不自动发送，后续批次不截断原历史。
- 角色预设与代码分开删除。只删除预设保留已生成代码；删除角色代码前应核对角色池及关联内容。删除和替换需明确确认；保护手工编辑，无关草稿不随删除操作写入。
- `upstream.json` 固定在 DSH v1.1.6 tag 提交 `8c6ad26`；其 `package.json` 仍声明核心包版本 `1.0.25`。维护仓库校验 Git 对象和六个核心文件；解压的源码包使用导出校验清单和六个核心文件哈希。两端共用转换后的引擎与写入保护。
- 创意工坊发布必须在界面确认；测试流程不启动 SteamCMD。
- `node verify-ui.mjs --suite upgrade115` 用隔离工程检查切换恢复、明暗着色、改名后删除预设和逻辑图交互。浏览器测试不替代原生窗口验收。
