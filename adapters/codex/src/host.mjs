import { readFile, realpath, readdir, stat, mkdir } from 'node:fs/promises'
import path from 'node:path'

const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
const frameNames = new Set(['attack', 'skill', 'power', 'ancient', 'quest', 'default', 'banner', 'ancient-banner', 'card-default', 'power-default'])
const MAX_IMAGE = 8 * 1024 * 1024

function within(root, candidate) {
  const relative = path.relative(root, candidate)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}
async function readJson(file) {
  try { return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}
async function closestReal(candidate) {
  try { return await realpath(candidate) }
  catch (error) {
    if (error.code !== 'ENOENT' || path.dirname(candidate) === candidate) throw error
    return path.join(await closestReal(path.dirname(candidate)), path.basename(candidate))
  }
}

export async function createHost({ workspace, data, excludedRoots = [], previewFrames }, loadStudio) {
  const workspaceRoot = await realpath(workspace)
  const dataRoot = await closestReal(path.resolve(data))
  const excluded = excludedRoots.map(value => path.resolve(value))
  function checkExcluded(candidate, scanning = false) {
    if (excluded.some(root => within(root, candidate) || (scanning && within(candidate, root)))) {
      throw new Error('This directory is excluded from Creation Studio.')
    }
  }
  async function workspacePath(input, strict = false) {
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('Enter an absolute workspace path.')
    checkExcluded(path.resolve(input), strict)
    const resolved = await realpath(input)
    checkExcluded(resolved, strict)
    if (!within(workspaceRoot, resolved) || within(dataRoot, resolved) || (strict && resolved === workspaceRoot)) {
      throw new Error('Choose a project or document inside the authorized workspace.')
    }
    if (strict && !(await stat(resolved)).isDirectory()) throw new Error('Choose an actual project directory, not a file.')
    return resolved
  }
  async function sourcePath(input) {
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('Enter an absolute game source path.')
    checkExcluded(path.resolve(input), true)
    let resolved = await realpath(input)
    if (path.basename(resolved).toLowerCase() === 'project.godot') resolved = path.dirname(resolved)
    checkExcluded(resolved, true)
    const marker = await realpath(path.join(resolved, 'project.godot'))
    checkExcluded(marker)
    if (!within(resolved, marker)) throw new Error('Game source marker is outside the selected source directory.')
    return resolved
  }
  // Validate saved selections before the upstream load can scan a directory.
  if (!within(workspaceRoot, dataRoot) || dataRoot === workspaceRoot) throw new Error('Data must be in a separate workspace subdirectory.')
  checkExcluded(dataRoot)
  await mkdir(dataRoot, { recursive: true })
  async function guardData(file) {
    if (!within(dataRoot, await closestReal(file))) throw new Error('Saved data path leaves the workspace data directory.')
    return file
  }
  const selected = await readJson(await guardData(path.join(dataRoot, 'mod-studio', 'state.json')))
  if (selected?.root) await workspacePath(selected.root, true)
  const mounted = await readJson(await guardData(path.join(dataRoot, 'source-area.json')))
  if (mounted?.sourcePath) await sourcePath(mounted.sourcePath)
  const draftDir = await guardData(path.join(dataRoot, 'mod-studio', 'drafts'))
  const draftFiles = await readdir(draftDir).catch(error => { if (error.code === 'ENOENT') return []; throw error })
  for (const file of draftFiles.filter(name => name.endsWith('.json'))) await readJson(await guardData(path.join(draftDir, file)))

  process.env.DSH_HOME = dataRoot
  const { apply } = await loadStudio()
  const routes = new Map()
  let tool
  apply({
    inject(services, install) {
      install({
        effect(register) { register() },
        get(name) { if (name === 'directoryPicker') return { capability: () => ({ kind: 'browse' }) } },
        connection: { fetch: { register(route) { routes.set(route.path, route.fetch) } } },
        tools: { register(value) { tool = value } },
        systemPrompt: { context() {} },
      })
    },
  })
  const api = routes.get('/api/mod-studio')
  const assetRoute = routes.get('/api/mod-studio/asset')
  const frameRoute = routes.get('/api/mod-studio/frame')
  if (!api || !assetRoute || !tool) throw new Error('Upstream Host is missing required routes or the mod_studio tool.')
  let queue = Promise.resolve()
  const serial = operation => {
    const result = queue.then(operation)
    queue = result.catch(() => {})
    return result
  }
  async function state() {
    const response = await api(new Request('http://studio.invalid/api/mod-studio', { method: 'POST', body: '{"action":"state"}' }))
    return response.json()
  }
  await state() // Wait for upstream's initial load before exposing model operations.

  async function listDirectory(input) {
    const folder = await workspacePath(input || workspaceRoot)
    const entries = []
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const target = path.join(folder, entry.name)
      try { await workspacePath(target); entries.push({ name: entry.name, path: target }) } catch {}
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    const crumbs = []
    for (let current = folder; ; current = path.dirname(current)) {
      crumbs.unshift({ name: path.basename(current), path: current })
      if (current === workspaceRoot) break
    }
    return { path: folder, entries, crumbs, truncated: false }
  }
  async function guardDocument(input) {
    const current = await state()
    const target = path.isAbsolute(input) ? input : path.resolve(current.root || workspaceRoot, input)
    await workspacePath(target)
  }
  async function guardCreate(args) {
    args.parentDir = await workspacePath(args.parentDir)
    const folder = String(args.folderName || args.modId || '').trim()
    if (folder && folder !== '.' && folder !== '..' && !/[\\/:]/.test(folder)) {
      const target = path.join(args.parentDir, folder)
      if (await stat(target).catch(error => { if (error.code !== 'ENOENT') throw error })) await workspacePath(target, true)
    }
    if (args.gameInstall) checkExcluded(path.resolve(args.gameInstall), true)
  }
  async function dispatchNow(action, payload = {}) {
    if (typeof action !== 'string' || !payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid studio action or payload.')
    const args = { ...payload, action }
    const scopedActions = new Set(['project-settings', 'save-drafts', 'clear-project', 'scan', 'sync', 'assets', 'read-doc', 'localize', 'translate-localization', 'create-enum', 'parse-design', 'import-presets', 'preview-generation'])
    if (scopedActions.has(action)) {
      const current = await state()
      if (typeof args.projectRoot !== 'string' || args.projectRoot !== current.root) return {
        status: 409, body: { ok: false, error: { code: 'mod-studio/project-changed', message: 'The selected project changed. Reload the studio before retrying.' } },
      }
    }
    if (action === 'directory-list') return { status: 200, body: { ok: true, ...(await listDirectory(args.path)) } }
    if (action === 'set-project') args.root = await workspacePath(args.root, true)
    if (action === 'create-project') await guardCreate(args)
    if (action === 'source-configure') args.path = args.path ? await sourcePath(args.path) : ''
    if (['read-doc', 'read-external-doc', 'parse-design'].includes(action) && args.path) await guardDocument(args.path)
    const response = await api(new Request('http://studio.invalid/api/mod-studio', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args),
    }))
    const body = await response.json()
    if (action === 'project-defaults' && body.ok) body.defaultParent = workspaceRoot
    return { status: response.status, body }
  }
  async function agentNow(input) {
    const args = { ...input }
    if (args.action === 'open') {
      args.project = await workspacePath(args.project, true)
      if (args.source) args.source = await sourcePath(args.source)
    }
    if (args.action === 'create') await guardCreate(args)
    if (['parse', 'import'].includes(args.action) && args.path) await guardDocument(args.path)
    return tool.execute(args, { signal: new AbortController().signal })
  }
  async function imageNow(kind, value, projectRoot) {
    if (!['frame', 'asset'].includes(kind) || typeof value !== 'string') throw new Error('Invalid image request.')
    let response
    if (kind === 'frame') {
      if (!frameNames.has(value)) return { url: '' }
      if (previewFrames) {
        const file = path.join(previewFrames, value + '.png')
        if ((await stat(file)).size > MAX_IMAGE) throw new Error('Image exceeds 8 MiB.')
        return { url: 'data:image/png;base64,' + (await readFile(file)).toString('base64') }
      }
      response = await frameRoute(new Request('http://studio.invalid/api/mod-studio/frame?type=' + encodeURIComponent(value)))
    } else {
      const current = await state()
      if (!current.root || current.root !== projectRoot) return { url: '' }
      const cleaned = value.replace(/^res:\/\//, '').replace(/^\/+/, '')
      const file = await workspacePath(path.resolve(current.root, cleaned))
      if (!within(current.root, file)) throw new Error('Image is outside the selected project.')
      if ((await stat(file)).size > MAX_IMAGE) throw new Error('Image exceeds 8 MiB.')
      response = await assetRoute(new Request('http://studio.invalid/api/mod-studio/asset?path=' + encodeURIComponent(value)))
    }
    const mimeType = response.headers.get('content-type')?.split(';')[0]
    if (!response.ok || !mediaTypes.has(mimeType)) return { url: '' }
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length > MAX_IMAGE) throw new Error('Image exceeds 8 MiB.')
    return { url: 'data:' + mimeType + ';base64,' + bytes.toString('base64') }
  }
  return {
    dispatch: (action, payload) => serial(() => dispatchNow(action, payload)),
    agent: args => serial(() => agentNow(args)),
    image: (...args) => serial(() => imageNow(...args)),
    parameters: tool.parameters,
  }
}
