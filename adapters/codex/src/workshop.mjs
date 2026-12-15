/**
 * Steam Workshop helpers for Creation Studio.
 *
 * `prepare` stores the VDF, preview and README under `.modstudio/workshop`.
 * Codex also uses the shared workspace lock. `publish` runs steamcmd with an
 * explicit argument list (no shell) and records the result in the same
 * directory. No password is ever read, stored or passed around.
 */
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile, rename, lstat, realpath, stat } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { WORKSHOP_APP_ID } from '../../../scaffold.js'
import { readProjectTargets, resolveGameInstall } from './version-check.mjs'
import { inspectRelease, requireRelease, verifyReleaseCopy } from './debug-capabilities.mjs'
import { withWorkspaceLock } from './review-store.mjs'

const MAX_PREVIEW = 8 * 1024 * 1024
const MAX_STEAMCMD_OUTPUT = 64 * 1024
const PUBLISH_TIMEOUT = 180000
const PUBLISH_TAIL_LINES = 40
const VISIBILITY = { public: '0', friends: '1', private: '2', unlisted: '3' }
const IMAGE_EXTENSION = /\.(?:png|jpe?g)$/i

const within = (root, candidate) => {
  const relative = path.relative(root, candidate)
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
}
const optional = file => lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error })
const stringArgument = (value, max, label) => {
  if (value == null) return ''
  if (typeof value !== 'string') throw Error(label + '必须是文本。')
  if (value.length > max) throw Error(label + '过长（最多 ' + max + ' 个字符）。')
  return value
}
const normalizeId = value => {
  const raw = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value
  const text = stringArgument(raw, 32, '创意工坊 ID').trim()
  if (!text) return ''
  if (!/^\d{5,20}$/.test(text)) throw Error('创意工坊已发布 ID 必须是数字。')
  return text
}

