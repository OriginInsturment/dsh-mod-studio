# 杀戮尖塔 2 创作台 · Codex 1.1.8

这是 Codex 专用安装包。1.1.8 在「设计文档」新增「提取复核」页签。核对 AI 或规则识别的物品后再确认导入，缺项可到对应内容页补全。导入不生成代码。使用 DSH 请另选 TGZ。支持逐工程恢复页面、只读代码着色、外部文档、机制骨架、卡牌删除、待写入提示，以及分开的概念设计和逻辑结构参考。数据流与结构分层网络由用户发起，预览并确认后写回。需要 Node.js 22 或更高版本、可用的 Codex 命令行及本地插件功能。已打包运行依赖，无需安装 npm 包。

角色页的“删除此预设”会保留角色代码。“删除角色代码”还涉及角色池及其关联内容，请先核对范围。替换角色实现前会备份原文件。更新插件前请保存未提交的表单。

## 首次安装（PowerShell）

1. 把整个 ZIP 解压到固定位置，保留 .agents 目录。不要从压缩包内直接启动。
2. 新建或选择一个允许创作台使用的工作区。建议使用单独的普通目录，不要选系统目录、游戏目录或 Mod 本身。
3. 在解压目录打开 PowerShell，替换下面示例路径后运行：

```powershell
node .\configure.mjs "D:\ModWorkspace"
codex plugin marketplace add .
codex plugin add dsh-mod-studio-codex@master-studio-local
codex plugin list -m master-studio-local
```

4. 重新打开创作台，检查界面版本。首次使用先选择游戏源码目录，再打开或新建 Mod 工程。只有需要实际生成或编译时才要求对应游戏、框架和工具链。

## 更新已有安装

先保存表单，备份原安装目录和工作区。将新版解压到新的空目录，不要覆盖正在运行的缓存。保留旧 plugin/mcp.json 中自己的工作区和排除目录设置。首次配置脚本只会向本包的 mcp.json 添加 --workspace，不会修改任何工程。若 marketplace 列表已存在同名入口，请在原安装位置按备份进行更新，或先按照 codex plugin marketplace --help 移除原注册再添加新目录。不要删除工程或 studio-data。

## 数据和边界

- 工作区下的 studio-data 用于状态和草稿，部分设计、问题及发布记录位于所选 Mod 的 .modstudio 目录。不可把个人 mcp.json 和调试数据重新分发。
- 已有代码导入只提取可识别字段。卡池推断不等于游戏内实际激活。未保存的 AI 问题、清单与发布草稿只在当前面板内保留。
- 正式写入前核对预览。编译通过不等于游戏运行成功。在线翻译经确认后会向第三方发送待翻译文本。
- 许可证见 plugin/LICENSE、plugin/NOTICE.md 和 THIRD-PARTY-NOTICES.txt；知识库文本及游戏美术不适用统一的 MIT 许可。
