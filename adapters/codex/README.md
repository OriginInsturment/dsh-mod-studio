# Creation Studio for Codex

### Codex 1.3.1 使用说明

- 在「设计文档 → AI 识别」选择「后台 CLI」或「聊天识别」。两种方式分别保存模型和推理强度。仅切换选项不会发送材料，必须重新确认所选文档。进行中请先完成或取消，切换不会迁移未完成的工作。
- 后台 CLI 向本机 Codex 配置的模型服务发送选中材料。配置变动后需重新核对，旧版断点可能无法恢复。额度显示仅供参考，请以实际服务的计费为准。
- 后台 CLI 需要本机已登录的 Codex CLI 和可用的 gpt-* 模型。仅靠环境变量传入 API 密钥的配置可能无法使用。请在确认发送前核对模型服务，服务商可能保留材料或按量计费。
- 后台 CLI 默认在本页运行，首次需在本机执行 `codex login` 登录。可用 `codex login status` 检查。额度行仅显示 CLI 账户用量，可刷新。用量达到上限且确认没有额外额度时，仍可核对缓存，未重置前不提交新请求。查询失败时显示暂不可用。桌面聊天的可用性以宿主实际回报为准。
- 聊天识别可复用已完成的专用聊天，或按面板提示新建聊天。请在「识别区」核对首行编号，再手动选择面板显示的模型和强度并发送一次。收到材料请求后，回到面板核对放行。只在当前聊天中处理，不额外要求创建调度聊天。面板依赖聊天回报，无法独立认证线程身份。若聊天停止等待，可在放行后回原聊天说“继续”。送出的请求可能计费。

- 两种方式均直接在创作台复核。深度识别按篇保存 TXT，后台 CLI 在面板显示路径，手动聊天只回文件链接。后台 CLI 的阶段保存在本机，中断后可从断点继续。切到聊天时需重新核对并启动一批新任务。原断点仅在未确认新批次时可继续，旧复核记录保留。

- 「验证 → 游戏测试与反馈 → 深度调试」提供单人隔离测试的手动复现步骤。先核对实际游戏版本、基础库和控制台帮助，用 Tab 确认完整 ID。按顺序添加遗物、遭遇、手牌和状态，逐步复制，生成反馈草稿后填写实际表现。命令语法参考游戏 v0.111.1，自动执行未启用。切换工程修订后，原有草稿须重新核对才能保存。
- 在发布页登记「已发布」时，保存确认弹窗自动核对工程内的正式包目录，默认 dist。可更换目录或展开查看文件和哈希。工坊生成上传文件时也会自动核对。发现已知测试目录、调试残留或未核实清单时会停止。文件检查无法证明未知程序集的内部编译选项或 PCK 内部内容。
- 工坊准备会在 .modstudio/workshop 下保留本次独立上传副本。自动发布前重新核实原件、副本、预览图和 VDF。修改过内容或重启后请重新准备。旧副本不会自动删除。手动执行命令时须自行确保副本未变。使用外部 Git 工具时请排除整个 .modstudio/workshop 目录。

- 「验证 → 游戏测试与反馈」支持手动记录问题，附复现步骤、预期表现、实际表现、截图与删减过的日志。反馈保存在当前配置的本机数据目录。AI 分析只使用核对的材料，日志、截图、源码和规则需要另行选择。先核对模型和材料，再确认发送并放行。
- 辅助测试适用于已核实的 Windows Steam 安装。先编译，再点「预览部署」。仅接受当前工程编译前后新增或内容改变且唯一的 Debug 程序集。清单要求 PCK 时，请在工程内 test-export/<Mod ID>/ 提供同名 DLL、JSON 和 PCK。DLL 和清单需与核对的版本逐字节相同，PCK 的来源还须由作者确认。不会自动调用导出脚本。
- 确认前退出游戏，核对目标目录、文件和备份位置。确认后才会备份、部署并请求启动。启动进程不代表游戏已加载 Mod。可在手动反馈中读取本次专用日志。退出游戏后回到「辅助测试」恢复原文件。外部改动、同目标占用或归属不明会停止覆盖。
- 从有关联设计的问题前往修复计划，点击「载入此问题的修复要求」，核对后走原有提案与整组写入流程。手动修复可在「问题与复测」登记。写入后须分别填写正常与边界情境的实际结果，由作者确认关闭。工程或相关规则改变会使原有结论过期。

- 「预览并写入 → 字段同步」可对照已确认基线、设计复核值、内容页预设和当前代码。点击「工程设置 → 同步设置」按字段关闭、建议或自动。默认建议。只有来源明确且无冲突的普通数值可自动合并，查看全工程候选并确认后才更新本地稿。关闭时仍可逐项明确选择来源。未经复核的原文变动、外部引用和复杂玩法不能自动覆盖本地稿。
- 「批量平衡」按筛选范围勾选，支持加减、乘以或设为指定整数，预览取整、例外和前后值。升级数值按最终值表示。明确设置为零会保留，未启用或不存在的效果不会由缺省零推断出来。
- 「发布 → 字段历史」按本地稿快照比较，含两个快照之间在内容页保存的数值变动。可生成并编辑更新说明，保存在目标记录，不自动发布。最近一笔尚未撤销的字段修改只有在预设、关联设计和工程文件仍匹配时才能撤销。
- 「预览代码写入」仅把已保存的内容页数值写回可唯一定位的现有 C# 字面量。先解决冲突，再核对差异并单独确认。直接修改生成文件可能触发手写冲突。撤销代码请到「AI 实现计划 → 写入历史」。