/** Search PATH, Steam install folders and the game install parents for steamcmd. */
export async function detectSteamcmd(gameInstall = '') {
  const exe = process.platform === 'win32' ? 'steamcmd.exe' : 'steamcmd'
  const candidates = []
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (path.isAbsolute(dir)) candidates.push(path.join(dir, exe))
  }
  const programDirs = process.platform === 'win32'
    ? [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(value => typeof value === 'string' && value)
    : []
  for (const base of programDirs) {
    candidates.push(path.join(base, 'Steam', exe))
    candidates.push(path.join(base, 'Steam', 'steamcmd', exe))
  }
  for (const name of ['STEAM_PATH', 'STEAM_ROOT']) {
    const base = process.env[name]
    if (typeof base === 'string' && path.isAbsolute(base)) {
      candidates.push(path.join(base, exe))
      candidates.push(path.join(base, 'steamcmd', exe))
    }
  }
  if (typeof gameInstall === 'string' && path.isAbsolute(gameInstall)) {
    let current = path.resolve(gameInstall)
    for (let depth = 0; depth < 5; depth += 1) {
      candidates.push(path.join(current, exe))
      candidates.push(path.join(current, 'steamcmd', exe))
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  const seen = new Set()
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue
    seen.add(candidate)
    const info = await optional(candidate)
    if (info && (info.isFile() || info.isSymbolicLink())) return candidate
  }
  return ''
}

function workshopFile(root) {
  const dir = path.join(root, '.modstudio', 'workshop')
  return { dir, state: path.join(dir, 'state.json') }
}
async function guardWorkshopDir(root, { create = false } = {}) {
  const { dir, state: file } = workshopFile(root)
  const realRoot = await realpath(root)
  const base = path.join(root, '.modstudio')
  const baseInfo = await optional(base)
  if (baseInfo && (!baseInfo.isDirectory() || baseInfo.isSymbolicLink())) throw Error('.modstudio 不是普通文件夹，无法保存创意工坊文件。')
  if (create) await mkdir(dir, { recursive: true })
  const realDir = await realpath(dir).catch(() => '')
  if (!realDir) {
    // The workshop folder is created lazily; a read before the first prepare is valid.
    if (create) throw Error('无法创建创意工坊数据目录。')
    return { dir: null, state: file }
  }
  if (path.relative(realRoot, realDir) !== path.join('.modstudio', 'workshop')) {
    throw Error('创意工坊数据目录离开了工程目录，已拒绝访问。')
  }
  return { dir: realDir, state: file }
}
async function readWorkshopState(root) {
  const { dir, state: file } = await guardWorkshopDir(root)
  if (!dir) return {}
  const info = await optional(file)
  if (!info) return {}
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw Error('创意工坊状态文件不是普通文件。')
  const value = await readFile(file, 'utf8').then(text => JSON.parse(text.replace(/^\uFEFF/, '')), () => null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}
async function writeWorkshopFile(file, content) {
  const temp = file + '.' + randomUUID() + '.tmp'
  await writeFile(temp, content, { flag: 'wx' })
  await rename(temp, file)
}
async function writeWorkshopState(root, patch) {
  const { state: file } = await guardWorkshopDir(root, { create: true })
  const current = await readWorkshopState(root)
  const next = { ...current, ...patch, version: 1, appId: WORKSHOP_APP_ID, updatedAt: new Date().toISOString() }
  const temp = file + '.' + randomUUID() + '.tmp'
  await writeFile(temp, JSON.stringify(next, null, 2), { flag: 'wx' })
  await rename(temp, file)
  return next
}

async function contentCandidates(root, project, gameInstall) {
  const list = []
  const modId = typeof project?.modId === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(project.modId) ? project.modId : ''
  if (gameInstall && modId) list.push({ path: path.join(gameInstall, 'mods', modId), label: '游戏 mods/' + modId, kind: 'game' })
  for (const relative of ['dist', 'build', 'publish', 'export', 'out', 'bin/ExportRelease']) {
    list.push({ path: path.join(root, ...relative.split('/')), label: '工程 ' + relative, kind: 'project' })
  }
  const result = []
  const seen = new Set()
  for (const entry of list) {
    if (seen.has(entry.path)) continue
    seen.add(entry.path)
    const info = await stat(entry.path).catch(() => null)
    if (info?.isDirectory()) result.push({ ...entry, exists: true })
  }
  return result
}

const resRelative = value => {
  const text = String(value ?? '').trim()
  if (!/^res:\/\//i.test(text)) return ''
  const relative = text.replace(/^res:\/\//i, '').replace(/^\/+/, '').replace(/\\/g, '/')
  const parts = relative.split('/')
  if (!relative || parts.some(part => !part || part === '.' || part === '..')) return ''
  return relative
}
async function previewCandidates(root, state) {
  const items = Array.isArray(state?.scan?.items) ? state.scan.items : []
  const list = []
  const seen = new Set()
  const push = (relative, label, source) => {
    if (!relative || seen.has(relative) || list.length >= 16 || !IMAGE_EXTENSION.test(relative)) return
    seen.add(relative)
    list.push({ path: path.join(root, ...relative.split('/')), relative, label, source })
  }
  for (const item of items) {
    if (!['card', 'cardBase', 'character', 'relic', 'power'].includes(item?.kind)) continue
    for (const key of ['portrait', 'background', 'icon', 'bigIcon']) {
      const relative = resRelative(item?.[key])
      if (relative) push(relative, (item.className || item.kind) + ' · ' + key, 'scan')
    }
  }
  for (const name of ['preview.png', 'preview.jpg', 'preview.jpeg', 'icon.png', 'icon.jpg', 'icon.jpeg']) {
    push(name, '工程根目录 ' + name, 'asset')
  }
  const result = []
  for (const entry of list) {
    const info = await stat(entry.path).catch(() => null)
    if (info?.isFile()) result.push(entry)
  }
  return result
}

async function resolveContentFolder({ root, gameInstall, project, contentPath, args, checked }) {
  const raw = stringArgument(args?.contentDir, 500, '内容目录').trim()
  if (raw) {
    if (!path.isAbsolute(raw)) throw Error('内容目录必须是绝对路径。')
    const resolved = await realpath(raw).catch(() => '')
    const info = resolved ? await stat(resolved).catch(() => null) : null
    if (!info?.isDirectory()) throw Error('内容目录不存在或不是文件夹。')
    if (checked && (path.resolve(raw) !== resolved || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(raw))) {
      throw Error('内容目录路径已改变或包含链接，请重新选择。')
    }
    const realRoot = await realpath(root)
    if (resolved === realRoot) throw Error('不能把工程根目录作为上传内容。')
    const relative = path.relative(realRoot, resolved)
    if (relative && within(realRoot, resolved)) {
      const normalized = relative.split(path.sep).join('/')
      if (/^(?:\.modstudio|\.git|\.godot)(?:\/|$)/i.test(normalized)) throw Error('不能上传创作台或版本控制数据目录。')
      if (typeof contentPath === 'function') await contentPath(resolved, root)
      return resolved
    }
    if (gameInstall) {
      const mods = path.join(await realpath(gameInstall).catch(() => gameInstall), 'mods')
      const realMods = await realpath(mods).catch(() => mods)
      if (checked && (realMods !== mods || resolved !== path.join(mods, project.modId || ''))) {
        throw Error('游戏目录必须是当前 Mod 的真实部署路径。')
      }
      const inMods = path.relative(realMods, resolved)
      if (inMods && within(realMods, resolved)) return resolved
    }
    throw Error('内容目录必须位于工程内，或游戏的 mods 目录中。')
  }
  const candidates = await contentCandidates(root, project, gameInstall)
  if (!candidates.length) throw Error('未找到可上传的内容目录：请先编译，或在“内容目录”中填写游戏 mods 下的工程目录。')
  if (!checked) return candidates[0].path
  return resolveContentFolder({ root, gameInstall, project, contentPath, args: { contentDir: candidates[0].path }, checked })
}

async function resolvePreview({ root, gameInstall, state, args }) {
  const raw = stringArgument(args?.previewFile, 500, '预览图').trim()
  if (raw) {
    if (!path.isAbsolute(raw)) throw Error('预览图必须是绝对路径。')
    const resolved = await realpath(raw).catch(() => '')
    const info = resolved ? await stat(resolved).catch(() => null) : null
    if (!info?.isFile()) throw Error('预览图不存在或不是文件。')
    if (state?.nativeDsh !== true && path.normalize(raw) !== resolved) throw Error('预览图路径已改变或包含链接，请重新选择。')
    if (!IMAGE_EXTENSION.test(resolved)) throw Error('预览图只支持 PNG 或 JPG 格式。')
    if (info.size > MAX_PREVIEW) throw Error('预览图不能超过 8 MiB。')
    const realRoot = await realpath(root)
    let allowed = within(realRoot, resolved)
    if (!allowed && gameInstall) allowed = within(await realpath(gameInstall).catch(() => gameInstall), resolved)
    if (!allowed) throw Error('预览图必须位于工程内或游戏安装目录中。')
    return resolved
  }
  const candidates = await previewCandidates(root, state)
  if (!candidates.length) throw Error('未找到预览图：请把 PNG/JPG 放到工程根目录或内容插画目录，或手动填写路径。')
  if (state?.nativeDsh === true) return candidates[0].path
  return resolvePreview({ root, gameInstall, state, args: { previewFile: candidates[0].path } })
}

function vdfString(value) {
  return '"' + String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t') + '"'
}
const vdfPath = value => String(value ?? '').replace(/\\/g, '/')
function vdfText({ publishedFileId, contentFolder, previewFile, title, description, visibility, tags }) {
  const lines = ['"workshopitem"', '{']
  const field = (key, value) => lines.push('\t' + vdfString(key) + '\t\t' + vdfString(value))
  field('appid', WORKSHOP_APP_ID)
  if (publishedFileId) field('publishedfileid', publishedFileId)
  field('contentfolder', vdfPath(contentFolder))
  field('previewfile', vdfPath(previewFile))
  field('title', title)
  field('description', description)
  field('visibility', visibility)
  if (tags.length) {
    lines.push('\t"tags"', '\t{')
    tags.forEach((tag, index) => lines.push('\t\t' + vdfString(String(index)) + '\t\t' + vdfString(tag)))
    lines.push('\t}')
  }
  lines.push('}', '')
  return lines.join('\n')
}

function quoteArg(value) {
  const text = String(value)
  return /[\s"]/.test(text) ? '"' + text.replace(/"/g, '\\"') + '"' : text
}
function steamCommand(steamcmd, account, vdf) {
  return [quoteArg(steamcmd || 'steamcmd'), '+login', account ? quoteArg(account) : '<account>', '+workshop_build_item', quoteArg(vdf), '+quit'].join(' ')
}
const copyNotice = '手动上传只使用本次副本。若改动副本、预览图或上传配置，请重新生成上传文件。'
function readmeText({ vdf, contentFolder, preview, account, checked }) {
  return [
    'StS2 Creation Studio · Steam 创意工坊上传说明',
    '',
    '应用 ID：' + WORKSHOP_APP_ID,
    '上传配置：' + vdf,
    '内容目录：' + contentFolder,
    '预览图：' + preview,
    ...(checked ? [copyNotice] : []),
    '',
    '1. 安装 SteamCMD：https://developer.valvesoftware.com/wiki/SteamCMD',
    '2. 首次使用请先在命令行登录（密码只输入在 SteamCMD 控制台，创作台不保存密码）：',
    '   steamcmd +login ' + (account || '<账号>'),
    '3. 上传或更新：',
    '   ' + steamCommand('steamcmd', account, vdf),
    '',
    checked ? '手动上传完成后，请到创意工坊核对物品 ID 并回填到创作台。' : '上传完成后，创意工坊物品 ID 会写入 .modstudio/workshop/state.json。',
    '创作台不会保存密码；账号名只用于拼接 steamcmd 命令。',
    '',
  ].join('\n')
}

const keepTail = (text, max = MAX_STEAMCMD_OUTPUT) => text.length > max ? text.slice(-max) : text
const tailLines = (stdout, stderr) => {
  const lines = (String(stdout || '') + '\n' + String(stderr || '')).split(/\r?\n/).filter(line => line.trim())
  return lines.slice(-PUBLISH_TAIL_LINES).join('\n')
}
function extractPublishedId(text) {
  const patterns = [
    /published\s*file\s*id\s*[:=]?\s*(\d{5,20})/i,
    /publishedfileid\D{0,4}(\d{5,20})/i,
    /published\s+file\s*[:=]?\s*(\d{5,20})/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(String(text || ''))
    if (match) return match[1]
  }
  return ''
}
function runSteamcmd(steamcmd, account, vdf) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn(steamcmd, ['+login', account, '+workshop_build_item', vdf, '+quit'], {
        windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolve({ code: null, timedOut: false, stdout: '', stderr: '', error: error.message })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (code, timedOut = false, failure = null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        code, timedOut, stdout, stderr: errorText(failure),
        error: failure ? String(failure.code || failure.message || 'spawn') : '',
      })
    }
    function errorText(failure) { return failure ? (stderr ? stderr + '\n' : '') + String(failure.message || '') : stderr }
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish(null, true)
    }, PUBLISH_TIMEOUT)
    child.stdout?.on('data', chunk => { stdout = keepTail(stdout + String(chunk)) })
    child.stderr?.on('data', chunk => { stderr = keepTail(stderr + String(chunk)) })
    child.once('error', error => finish(null, false, error))
    child.once('close', code => finish(code))
  })
}

