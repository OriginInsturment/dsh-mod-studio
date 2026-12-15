# DSH 接手

先读根 AI-START.md。专属代码是本目录的 src/entry.mjs、src/shim.mjs、src/client-template.js 和原生打包。两端共用的动作从 shared/contracts.mjs 导入；原生 clear 另有工程身份保护。

1. 根目录执行 `npm run build:dsh`。不需要 Codex 成品、安装目录或旧 TGZ，禁止指定 --baseline。公共源码的实际位置见 AI-RULES.md。
2. 核对 TGZ 中 package/ 内容、版本、数据根和只读操作；verify.mjs 在隔离进程模拟 DSH 注册并验证真实插件入口和路由。普通「交给 AI」只创建草稿。普通 DSH 的单项和批量 AI 写入使用原生会话或手选的本机 CLI，不应自动换端。先确认发送材料，再核对差异并确认写入。设计识别经确认后自动执行，核对任务编号、完成状态和最终回复。真正的 DSH 桌面窗口需独立验收。
3. 发现共性问题交共同集成人处理，不在 shim 中复制业务。普通用户更新正式 DSH 使用官方发布包。
