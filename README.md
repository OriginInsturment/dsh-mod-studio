# AI Bridge · Codex 0.1.3 与 DSH 0.1.1

在 Codex 中委派给 DeepSeek Harness (DSH)，或从 DSH 请求本机 Codex CLI 工作。每个请求单独批准，默认启用纯文本聊天和文本 Skill。两个宿主使用自己的模型账户，可能产生费用。Codex 任务跟随本机 CLI 配置的模型服务，发送前核实该服务适合处理所选材料。插件只检查配置文件元数据，启动前逐项关闭并复核任务进程的 MCP 服务。连接只在本机，模型请求仍会离开本机。

[下载双端测试包与校验文件](installers/) · [返回创作台主分支](https://github.com/OriginInsturment/dsh-mod-studio/tree/main)

## 本地使用

环境为 Windows、Node.js 22.19+、普通版 DeepSeek Harness 桌面端（核心 0.3.0-rc.2）、已登录的本机 Codex CLI。此包不依赖 Tavlo。

1. DSH 端在 desktop 配置中加载 dsh-ai-bridge 的 TGZ 插件包，确认插件启用并重载 DSH。插件注册 bridge_to_codex 工具与 bridge-to-codex Skill。不要同时从两个配置启动同一用户的服务。
2. Codex 端将 ZIP 解压到固定目录，在包含 .agents 和 plugin 的目录下依次执行下列命令，重载后在新对话查看 bridge_to_dsh 工具。也可只把 node 和解压后 plugin/mcp.mjs 的绝对路径配置为 stdio MCP 命令与参数，二选一。仅配 MCP 时不会安装配套 Skill。
3. DSH 启动后打开用户主目录下的 .ai-bridge/panel.html。每次重载后重新打开此文件。它是本机管理入口，不要转发或提交该目录。请勿直接打开安装包内的静态模板。
4. 先在发起端要求查询 status，然后试用下方虚拟请求。面板核对方向、范围和正文后批准。使用同一个工程、编号和发起会话查询结果或取消。没有批准时不会发送模型请求。

~~~powershell
codex plugin marketplace add .
codex plugin add ai-bridge@ai-bridge-local
~~~

~~~json
{"action":"submit","id":"demo_review_001","project":"default","layer":"skill","target":"review","mode":"text","display":"background","request":"检查这个验收条件是否清晰：响应速度要快。"}
~~~

~~~json
{"action":"get","id":"demo_review_001","project":"default"}
~~~

## 选择方式

| 操作 | 行为 |
|---|---|
| chat / default | 单轮聊天。background 使用 DSH 无工具模型流或临时 Codex CLI。visible 使用独立 DSH 会话或持久 Codex CLI 线程。 |
| skill / review | 内置审查。也可读取配置允许的纯文本说明。不能代替执行依赖资源或脚本的 Skill。 |
| tool / bridge_status | mode 选 agent，display 选 direct，request 填字符串 "{}"。需先开启工具权限。此例查询状态，不消耗模型额度。 |
| agent 文件协作 | 需开启受限代理开关。发送明确配置的现有 UTF-8 文件，返回单文件提议；在面板复核新旧全文后单独确认替换。 |

get 查询，wait 最多约 15 秒，cancel 请求停止。pending 等待审批，preview 等待写入确认，unknown 表示结果无法确认，禁止自行重发。写入后检查 applied。每次新任务使用独立的 8–80 位 ASCII 字母、数字、下划线或连字符编号。面板提供执行范围、状态、结果、拒绝和取消。首次提交后在不同工程使用同一编号会被拒绝。

## 可选配置

插件启动时读取用户主目录 .ai-bridge/config.json。默认无需文件。修改后重载。示例仅示意，请改成自有的非敏感测试目录。

~~~json
{
  "projects":{"demo":{"root":"D:/BridgeDemo","files":["example.txt"]}},
  "dsh":{"skills":{"outline":{"provider":"example","source":"runtime","name":"outline","textOnly":true}},"tools":{}},
  "codex":{"skills":{"outline":"D:/BridgeSkills/outline/SKILL.md"},"tools":{
    "format":{"command":"D:/BridgeTools/demo.exe","args":["--stdio"],"tool":"format"}
  }}
}
~~~

- 两侧 tools 为本机独立 stdio MCP 外部服务映射。只配置自己信任的服务和工具，程序运行于本机用户权限下，可能产生真实写入，批准前核对命令和参数。不要在参数中放密钥。无法转发未公开的宿主内部或纯界面插件。
- 技能文件须为可独立使用的 Markdown，含 YAML 头。DSH 的运行时技能按来源和模型调用权限复核，按文件提供的描述由本机管理员显式授权。面板列出已配置别名，实际可用性在执行时检查。
- 受限代理由桥读取授权文件，再把内容交给无工具模型。支持最多 32 个现有文件、总计 512 KiB。只允许单文件替换，不开放任意 shell 或自动发布。不应配置凭据、私有记录、宿主配置或插件自身。写入前复核基线，极短的复核与替换间隙仍可能发生外部写入，请避免其他程序同时编辑。
- 持久线程提供会话编号，Codex Desktop 是否在侧栏收录由宿主决定。可见任务使用单独的空目录，系统清理临时目录可能影响续聊。用户接管前先停止任务并核对终态。DSH 无法禁用全部工具时会拒发。
- .ai-bridge 仅供当前受信账户使用。禁止对外开放、共享控制文件或把运行数据加入版本库。任务文件保存编号、摘要、来源、状态、会话编号和开关等元数据。重启后不恢复请求正文、文件预览与回复。宿主或模型提供方可另行保存对话。MCP 缺少稳定线程标识时，只能在原进程内查询，重启后用面板核对。服务不会自动重试。
- CLI 后台任务要有可用登录；模型列表来自本机缓存。未找到本地程序时可在宿主环境设置 AI_BRIDGE_CODEX_BIN 指向已安装的 codex.exe。进程取消不能保证外部程序的全部后代立即停止。

## 开发与验收

~~~powershell
node --test --test-isolation=none core.test.mjs test/*.test.mjs
node test/smoke.mjs
node test/pack-check.mjs
python build.py
~~~

验证包含模拟模型事件、本机 HTTP、MCP 标准输入输出、独立临时工程、插件注册与清理。已在普通版 DSH 与本机 Codex CLI 上验证双向文本任务。Codex Desktop 侧栏呈现、人工接管和第三方工具适配需单独验收。
