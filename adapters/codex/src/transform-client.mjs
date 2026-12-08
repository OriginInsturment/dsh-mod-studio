import { studioName } from './branding.mjs'

function replaceOne(source, pattern, replacement, label) {
  let count = 0
  const output = source.replace(pattern, (...args) => { count++; return typeof replacement === 'function' ? replacement(...args) : replacement })
  if (count !== 1) throw new Error('Unsupported upstream client anchor: ' + label + ' (' + count + ')')
  return output
}

export function transformClient(input) {
  const source = input.replace(/\r\n/g, '\n')
  const start = source.indexOf("    const NS = 'modStudio'")
  const end = source.lastIndexOf("    return {\n      inject: ['slots', 'locale'],")
  if (start < 0 || end <= start || !source.includes('function assetUrl(relative)')) throw new Error('Unsupported upstream client wrapper anchor.')
  let body = source.slice(start, end)
  body = replaceOne(body, /const PROJECT_ACTIONS = new Set\(\[/g,
    "const PROJECT_ACTIONS = new Set(['project-settings', ", 'scoped actions')
  body = replaceOne(body, /api\('project-settings', settings\)/g,
    "api('project-settings', { ...settings, projectRoot: state.project.root })", 'settings project identity')
  body = replaceOne(body, /return new URL\(\x60api\/mod-studio\/asset\?path=\$\{encodeURIComponent\(clean\)\}\x60, document.baseURI\).href/g,
    "return imageToken('asset', clean, ACTIVE_PROJECT_ROOT)", 'asset')
  body = replaceOne(body, /return new URL\(\x60api\/mod-studio\/frame\?type=\$\{encodeURIComponent\(frame\)\}\x60, document.baseURI\).href/g,
    "return imageToken('frame', frame)", 'frame')
  body = replaceOne(body, /await fetch\(new URL\(API, document.baseURI\).href, \{[\s\S]*?\n        \}\)/g,
    'await callStudio(action, { ...(PROJECT_ACTIONS.has(action) ? { projectRoot: ACTIVE_PROJECT_ROOT } : {}), ...(payload || {}) })', 'api')
  return [
    "import * as React from 'react'",
    "import { studioElement as h, callStudio, imageToken } from './client-bridge.mjs'",
    'const { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } = React',
    body,
    `zh.title = ${JSON.stringify(studioName)}; en.title = 'Slay the Spire 2 Creation Studio'`,
    "zh['noProject.body'] = '选择包含 project.godot 和 .csproj 的文件夹。草稿保存在当前工作区；按下「同步到代码」后才写入工程。'",
    "en['noProject.body'] = 'Choose the folder containing project.godot and .csproj. Drafts are saved in this workspace; explicit Sync writes code to the project.'",
    'export { StudioDirectoryPanel, zh, en }',
  ].join('\n')
}

