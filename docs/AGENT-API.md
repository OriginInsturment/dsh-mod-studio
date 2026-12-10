# Creation Studio Agent API 与 CLI

创作台把同一组 Host 操作暴露给三种调用方：

1. 浏览器面板；
2. `mod_studio` Agent 工具；
3. `mod-studio` CLI。

三者共用 Host store、解析器、生成器和所有权清单，不会各自实现一套写入逻辑。

## 1. Agent 工具

工具名：`mod_studio`

| action | 作用 | 是否写入 |
| --- | --- | --- |
| `status` | 当前工程、基础库、代码/草稿数量、CLI 路径 | 否 |
| `defaults` | 检测 Godot 版本、游戏安装目录和默认父目录 | 否 |
| `create` | 创建 Godot 4.5.1 Mono mod 工程 | 是（新目录） |
| `open` | 挂载源码区（可选）并打开 mod 工程 | 只改创作台选择 |
| `docs` | 列出工程文档 | 否 |
| `parse` | 解析设计文本/文档为候选 | 否 |
| `import` | 合并候选；`write=true` 才保存草稿 | 可选 |
| `preview` | 生成文件清单、内容与诊断 | 否 |
| `sync` | 默认 dry-run；`write=true` 才写 C#/本地化 | 可选 |
| `localize` | 补全 zhs 本地化 | 是 |
| `drafts` | 返回当前草稿 JSON | 否 |
| `concept` | 读取本工程的概念设计参考（设计理念、支柱、资源、待定方向） | 否 |
| `concept-import` | 解析概念设计文档；`write=true` 才保存为项目参考 | 可选 |
| `knowledge` | 读取内置知识库主题 | 否 |

示例：

```text
mod_studio({ action: "parse", path: "docs/DESIGN.md", kinds: ["cards", "relics"] })
mod_studio({ action: "import", path: "docs/DESIGN.md", write: true })
mod_studio({ action: "preview", includeContent: false })
mod_studio({ action: "sync", write: false })
mod_studio({ action: "sync", write: true })
mod_studio({ action: "defaults" })
mod_studio({ action: "create", parentDir: "C:\\Projects", modId: "MyMod", name: "My Mod", library: "ritsu", gameVersion: "0.113.0", dependencies: ["STS2-RitsuLib"] })
mod_studio({ action: "concept" })
mod_studio({ action: "concept-import", path: "E:\\...\\夜暗.docx", write: true })
```

设计文档里的 DOCX/PDF 不会被解析成预设；请先用创作台「吸收」为 Markdown，或把正文粘贴到设计文档。

概念设计参考不同：`concept-import` 可以直接解析 DOCX 正文与表格（PDF 仍需先转换）。保存的参考固定为 `authority: advisory`、`binding: false`、`mutable: true`，不参与 Sync 的冲突检查，也不会阻止任何生成或写入。

## 2. CLI

安装包提供 `mod-studio` 可执行文件（`bin/mod-studio.mjs`）。

```bash
# 首次：挂载源码并打开工程
mod-studio open "D:\Projects\MyMod" --source "E:\Slay the Spire 2"

# 新建 Godot 4.5.1 Mono 工程
mod-studio defaults
mod-studio new --parent "C:\Projects" --mod-id MyMod --name "My Mod" --library base
mod-studio new --parent "C:\Projects" --mod-id MyMod --name "My Mod" --library ritsu --game-version 0.113.0 --dependencies BaseLib,MyLib

mod-studio status
mod-studio docs

# 解析，不写
mod-studio parse DESIGN.md --json

# 导入草稿；--sync 继续写代码
mod-studio import DESIGN.md --write --kinds cards,relics
mod-studio import DESIGN.md --write --sync

# 生成预览（--content 包含文件正文）
mod-studio preview --json --content

# 同步必须显式 --write
mod-studio sync --write

# 补全 zhs 本地化
mod-studio localize

# 概念设计参考（仅供参考，可随开发修订）
mod-studio concept
mod-studio concept-import "E:\...\夜暗.docx" --write --title 夜暗
```

全局选项：

- `--project <dir>`：先打开工程。
- `--source <dir>`：先挂载只读游戏源码。
- `--json`：机器可读输出。

安全默认：

- `import` 不带 `--write` 只解析。
- `sync` 不带 `--write` 只预览。
- 同步仍会检查 `.modstudio/manifest.json` 的所有权哈希；用户手改过的文件不会被覆盖。

## 3. HTTP API

浏览器使用 `POST /api/mod-studio`，与 Agent 和 CLI 复用 Host 操作实现，但 HTTP 的动作名称不同。设计管线动作如下：

- `parse-design`：`{ text, path, docUid, kinds }`
- `import-presets`：`{ candidates }`
- `preview-generation`：`{ drafts, includeContent }`

`import-presets` 会保存草稿；`preview-generation` 和 `parse-design` 不写工程文件。

工程级动作（只在创作台界面提供的 HTTP 表面）：

- `delete-character`：`{ className, drafts }`，级联删除角色及其三个池与池内预设，返回 `removed`、`references`（仍有手写引用的文件）与同步报告。
- `compile-project`：`{ timeoutMs }`，执行 `dotnet build -t:Compile`，返回 `passed`、`errors[]`、`warnings[]` 与输出尾部；不触发 PostBuild 拷贝。
- `pools`：`{ kind }`，列出该类型的池（含源码区里的原版池，`vanilla: true`）。
- `create-pool`：`{ kind, className }`，在 `Scripts/Pools/` 生成一个池类。
- `delete-pool`：`{ kind, className }`，原版池拒绝删除，仍被预设引用的池也拒绝删除。

概念参考动作：

- `concept`：读取当前工程的参考与 Markdown 摘要。
- `parse-concept`：`{ text, path, docUid, title }`，只解析不保存。
- `save-concept`：解析并保存为新修订。
- `clear-concept`：移除本工程的参考（不删除源文件）。

## 4. 权限与边界

- CLI 和 Agent 工具都不绕过创作台的所有权清单与冲突检查。
- 源码区始终只读。
- Agent 工具的 `import`、`sync` 默认仅解析或预览；写入必须显式 `write=true`。`create`、`open`、`localize` 按各自操作创建工程、保存选择或补全本地化。
- 概念设计参考只提供创作意图，没有强制力：它不参与所有权清单、冲突检查或代码生成。
- 复杂战斗逻辑仍可能生成 TODO；`preview` 的 diagnostics 会列出上下文不支持的语义动作。