/** Report detected workshop prerequisites and cached publish state. */
export async function workshopInfo({ state } = {}) {
  const root = state?.root
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('未选择工程，无法读取创意工坊信息。')
  const project = state?.project ?? {}
  const saved = await readWorkshopState(root)
  const targets = await readProjectTargets(root, project)
  const gameInstall = await resolveGameInstall(root, project, targets)
  const steamcmd = await detectSteamcmd(gameInstall)
  const content = await contentCandidates(root, project, gameInstall)
  const previews = await previewCandidates(root, state)
  const prepared = saved.prepared && typeof saved.prepared === 'object' ? saved.prepared : null
  return {
    appId: WORKSHOP_APP_ID,
    steamcmd,
    steamcmdDetected: !!steamcmd,
    gameInstall,
    contentCandidates: content,
    previewCandidates: previews,
    contentFolder: prepared?.contentFolder || content[0]?.path || '',
    publishedFileId: typeof saved.publishedFileId === 'string' ? saved.publishedFileId : '',
    account: typeof saved.account === 'string' ? saved.account : '',
    lastResult: saved.lastResult && typeof saved.lastResult === 'object' ? saved.lastResult : null,
    prepared,
    modId: project.modId || '',
    modName: project.modName || project.modId || '',
    version: project.version || '',
    updatedAt: typeof saved.updatedAt === 'string' ? saved.updatedAt : '',
  }
}

