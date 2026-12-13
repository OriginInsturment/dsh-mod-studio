# Creation Studio for Codex

### Codex 1.1.11 使用说明

- 普通数值仍用本地表单。复杂效果、手动合并项、特殊机制和工程预览中的 C# 冲突可点「AI 辅助写入」；无文件的机制先在「代码结构」选择条目并预览骨架。每次只处理当前 Mod 的一个 Scripts 目录下的独立 C# 类，池文件仍由本地管理。
- 先展开材料核对源文件、设计或预设参照，确认发送才调用模型。「实现区」按 Mod 复用独立聊天，明确占用时新建替代。聊天保留发送材料与代码建议；不得发送敏感代码。需要固定位置可在本机配置 STUDIO_IMPLEMENTATION_AREA 指向已有的实现区目录。
- 差异页可查看完整增删、原文件和拟写入内容。确认只写这一份，关闭结果前可撤销；外部编辑导致旧确认失效。修改后按手写文件保护，常规生成可能提示冲突；新机制需自行关联。语法检查不是编译、游戏测试或代码安全保证，确认前须审查行为。最近 20 次写入备份在插件私有数据目录 codex/implementation-backups。

- 「识别区」：确认有稿件需要发送时，先查当前 Codex 的同名本地项目，能唯一确认就复用，没有才在授权工作区创建文件夹并登记。每个 Mod 各自续用聊天；替代聊天也放这里。不会把设计文档导出到文件夹，不会将普通开发聊天移入。重名、链接、目录与 Mod 重叠等情况会阻止发送。
- 已有独立目录可在本机插件的 MCP 环境中设置 STUDIO_RECOGNITION_AREA（已存在的「识别区」项目绝对路径）。启用后必须匹配该项目；账号或路径改变时先核对，不会另建。本设置只用于本机 Codex，个人路径不写进通用安装包。

- 「开始识别」核对后，标题、正文与本次要求交给独立的临时回合，原文及大段 JSON 不再放进可见的工程聊天。每篇各保存一个 TXT 到本机私有数据 codex/recognition-text；本次有新识别结果时，额外用同模型 Low 的一个短回合，仅向「识别区」回传各篇 TXT 链接（含本地文件路径和文件名）。全部复用缓存不调用模型。仅原聊天明确被占用时新建替代，不自动重发。
- 插入模板直接从角色、机制、卡牌等 11 项中选择。识别同时支持词条、器具和怪物规则。可引用对应的初始卡、先古卡、诅咒、遗物及词条分组。自定义关键词和不能直接映射的复杂效果请对照原文补全，不会自动生成实现。
- 当前文档的有效清单与后台识别任务分别显示。点击「未通过」或「问题行」查看名称、原因并定位原文。旧记录若只有行号和警告，会按行合并，无法补出当时未记录的信息。重试中断不会替换有效清单；仅核验通过的结果可进入复核，仍需确认才写入内容页。

- 编辑原卡会打开完整表单，类名、卡池、X 费、攻击次数、状态、关键词、卡图、起始牌等均可填写。修改稿按工程和原卡身份单独保存在本机，不增加预设或卡牌。重新进入原卡或点击「继续编辑 原卡」可恢复。
- 「预览本卡修改」分列可直接写回的差异和需手动合并的改动。确认只写回可核对的字段，其余保留在修改稿，可对照相关代码后用内嵌源码或外部编辑器合并。修改稿不参与全工程生成。手动变更原件后，重新读取并核对当前值。
- 侧栏使用随版本变化的独立入口，聊天入口及旧页面地址仍可用。已打开的旧页面不会主动重载，先保存输入，再从新的侧栏入口打开。
- 10 个内容页、词条和机制统一采用左侧完整表单、右侧实时预览。新建、编辑、以此新建和继续草稿直接打开表单，无需切换。
- 「编辑」保留原身份；「以此新建」预填独立预设或设计，不复制手写逻辑。角色副本不会替换当前角色；新建角色则在确认保存后切换，并按保存的类名创建起始牌。
- 在原文件编辑页选择「内嵌源码」，可直接改当前类的方法体、属性表达式和回调。表单与源码分别保留草稿，切换时以已保存文件为准。共享的关键词登记类、身份键和归属不明的文件不开放整类改写。仅检查语法，实际效果请编译后进游戏验证。
- 卡牌详情展开「描述与动态变量」，可一起预览描述和升级前后的值。若需新增升级语句，确认前会单独列出代码。计算结果请改对应公式而非覆盖为常数。长描述自动适配卡框，图标加载完成后重新排版。
- 宽屏设计文档从左到右为文档列表、正文、本篇清单与分组、AI 识别设置。识别与复核方式不变。
- 卡牌库默认按稀有度升序，可切换降序。筛选仅列本库实际使用的值，不修改预设允许的类别。排序依据稀有度，不按中文名称合并。
- 文档识别返回 0 项时提示「未识别到条目」，不当作成功复用；可改模型、补充要求后「重试此篇」，发送前再确认。部分内容核验失败时先复核有证据的条目，重复、串项或归属不明的值不自动采用。建议把不同卡牌名称分行书写。

