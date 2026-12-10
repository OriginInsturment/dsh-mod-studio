import { App } from '@modelcontextprotocol/ext-apps'
import { createElement, useEffect, useState } from 'react'
import { studioName, studioVersion } from './branding.mjs'

export const app = new App({ name: studioName, version: studioVersion })
let imageRevision = 0

export async function callTool(name, args) {
  const result = await app.callServerTool({ name, arguments: args })
  if (result.isError || !result.structuredContent) {
    const text = result.content?.find(item => item.type === 'text')?.text
    throw new Error(text || '无法连接创作台后端。')
  }
  return result.structuredContent
}

export async function callStudio(action, payload) {
  const reply = await app.callServerTool({ name: 'creation_studio_action', arguments: { action, payload } })
  const result = reply.structuredContent
  if (!result || typeof result.status !== 'number') throw new Error(reply.content?.find(item => item.type === 'text')?.text || '创作台请求失败。')
  if (result.status < 400 && ['state', 'scan', 'set-project', 'clear-project', 'save-drafts', 'sync'].includes(action)) {
    imageRevision++
    resolvedMedia.clear()
    app.updateModelContext({ content: [{ type: 'text', text: JSON.stringify({ studio: 'dsh-mod-studio', projectRoot: result.body.root, action, persisted: true }) }] }).catch(() => {})
  }
  return { status: result.status, ok: result.status < 400, json: async () => result.body }
}

export async function listDirectory(path, signal, purpose = 'project') {
  const response = await callStudio('directory-list', { path, purpose })
  signal?.throwIfAborted()
  const result = await response.json()
  if (!response.ok) throw new Error(result.error?.message || '无法读取目录。')
  return result
}

const mediaPrefix = 'studio-preview:'
const resolvedMedia = new Map()

export function imageToken(kind, value, projectRoot) {
  return mediaPrefix + encodeURIComponent(JSON.stringify({ kind, value, projectRoot, ...(kind === 'asset' ? { revision: imageRevision } : {}) }))
}

function loadImage(token) {
  if (!resolvedMedia.has(token)) {
    const { revision, ...args } = JSON.parse(decodeURIComponent(token.slice(mediaPrefix.length)))
    const request = callTool('creation_studio_image', args).then(data => data.url, () => {
      resolvedMedia.delete(token)
      return ''
    })
    resolvedMedia.set(token, request)
  }
  return resolvedMedia.get(token)
}

function StudioMedia({ element, options, token, background, children }) {
  const [media, setMedia] = useState(null)
  useEffect(() => {
    let active = true
    loadImage(token).then(url => { if (active) setMedia({ token, url }) })
    return () => { active = false }
  }, [token])
  const url = media?.token === token ? media.url : ''
  const props = { ...options }
  if (background) {
    props.style = { ...props.style, backgroundImage: props.style.backgroundImage.replace(token, url) }
  } else {
    props.src = url || undefined
  }
  return createElement(element, props, ...children)
}

export function studioElement(element, props, ...children) {
  if (typeof element === 'string' && props) {
    const marker = typeof props.src === 'string' && props.src.startsWith(mediaPrefix) ? props.src : null
    const background = props.style?.backgroundImage?.match(/studio-preview:[^"')]+/)?.[0]
    if (marker || background) {
      const { key, ...options } = props
      return createElement(StudioMedia, { key, element, options, token: marker || background, background: !marker, children })
    }
  }
  return createElement(element, props, ...children)
}