// Separate preparations keep manual commands independent. Only the latest preparation
// made in this host can be confirmed. A host restart requires fresh preparation.
const preparations = new Map()
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const uncertain = last => last && last.reconciled !== true && (last.requiresReconciliation === true || last.ok === false)

async function withWorkshop(input, action) {
  if (input.state?.nativeDsh === true) return action(input)
  const { root, state, args } = input
  if (typeof root !== 'string' || !path.isAbsolute(root) || (state?.root && state.root !== root) ||
      (args?.projectRoot && args.projectRoot !== root) || await realpath(root) !== root) {
    throw Error('工程路径已变化，请重新选择工程。')
  }
  // Lock the project before refreshing deployment targets. Keep both locks
  // through the SteamCMD run so another panel cannot change its inputs.
  return withWorkspaceLock(root, () => {
    const run = (activeTargets = state?.activeTargets, debugHashes = state?.debugHashes) =>
      action({ ...input, state: { ...state, activeTargets, debugHashes } })
    return state?.withTargetGuard ? state.withTargetGuard(run) : run()
  })
}

async function checkedRelease(root, state, folder) {
  const workshop = workshopFile(root).dir
  if (within(folder, workshop) || within(workshop, folder)) throw Error('正式包与工坊工作目录重叠，请另选目录。')
  const report = await inspectRelease({
    root, project: state?.project ?? {}, folder, activeTargets: state?.activeTargets, debugHashes: state?.debugHashes,
  })
  requireRelease(report)
  return { ...report, fileCount: report.files.length }
}