- 「代码结构 → 机制复核 → AI 实现计划」提供多文件预览。先保存规则决定，再选择单项、勾选或全部。漏选依赖可主动补入。共用文件或互相依赖的条目一起审查。可逐项、分阶段或最终集中审阅。未关联文件的机制可填类名，其他内容须先关联源码。
- 每阶段核对材料和「实现区」聊天后放行。继续会附上所需的上游提议代码供只读参考。修复限额由整份计划共用，每次另行确认。关闭弹窗后可在同一面板会话内重开，结果保留 10 分钟。已发出的请求即使停止等待也可能计费。
- 在「行为与联动」查看每项的规则原句、执行逻辑变化、静态编译与游戏实测。选择卡牌或遗物可以筛选相关文件。空钩子和仅有说明的内容仍待实现。多条规则共用改动时需人工逐条核对。
- 本轮只用变更副本和 .NET 10 引用程序集做静态编译，不运行项目脚本或加载游戏。编译失败时不能写入。缺少依赖时会列出未验证风险。通过静态编译仍需在完整工程中编译并进游戏测试。
- 所有阶段完成后，点击「核对整组写入」查看实际文件和风险。点击「确认写入整组」后才改源码，包含全部阶段的核准文件，筛选不改变写入范围。修改按手写代码保护，新机制文件写入后须核对关联。
- 「写入历史」可核对并撤销整组。发现中断时在此确认恢复。若有外部改动，先保留并核对自己的代码，未能安全恢复的文件会列为受阻。操作时请避免同时在其他编辑器中保存这些文件。

- 在「代码结构 → 机制复核」切换规则清单与逻辑流程图。根据原文核对触发、条件、动作及清理，勾选条件可试算分支。未定义的情境保留待核对。作者决定仅存本机，修改后会提示关联内容重新核对。循环依赖可显式勾选后一并保存。未保存的输入在面板关闭时会丢失。
- 深度识别可附带行为依据。重新识别只改变行为时，可单独更新依据，保留预设。待补全列表支持填入临时类名，确认每项后才保存。

- 普通数值仍用本地表单。复杂效果、手动合并项、特殊机制和工程预览中的 C# 冲突可点「AI 写入」；无文件的机制先在「代码结构」选择条目并预览骨架。每次只处理当前 Mod 的一个 Scripts 目录下的独立 C# 类，池文件仍由本地管理。
- 在「AI 写入」里核对现有代码、参考内容与要求。确认后，创作台请求打开「实现区」的桌面新聊天。发送调度草稿，核对任务聊天编号、模型和推理强度后回创作台放行材料。结果返回后查看差异。请勿发送敏感材料。
- 差异页可查看完整增删、原文件和拟写入内容。确认只写这一份，关闭结果前可撤销；外部编辑导致旧确认失效。修改后按手写文件保护，常规生成可能提示冲突；新机制需自行关联。语法检查不是编译、游戏测试或代码安全保证，确认前须审查行为。最近 20 次写入备份在插件私有数据目录 codex/implementation-backups。

- 详情分析和聊天识别使用「识别区」，AI 写入使用「实现区」。后台 CLI 使用临时进程，不创建聊天。
- 可使用 STUDIO_RECOGNITION_AREA 和 STUDIO_IMPLEMENTATION_AREA 指定本机已有的分区目录。若桌面没有打开草稿，点「手动打开新聊天」，复制任务文本到指定区的新聊天，只发送一次。任务文本只供本人在本机使用。

- 「开始识别」列出待发送与可复用的稿件。全部命中缓存时不调用模型。点击「查看复核结果」核对来源与差异，确认后才导入。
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

- 识别模式选择快速或深度。勾选「并行识别」后可按类别或按文档。按类别时三组都收到该篇已核准全文，快速直接合并，深度先理解全文再分组，最后统一复核。按文档每组只处理自己的一篇。聊天逐项放行，不保证同时起跑。
- 「提取复核」中打开已导入条目，可点「撤回此项」。用「批量撤回」勾选多项，或用「全部撤回」处理当前批次。也可从「导入记录」选择原批次。预览后确认，点「继续复核」再做选择。其他批次、设计原文和代码保持不变。

