# Codex 接手

先读根 AI-START.md。专属入口为 src/main.mjs、src/server.mjs、src/config.mjs、plugin.json、marketplace.json 与 release/。**此目录下的宿主、面板、引擎变换、样式和知识内容也被 DSH 使用。**

1. 优先运行根 `npm run build:codex`。只有真实接入问题才需要改代码。不要依赖本机 dist 或复制 DSH TGZ。历史的 `node build.mjs --workspace ...` 用于明确授权的本机安装准备，不是双端打包入口。
2. 检查 ZIP 含 .agents、便携 mcp.json 和 configure.mjs；不得绑入个人路径或排除列表。verify-portable.mjs 在独立副本运行配置，核对 5 个工具、版本化面板、83 篇教程和共用业务冒烟。
3. 页面变化另用 verify-ui.mjs；设置 PLAYWRIGHT_MODULE 和 STUDIO_VERIFY_DIST 为绝对路径，后者指向本轮 codex/unpacked。推荐先跑 `node verify-ui.mjs --suite upgrade115`。只用临时工程。侧栏热更新、真实编译和游戏运行不能从浏览器测试推断。
