import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { app, listDirectory } from './client-bridge.mjs'
import { StudioDirectoryPanel, zh, en } from '../.build/panel-upstream.mjs'

const mount = createRoot(document.getElementById('studio'))

async function start() {
try {
  await app.connect()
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
