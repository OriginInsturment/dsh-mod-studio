// DSH 原生版 AppBridge 垫片：共享面板通过同源路由与宿主通信。
// 不依赖 Codex；「交给 AI」把资料放进当前 DSH 工作区的新对话草稿。
export class App {
  async connect() {}
  getHostContext() {
    return {
      locale: window.__studioLocale || 'zh-CN',
      theme: window.__studioTheme || 'dark',
    }
  }
  async updateModelContext({ content = [] } = {}) {
    const text = content.filter(part => part?.type === 'text').map(part => part.text).join('\n').trim()
    if (text) window.__studioContext = [window.__studioContext, text].filter(Boolean).join('\n').slice(-40000)
    return { accepted: true }
  }
  async sendMessage({ content = [] } = {}) {
    const parts = content.filter(part => part?.type === 'text').map(part => part.text)
    const text = [window.__studioContext, ...parts].filter(Boolean).join('\n\n')
    const result = await this.openDraft(text)
    window.__studioContext = ''
    return result
  }
  // The author selected precisely these documents. Never prepend unrelated
  // chat context or pass this through updateModelContext's rolling buffer.
  async sendExtraction(text) {
    const bridge = window.__studioAI
    if (typeof bridge?.sendExtraction !== 'function') throw Error('DSH 无法确认独立提取草稿，请重新加载创作台。')
    const result = await bridge.sendExtraction(text)
    if (result?.accepted !== true || result?.draft !== true || result?.isError) throw Error('DSH 未确认提取草稿，请检查目标对话。')
    return { isError: false, accepted: true, draft: true }
  }
  async openDraft(text) {
    const bridge = window.__studioAI
    if (!bridge || typeof bridge.send !== 'function') throw Error('DSH 原生版未连接到会话，请复制下方内容到对话。')
    const result = await bridge.send(text)
    if (result?.accepted === false) throw Error('DSH 会话未接受草稿，请复制下方内容到对话。')
    return { isError: false, accepted: true, draft: true }
  }
  async callServerTool(message) {
    const response = await window.parent.fetch(new URL('api/mod-studio', window.parent.document.baseURI), {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(message),
    })
    const data = await response.json()
    return {
      structuredContent: data,
      isError: !response.ok,
      content: [{ type: 'text', text: data.body?.error?.message || '' }],
    }
  }
}
export function applyDocumentTheme(value) {
  document.documentElement.dataset.theme = value
}
export function applyHostStyleVariables() {}
