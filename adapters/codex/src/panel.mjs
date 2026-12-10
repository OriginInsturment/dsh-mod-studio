import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps'
import { app, listDirectory } from './client-bridge.mjs'
import { StudioDirectoryPanel, zh, en } from '../.build/panel-upstream.mjs'

const mount = createRoot(document.getElementById('studio'))
function applyHostContext(context) {
  if (context?.theme) applyDocumentTheme(context.theme)
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables)
}
app.onhostcontextchanged = applyHostContext

async function start() {
try {
  await app.connect()
  applyHostContext(app.getHostContext())
  const locale = app.getHostContext()?.locale ?? 'zh-CN'
  const dictionary = locale.startsWith('zh') ? zh : en
  mount.render(createElement(StudioDirectoryPanel, {
    t: key => dictionary[key] ?? en[key] ?? key,
    directoryKind: async () => 'browse',
    listDirectory,
  }))
} catch (error) {
  mount.render(createElement('p', { role: 'alert' }, `创作台连接失败：${error.message}`))
}
}
start()
