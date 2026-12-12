// Only proven exceptions get cheaper checks. In particular DSH bundles the
// Codex panel, host, generated client/server, shell, CSS and vendor assets.
const docs = new Set([
  'README.md', 'AI-START.md', 'AI-RULES.md', 'CHANGELOG-DUAL.md',
  'adapters/dsh-native/README.md', 'adapters/dsh-native/AI-DSH.md',
  'adapters/codex/README.md', 'adapters/codex/AI-Codex.md',
])
const dsh = new Set(['adapters/dsh-native/src/client-template.js', 'adapters/dsh-native/src/shim.mjs'])
const codex = new Set([
  'adapters/codex/src/main.mjs', 'adapters/codex/marketplace.json', 'adapters/codex/plugin.json',
  'adapters/codex/release/README-zh.md',
])
const shared = new Set([
  'semantic.js', 'design.js', 'client.js', 'docx.js',
  'adapters/codex/release/THIRD-PARTY-NOTICES.txt', // DSH adapts the same notice at packaging time.
  'adapters/codex/src/panel.mjs', 'adapters/codex/src/branding.mjs',
  'adapters/codex/src/equipment-catalog.mjs', 'adapters/codex/src/reader-bindings.mjs',
])
const pages = new Set([
  'ancients', 'character-links', 'character-model', 'code-highlight', 'content', 'content-catalog',
  'content-character', 'content-detail', 'content-editor', 'content-event', 'content-fields',
  'content-form', 'content-model', 'content-pools', 'content-terms', 'content-ui', 'design',
  'design-analysis', 'design-code', 'design-logic-graph', 'design-mechanism', 'design-model',
  'design-network', 'design-templates', 'design-ui', 'entity-evidence', 'entity-view', 'layout',
  'model', 'monsters', 'navigation', 'orbs', 'overview', 'pages', 'project-ui', 'prototype',
  'prototype-source', 'start', 'studio-icons', 'term-index', 'verify', 'workflows',
].map(name => 'adapters/codex/src/shell/' + name + '.mjs'))

function impact(path) {
  if (docs.has(path) || /^(?:adapters\/codex\/)?docs\/.+\.md$/.test(path)) return [0]
  if (dsh.has(path) || /^adapters\/dsh-native\/docs\/.+\.md$/.test(path)) return [1, 'dsh']
  if (codex.has(path)) return [1, 'codex']
  // These entry points also enforce the host-specific read/write contracts.
  if (path === 'adapters/dsh-native/src/entry.mjs') return [4, 'dsh']
  if (/^adapters\/codex\/src\/(?:server|config)\.mjs$/.test(path)) return [4, 'codex']
  if (path === 'adapters/codex/src/theme.css' ||
      /^adapters\/codex\/src\/shell\/(?:game-card|character|content|design|release|workflows|layout|project|prototype-source|proto-[^/]*)\.css$/.test(path)) return [2]
  if (shared.has(path) || pages.has(path) || /^(?:adapters\/codex\/)?knowledge\/.+\.md$/.test(path)) return [3]
  return [4]
}

function checksFor(changed, blocked) {
  const levels = new Set()
  const hosts = new Set()
  for (const path of changed) {
    const [level, host] = impact(path)
    levels.add(level)
    if (host) hosts.add(host)
    else if (level) {
      hosts.add('dsh')
      hosts.add('codex')
    }
  }
  const level = Math.max(0, ...levels)
  const targets = ['dsh', 'codex'].filter(host => hosts.has(host))
  const checks = []
  if (blocked) checks.push('先保全双方内容并解决冲突；禁止覆盖，解决后重新规划。')
  if (levels.has(0)) checks.push('核对说明、链接及未进入产物的依据。')
  if (levels.has(1)) checks.push('复核版本一致性和单端边界；涉及权限、数据或接口变化时升级至 L4。')
  if (levels.has(2)) checks.push('两端分别检查受影响页面、明暗主题及桌面布局。')
  if (level >= 3) checks.push(
    '共享全量回归；仅在源码、补丁、依赖锁、资源、工具链、测试和环境输入一致且有证据时复用。',
    '用隔离工程验证旧格式兼容、工程切换、改名后删除预设、删除角色不写入其他改动。',
  )
  if (level === 4) checks.push('核实实际依赖与来源、接口兼容、读写权限、数据隔离、迁移及回退；范围不清不得交付。')
  for (const host of targets) {
    const name = host === 'dsh' ? 'DSH' : 'Codex'
    checks.push(name + '：独立构建并记录包 SHA-256，核验启动、入口和受影响功能。')
    if (level >= 3) checks.push(name + '：完整回归，单独记录宿主权限、数据隔离和原生验收。')
  }
  return { level: 'L' + level, targets, checks }
}

// Two valid snapshots can still collide after combining independent additions.
// On Windows, e.g. "page" and "PAGE/view.mjs" cannot coexist on disk.
function collisions(paths) {
  const names = new Map()
  const result = new Set()
  for (const path of paths) {
    const key = path.normalize('NFC').toUpperCase()
    if (names.has(key)) result.add(names.get(key)).add(path)
    names.set(key, path)
  }
  for (const [key, path] of names) {
    for (let i = key.indexOf('/'); i !== -1; i = key.indexOf('/', i + 1)) {
      const parent = names.get(key.slice(0, i))
      if (parent) result.add(parent).add(path)
    }
  }
  return result
}

function fingerprints(table, label) {
  if (!table || ![Object.prototype, null].includes(Object.getPrototypeOf(table))) {
    throw new TypeError(label + ': expected a file fingerprint table')
  }
  const snapshot = new Map()
  for (const [path, hash] of Object.entries(table)) {
    if (/[\\:*?"<>|\x00-\x1f]/.test(path) || path.split('/').some(part => !part || /[. ]$/.test(part))) {
      throw new TypeError(label + ': invalid relative path: ' + path)
    }
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) {
      throw new TypeError(label + ': invalid SHA-256: ' + path)
    }
    snapshot.set(path, hash.toLowerCase())
  }
  const duplicates = collisions(snapshot.keys())
  if (duplicates.size) throw new TypeError(label + ': conflicting paths: ' + [...duplicates].join(', '))
  return snapshot
}

// Read-only. Each input is a complete path -> SHA-256 snapshot, never a patch.
// Missing keys mean absence; no target means compare the disk to its own base.
export function planUpdate(base, current, options = {}) {
  const origin = fingerprints(base, 'base')
  const disk = fingerprints(current, 'current')
  const target = options.incoming === undefined ? origin : fingerprints(options.incoming, 'incoming')
  const paths = new Set([...origin.keys(), ...disk.keys(), ...target.keys()])
  const result = { changed: [], conflicts: [], local: [], incoming: [], applied: [] }
  const status = new Map()
  const merged = new Set(disk.keys())
  for (const path of [...paths].sort()) {
    const before = origin.get(path), here = disk.get(path), there = target.get(path)
    if (here === before && there === before) continue
    if (here === there) status.set(path, 'applied')
    else if (there === before) status.set(path, 'local')
    else if (here === before) {
      status.set(path, 'incoming')
      if (there === undefined) merged.delete(path)
      else merged.add(path)
    } else status.set(path, 'conflicts')
  }
  if (target !== origin) {
    for (const path of collisions(merged)) status.set(path, 'conflicts')
  }
  for (const [path, group] of status) {
    result[group].push(path)
    if (group !== 'applied') result.changed.push(path)
  }
  const blocked = result.conflicts.length > 0
  return { ...checksFor(result.changed, blocked), ...result, blocked }
}