async function checkedBytes(file, limit) {
  const info = await optional(file)
  if (!info?.isFile() || info.nlink !== 1 || !info.size || info.size > limit || await realpath(file) !== file) {
    throw Error('预览图或上传文件路径、类型或大小已变化，请重新生成。')
  }
  const bytes = await readFile(file)
  const after = await optional(file)
  if (!after?.isFile() || after.dev !== info.dev || after.ino !== info.ino || after.size !== info.size ||
      after.mtimeMs !== info.mtimeMs || after.ctimeMs !== info.ctimeMs || after.nlink !== 1) {
    throw Error('读取预览图或上传文件时内容已变化，请重新生成。')
  }
  return bytes
}

const checkedHash = async (file, limit) => hash(await checkedBytes(file, limit))
async function manifestDigest(root, project, version) {
  const name = project.modJsonFile
  if (name == null || name === '') return ''
  try {
    if (typeof name === 'string' && /^[^\\/:]+\.json$/i.test(name)) {
      const bytes = await checkedBytes(path.join(root, name), 2 * 1024 * 1024)
      const value = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes))
      if (value?.id === project.modId && value.version === version) return hash(JSON.stringify([name, hash(bytes)]))
    }
  } catch { /* Unreadable, linked or malformed manifests cannot establish ownership. */ }
  throw Error('工程清单的路径、Mod ID 或版本无法核实，请重新扫描工程。')
}

async function copyRelease(folder, report) {
  await mkdir(folder)
  for (const file of report.files) {
    const source = path.join(report.folder, file.path)
    const target = path.join(folder, file.path)
    if (!within(folder, target) || await realpath(source) !== source) throw Error('正式包文件路径已变化，请重新生成。')
    await mkdir(path.dirname(target), { recursive: true })
    if (await realpath(path.dirname(target)) !== path.dirname(target)) throw Error('工坊副本路径已改变。')
    await copyFile(source, target, constants.COPYFILE_EXCL)
  }
  await verifyReleaseCopy(folder, report)
}

