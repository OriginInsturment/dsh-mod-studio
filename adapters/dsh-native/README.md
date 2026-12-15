# 杀戮尖塔2创作台 · DSH 原生端

DSH 插件名为 `dsh-mod-studio`，插件项为 `mod-studio`，原生路由为 `/api/mod-studio`。DSH 直接加载 `index.js` 与 `client.js`。运行时不需要安装 Codex，也不需要 MCP 服务。

## 设计识别

在「设计文档 → 识别栏」选择 DSH 会话或 Codex CLI，核对发送清单后再确认。默认 DSH 会话使用宿主模型，要求宿主支持创建会话、限制工具、等待和读取结果。已在普通版 DeepSeek Harness 0.3.0-rc.2 验证。后台 CLI 使用本机已登录的 Codex CLI 和其配置的模型服务。使用 DSH 会话无需安装 Codex。

快速识别直接提取。深度识别分步理解、提取和核对，多 AI 分工分组提取后统一核对。每步可能创建新会话并产生费用。核实输出后再确认导入。取消后若遇到停止未确认，请先检查宿主会话，不要重复提交。

## 从源码构建

在源码包根目录执行，使用 Node.js 22 或更高版本以及支持 `--mtime` 的系统 `tar`：

```sh
npm ci --prefix adapters/codex
node scripts/studio.mjs build dsh
```

依赖锁仍在 `adapters/codex/`，用于安装共用构建工具，不要求先构建或安装另一端。旧命令 `node adapters/dsh-native/build-native.mjs` 转交上述根入口，旧的 `--baseline` 参数不再可用。

- 版本取根目录 `version.json` 的 `dsh` 项。1.1.7 在 1.1.6 的功能基础上提供双端独立构建与共享工程保护。
- 每轮在新的输出目录生成 `package/` 和 `dsh-mod-studio-<版本>.tgz`，拒绝覆盖非空目录。具体位置见根命令输出。
- 引擎、面板与主题由 `shared/build.mjs` 从同一份源码生成。仅对 DSH 自己的引擎副本重定向数据目录，保留原生路由、主题桥、对话草稿与 DSH 元数据。不读取旧包、另一端输出或个人安装目录。

## 原生端冒烟检查

在源码根目录执行，下方参数指向这次生成的包目录或 TGZ 解出的 `package/`：

```sh
node adapters/dsh-native/verify.mjs /path/to/package
```

验证进程使用临时数据目录和两个合成工程，直接加载包内入口、宿主和引擎。模拟 DSH 的配置、服务和槽位注册，检查工具权限、旧工程拒绝清除、路由、客户端注册、工程间切页恢复、过期预览拒写、改名后只删预设保留代码、删除角色不写其他卡牌。未连接真实 DSH 窗口，不代替原生界面、安装、编译或游戏验收。

## 使用边界

- 按需将 TGZ 作为本地 DSH 插件安装，不能同时启用两个同名版本。构建和验证不修改插件安装或用户配置。
- `mod_studio` 用于读取与预览，不接受 `write=true`；`mod_studio_write` 用于打开、创建、导入、同步或清除工程等。面板的「交给 AI」只创建草稿，需在对话中确认发送。
- 默认工作区为 `DSH_HOME/studio-workspace`，数据保存在其 `.studio` 子目录。可配置 `workspace`、`data` 和 `excludedRoots`。不要让两个宿主共用私有数据目录，也不要同时写入同一工程。操作说明见 [使用说明](docs/DETAIL.md)。