- 「设计文档」右栏选择模型、推理强度并填写可选的多行要求。默认 GPT-6.2 Sol / Low，要求留空按内置规则识别。先点「开始识别」核对外发范围，再由你「确认发送」。任务运行时锁定选项，取消保留输入。返回后沿用原文定位和逐项复核，不自动导入。
- 识别要求不写入设计正文。更换模型、强度或有效要求后按新条件重新核对缓存，已识别的历史清单不等于新条件可复用。此设置不改变详情中的只读「AI 解析与对照」。

- 角色、卡牌、状态、遗物、药水、事件、附魔、先古、怪物、充能球、词条和机制的详情操作移到资料前面。卡牌右栏预览最大宽度 200px。编辑器图标旁的「打开」打开真实文件；「以此新建」创建独立草稿，不复制手写逻辑或原文件归属。
- 预设、设计正文和原文件分开保存。Windows 本机内嵌编辑 C# 需要标准 Program Files 下的 .NET 10 SDK 与运行时。先预览再确认，可撤销受保护的最近修改；外部改动须重新核对。「预览工程变更」针对所有已保存预设，不是单卡保存。
- 「AI 解析与对照」只读。核对要发送的源码、直接依赖和设计段落后才确认；无设计时仅解释源码。静态证据不能替代编译和游戏验证。
- 设计文档支持全选、清空、反选、仅当前、待识别与 Shift 连选。未变稿件可按篇复用；历史整批没有单篇凭据时不直接复用。「合并短稿」为试验选项，默认关闭，一批最多 3 篇。失败只重试选定稿件，已发部分可能计费。
- 识别通过本机登录的 Codex App Server 后台完成；详情分析单独使用 Codex CLI。二者均不会自动修改工程。详情分析默认使用 gpt-6.3-astra，可由启动进程的 STUDIO_AI_MODEL 指定可用模型；更换模型需重新确认识别。不要发送敏感材料。

双端开发请先读 [根目录 AI-START](../../AI-START.md)。推荐使用根目录的 `npm run build:codex` 或 `npm run build:all`，不会修改本机市场 dist。本文的旧本机安装流程仅供已获确认的本机安装使用。源码 ZIP 中不提供历史原型素材和维护仓库的辅助提取工具。

**Codex 1.1.11** · 基于 DSH v1.1.6 的共享核心，携带双端写入保护。按 [中文安装说明](release/README-zh.md) 配置。不要将自动生成的仓库源码 ZIP 当作插件安装包。

To package a portable copy, build to a fresh --out-dir without --workspace, then copy the three files from release/ to its root and zip the entire directory including .agents/. Refresh the dependency license notices when the lockfile changes.

Codex host adapter for dsh-mod-studio. The original studio UI, parser, semantic
generator and Host operations are reused; the DSH package remains unchanged.

Current reviewed core package: **1.0.25**, source commit `8c6ad26`; Codex
release: **1.1.11**, adapted to DSH `v1.1.6`. The pinned source adds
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

- 新建文档创建一篇可自由编辑的设计稿，可切换分类。设计分类中有正文且已勾选的文档参与提取，参考及废案不参与；草稿与定稿仅标识进度。点右栏「开始识别」后先核对标题和字数。只有点「确认发送」才向 Codex 临时识别回合发送确认范围内的标题及全文（会消耗账户额度），不打开聊天框，不向当前聊天追加消息或自动识别。单篇标题与正文合计超过 6 万字符时整批不发，需先拆分。可取消余下请求，已发部分可能已计费。返回后进入「提取复核」，仍在编辑则可手动查看。核对原文与差异后点「确认写入内容页」，不会生成代码。历史本地批次仍可复核。角色、卡牌、状态、遗物、药水、事件和附魔可复核后写入内容页；机制、先古、怪物和充能球只作为设计条目。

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