async function checkArtifacts({ vdf, vdfHash, preview, previewSource, previewHash }) {
  if (await checkedHash(previewSource, MAX_PREVIEW) !== previewHash ||
      await checkedHash(preview, MAX_PREVIEW) !== previewHash ||
      await checkedHash(vdf, 128 * 1024) !== vdfHash) {
    throw Error('预览图或上传文件内容已变化，请重新生成。')
  }
}

/** Validate the folder and preview, then write uploads under .modstudio/workshop. */
export function workshopPrepare(input = {}) {
  return withWorkshop(input, prepare)
}

async function prepare({ root, state, contentPath, args = {} }) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('工程路径无效，无法生成上传文件。')
  const checked = state?.nativeDsh !== true
  if (checked) preparations.delete(root)
  const project = state?.project ?? {}
  const targets = await readProjectTargets(root, project)
  const gameInstall = await resolveGameInstall(root, project, targets)
  const realRoot = await realpath(root)
  const contentFolder = await resolveContentFolder({ root: realRoot, gameInstall, project, contentPath, args, checked })
  const releaseCheck = checked ? await checkedRelease(root, state, contentFolder) : null
  const projectDigest = checked ? await manifestDigest(root, project, releaseCheck.version) : ''
  const previewSource = await resolvePreview({ root: realRoot, gameInstall, state, args })
  const { dir: workshop } = await guardWorkshopDir(root, { create: true })
  const preparationId = checked ? randomUUID() : ''
  const dir = path.join(workshop, preparationId)
  const uploadFolder = checked ? path.join(dir, 'content') : contentFolder
  const vdf = path.join(dir, 'item.vdf')

  const title = (stringArgument(args.title, 200, '标题').trim() || String(project.modName || project.modId || '').trim())
  if (!title) throw Error('请填写创意工坊标题。')
  const description = stringArgument(args.description, 8000, '描述')
  const visibilityValue = typeof args.visibility === 'string' ? args.visibility.trim() : 'public'
  const visibility = VISIBILITY[visibilityValue] ?? VISIBILITY.public
  const tags = Array.isArray(args.tags)
    ? args.tags.slice(0, 8).map(tag => stringArgument(String(tag), 60, '标签').trim()).filter(Boolean)
    : []
  const account = stringArgument(args.account, 64, '账号').trim()
  if (account && !/^[A-Za-z0-9][A-Za-z0-9_.-]{1,63}$/.test(account)) throw Error('账号名格式无效：只填写 Steam 账号名，不要填写密码或邮箱。')
  const saved = await readWorkshopState(root)
  const publishedFileId = Object.hasOwn(args, 'publishedFileId')
    ? normalizeId(args.publishedFileId)
    : normalizeId(saved.publishedFileId)
  if (args.confirmNoExistingItem === true && publishedFileId) {
    throw Error('不能同时填写已发布 ID 并确认没有创建物品。')
  }
  const lastResult = saved.lastResult && typeof saved.lastResult === 'object' && !Array.isArray(saved.lastResult) ? saved.lastResult : null
  const outcomeUncertain = uncertain(lastResult)
  if (outcomeUncertain && !publishedFileId && args.confirmNoExistingItem !== true) {
    throw Error('上次 SteamCMD 结果不确定。请核对创意工坊：填写已发布 ID，或确认该物品没有创建后再生成上传文件。')
  }

  const extension = path.extname(previewSource).toLowerCase() === '.jpeg' ? '.jpg' : path.extname(previewSource).toLowerCase()
  const preview = path.join(dir, 'preview' + extension)
  const vdfBytes = vdfText({ publishedFileId, contentFolder: uploadFolder, previewFile: preview, title, description, visibility, tags })
  const snapshot = checked ? {
    preparationId, projectDigest, uploadFolder, modId: project.modId, version: project.version || '', gameInstall,
    account, previewSource, previewHash: await checkedHash(previewSource, MAX_PREVIEW),
    vdfHash: hash(vdfBytes), releaseDigest: releaseCheck.digest,
  } : {}
  if (checked) {
    await mkdir(dir)
    // Keep generated upload copies and local Steam account instructions out
    // of ordinary Git staging, without touching the author's ignore rules.
    await writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' })
    await copyRelease(uploadFolder, releaseCheck)
    if (projectDigest !== await manifestDigest(root, project, releaseCheck.version)) {
      throw Error('复制文件时工程清单内容已变化，请重新生成上传文件。')
    }
  }
  const previewTemp = preview + '.' + randomUUID() + '.tmp'
  await copyFile(previewSource, previewTemp)
  await rename(previewTemp, preview)
  const steamcmd = await detectSteamcmd(gameInstall)
  const command = steamCommand(steamcmd, account, vdf)
  const readme = path.join(dir, 'README.txt')
  await writeWorkshopFile(vdf, vdfBytes)
  await writeWorkshopFile(readme, readmeText({ vdf, contentFolder: uploadFolder, preview, account, checked }))

  const prepared = {
    ...snapshot,
    vdf, readme, preview, contentFolder, title, description,
    visibility: visibilityValue in VISIBILITY ? visibilityValue : 'public',
    publishedFileId, at: new Date().toISOString(),
  }
  const patch = { prepared }
  if (!publishedFileId && Object.hasOwn(args, 'publishedFileId')) patch.publishedFileId = ''
  if (outcomeUncertain && (publishedFileId || args.confirmNoExistingItem === true)) {
    patch.lastResult = { ...lastResult, reconciled: true, reconciledAt: new Date().toISOString() }
  }
  if (account) patch.account = account
  if (publishedFileId) patch.publishedFileId = publishedFileId
  if (checked) await checkArtifacts(prepared)
  const next = await writeWorkshopState(root, patch)
  if (checked) preparations.set(root, hash(JSON.stringify(next)))
  return {
    ...(checked ? { preparationId, uploadFolder, releaseCheck } : {}),
    appId: WORKSHOP_APP_ID,
    vdf, readme, preview, contentFolder, title, description,
    visibility: prepared.visibility,
    publishedFileId: publishedFileId || '',
    steamcmd,
    command,
    files: [vdf, readme, preview],
    note: (steamcmd ? '' : '未检测到 steamcmd.exe：可使用 README.txt 中的命令手动上传。') + (checked ? copyNotice : ''),
  }
}