- 角色、卡牌、状态、遗物、药水、事件、附魔、先古、怪物、充能球、词条和机制的详情操作移到资料前面。卡牌右栏预览最大宽度 200px。编辑器图标旁的「打开」打开真实文件；「以此新建」创建独立草稿，不复制手写逻辑或原文件归属。
- 预设、设计正文和原文件分开保存。Windows 本机内嵌编辑 C# 需要标准 Program Files 下的 .NET 10 SDK 与运行时。先预览再确认，可撤销受保护的最近修改；外部改动须重新核对。「预览工程变更」针对所有已保存预设，不是单卡保存。
- 「AI 解析」只读。核对要发送的源码、直接依赖和设计段落后才确认；无设计时仅解释源码。静态证据不能替代编译和游戏验证。
- 设计文档可全选、清空、反选、仅选当前、筛选待识别或用 Shift 连选。识别要求与正文分开保存。回传结果先核验来源，复核确认后才写入内容页。
- 撤回会移除本批新增的预设或恢复更新前的值。手动修改、目标不唯一或仍被其他内容引用的条目可能受保护。旧版记录缺少原值，匹配到原导入决定时只能「确认重新复核」，现有预设和待补全内容保留。

双端开发请先读 [根目录 AI-START](../../AI-START.md)。推荐使用根目录的 `npm run build:codex` 或 `npm run build:all`，不会修改本机市场 dist。本文的旧本机安装流程仅供已获确认的本机安装使用。源码 ZIP 中不提供历史原型素材和维护仓库的辅助提取工具。

**Codex 1.3.1** · 基于 DSH v1.1.6 的共享核心，携带双端写入保护。按 [中文安装说明](release/README-zh.md) 配置。不要将自动生成的仓库源码 ZIP 当作插件安装包。

To package a portable copy, build to a fresh --out-dir without --workspace, then copy the three files from release/ to its root and zip the entire directory including .agents/. Refresh the dependency license notices when the lockfile changes.

Codex host adapter for dsh-mod-studio. The original studio UI, parser, semantic
generator and Host operations are reused; the DSH package remains unchanged.

Current reviewed core package: **1.0.25**, source commit `bf8ec8f`; Codex
release: **1.3.1**, adapted to DSH `v1.1.6`. The pinned source adds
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

- 新建文档创建一篇可自由编辑的设计稿，可切换分类。设计分类中有正文且已勾选的文档参与提取，参考及废案不参与；草稿与定稿仅标识进度。点右栏「开始识别」后先核对标题和字数。后台 CLI 在确认后执行。聊天识别由作者打开新聊天、发送任务草稿，再回到面板核对放行。两种方式都可能消耗账户额度。单篇标题与正文合计超过 6 万字符时整批不发，需先拆分。可取消余下请求，已发部分可能已计费。返回后点击「查看复核结果」。核对原文与差异后点「确认写入内容页」，不会生成代码。历史本地批次仍可复核。角色、卡牌、状态、遗物、药水、事件和附魔可复核后写入内容页；机制、先古、怪物和充能球只作为设计条目。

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
- `upstream.json` 固定在 公开核心提交 `bf8ec8f`；其 `package.json` 仍声明核心包版本 `1.0.25`。维护仓库校验 Git 对象和六个核心文件；解压的源码包使用导出校验清单和六个核心文件哈希。两端共用转换后的引擎与写入保护。
- 创意工坊发布必须在界面确认；测试流程不启动 SteamCMD。
- `node verify-ui.mjs --suite upgrade115` 用隔离工程检查切换恢复、明暗着色、改名后删除预设和逻辑图交互。浏览器测试不替代原生窗口验收。

### 1.3.1 · 工程文件与外部素材

「代码结构」浏览脚本、配置与文档。「素材资源」浏览图片、声音、场景和着色器。可收起分类，按真实路径查找文件。分组不会移动文件。导入外部素材时请核对目标目录和依赖，只使用可信资源。

Windows 版可从「工程」或「素材资源」打开当前 Godot 工程。自动查找支持官方 Godot 4.5.1 .NET win64 编辑器。其他安装可将 STUDIO_GODOT_DIR 指向可信编辑器目录，保留官方文件名和 GodotSharp 文件夹后重启宿主。打开工程可能执行编辑器插件或工具脚本，请先核对来源。

### 1.3.1 · 可选跨端协作

两端安装创作台 1.3.1，配套服务和桥接插件使用 AI Bridge 0.2.1。先保存本地编辑，确保旧服务没有在途任务，再运行新版服务并重载两个宿主。在「AI 协作」核对路径和 Mod ID 后绑定同一工程。单端功能可独立使用。

在「设计文档 → AI 识别」选择执行端或双端协作，勾选文档并查看任务分配。卡牌页可从「更多操作 → 批量协作」进入。展开「模型默认值与分工模板」管理偏好。单项优先于本批、工程、全局和宿主默认值。核对材料、模型和请求数后再确认派发。逐项复核只附带该项材料及回复，整批复核会附带本批全部材料与回复。模型可用性与费用以提供方为准。

机制、源码、素材和排错入口提供只读建议。卡牌提案和识别结果须复核后才写入。不要让不同版本同时修改工程。第三方生图独立于协作服务，使用支持 Images 请求并返回 data[0].b64_json 的 HTTPS 服务。默认不发送参考图，密钥不写入提示库。取消等待不保证取消计费。