/**
 * Run `steamcmd +login <account> +workshop_build_item <vdf> +quit`.
 * Requires explicit confirmation; if the account or steamcmd is missing the
 * prepared command is returned instead of throwing.
 */
export async function workshopPublish(input = {}) {
  if (input.args?.confirm !== true) throw Error('请先生成上传文件并确认发布内容。')
  return withWorkshop(input, publish)
}

async function publish({ root, state, contentPath, args = {}, prepared = null }) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('工程路径无效，无法发布。')
  const checked = state?.nativeDsh !== true
  const project = state?.project ?? {}
  const targets = await readProjectTargets(root, project)
  const gameInstall = await resolveGameInstall(root, project, targets)
  const steamcmd = await detectSteamcmd(gameInstall)
  const saved = await readWorkshopState(root)
  const candidate = !checked && prepared && typeof prepared === 'object' ? prepared : saved.prepared
  const recorded = candidate && typeof candidate === 'object' ? candidate : null
  const requested = stringArgument(args.vdf, 500, '上传文件').trim()
  if (checked) {
    if (uncertain(saved.lastResult)) throw Error('上次发布结果不确定。请先核对创意工坊并重新生成上传文件。')
    if (!recorded || !args.preparationId || recorded.preparationId !== args.preparationId ||
        preparations.get(root) !== hash(JSON.stringify(saved)) ||
        saved.appId !== WORKSHOP_APP_ID || recorded.modId !== project.modId ||
        recorded.version !== (project.version || '') || recorded.gameInstall !== gameInstall ||
        recorded.publishedFileId !== normalizeId(saved.publishedFileId) ||
        recorded.vdf !== requested || requested !== path.join(workshopFile(root).dir, recorded.preparationId, 'item.vdf')) {
      throw Error('工坊准备记录已过期，或工程、上传文件、发布目标已变化，请重新生成。')
    }
  }
  const vdf = requested || (typeof recorded?.vdf === 'string' ? recorded.vdf : '')
  if (!vdf) throw Error('请先生成上传文件（item.vdf）再发布。')
  const { dir: workshop } = await guardWorkshopDir(root)
  const dir = checked && workshop ? path.join(workshop, recorded.preparationId) : workshop
  const realVdf = await realpath(vdf).catch(() => '')
  const info = realVdf ? await stat(realVdf).catch(() => null) : null
  if (!realVdf || !info?.isFile() || path.dirname(realVdf) !== dir) throw Error('上传文件不在 .modstudio/workshop 中，已拒绝发布。')

  const account = stringArgument(args.account, 64, '账号').trim()
  if (account && !/^[A-Za-z0-9][A-Za-z0-9_.-]{1,63}$/.test(account)) throw Error('账号名格式无效：只填写 Steam 账号名，不要填写密码或邮箱。')
  const command = steamCommand(steamcmd, account, realVdf)
  const publishedFileId = normalizeId(saved.publishedFileId)
  const result = {}
  if (checked) {
    if (account !== recorded.account) throw Error('发布账号已变化，请重新生成上传文件。')
    const folder = await resolveContentFolder({
      root, gameInstall, project, contentPath, checked, args: { contentDir: recorded.contentFolder },
    })
    const source = await resolvePreview({ root, gameInstall, state, args: { previewFile: recorded.previewSource } })
    if (folder !== recorded.contentFolder || source !== recorded.previewSource || realVdf !== recorded.vdf) {
      throw Error('上传路径已改变，请重新生成。')
    }
    result.releaseCheck = await checkedRelease(root, state, folder)
    if (result.releaseCheck.digest !== recorded.releaseDigest) throw Error('正式包文件已变化，请重新生成上传文件。')
    if (recorded.uploadFolder !== path.join(dir, 'content')) throw Error('工坊副本路径已改变。')
    await verifyReleaseCopy(recorded.uploadFolder, result.releaseCheck)
    if (recorded.projectDigest !== await manifestDigest(root, project, result.releaseCheck.version)) {
      throw Error('工程清单内容已变化，请重新生成上传文件。')
    }
    await checkArtifacts(recorded)
  }
  if (!account) {
    return {
      ...result,
      status: 'prepared', command, vdf: realVdf, steamcmd, publishedFileId,
      notice: '请填写 Steam 账号名（不需要密码）；也可以用 README.txt 中的命令手动上传。' + (checked ? copyNotice : ''),
    }
  }
  if (!steamcmd) {
    return {
      ...result,
      status: 'prepared', command, vdf: realVdf, steamcmd: '', publishedFileId,
      notice: '未检测到 steamcmd.exe：请安装 SteamCMD，或用 README.txt 中的命令手动上传。' + (checked ? copyNotice : ''),
    }
  }

  if (checked) preparations.delete(root)
  const startedAt = Date.now()
  const run = await runSteamcmd(steamcmd, account, realVdf)
  const durationMs = Date.now() - startedAt
  const tail = tailLines(run.stdout, run.stderr)
  const detectedId = extractPublishedId(run.stdout + '\n' + run.stderr)
  const nextId = detectedId || publishedFileId
  const ok = run.code === 0 && !run.timedOut && !run.error
  const lastResult = {
    at: new Date().toISOString(), ok, code: run.code, timedOut: run.timedOut,
    command, tail, durationMs, error: run.error || '', requiresReconciliation: !nextId,
  }
  const patch = { prepared: recorded ? { ...recorded, vdf: realVdf } : { vdf: realVdf }, lastResult }
  if (account) patch.account = account
  if (nextId) patch.publishedFileId = nextId
  await writeWorkshopState(root, patch)
  return {
    ...result,
    status: ok ? 'published' : run.timedOut ? 'timeout' : 'failed',
    ok, vdf: realVdf, command, steamcmd, publishedFileId: nextId || '', tail, durationMs, lastResult,
    notice: ok
      ? 'steamcmd 已结束上报，请到创意工坊页面核对物品状态。'
      : run.timedOut
        ? 'steamcmd 在 180 秒内没有结束，已被终止；请查看输出尾部。'
        : 'steamcmd 未成功结束，请查看输出尾部；必要时用 README.txt 中的命令手动上传。',
  }
}
