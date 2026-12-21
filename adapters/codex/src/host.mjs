import {createMediaTransfers} from './resource-transfers.mjs'
import {createGodotEditor} from './godot-editor.mjs'
import {createArtBrief} from './art-brief.mjs'
import {soundOutput} from './sound-output.mjs'
import {spineRead} from './spine-read.mjs'
import {mediaIntegrity} from './media-integrity.mjs'
import {visualSlots} from './visual-slots.mjs'
import {soundCues} from './sound-cues.mjs'
import {objectOutput} from './object-output.mjs'
import {vanillaSettings} from './vanilla-settings.mjs'
import {vanillaService} from './vanilla-library.mjs'
import {sourceOperations} from './source-operations.mjs'
import {studioOperations} from './studio-operations.mjs'
import {layoutSettings} from './layout-settings.mjs'
import {mechanismLibrary} from './mechanism-library.mjs'
import {confirmedMechanism} from './implementation-scope.mjs'
import {createCollaboration} from './collaboration.mjs'
import {createEditBufferStore} from './edit-buffer-store.mjs'
import {createFieldSync} from './field-sync-host.mjs'
import {createTestWorkflow} from './test-feedback.mjs'
import {observeBuild} from './test-artifacts.mjs'
import {withReleaseTargets} from './debug-capabilities.mjs'
import {localBehavior} from './shell/local-behavior.mjs'
import {fingerprint,readExact} from './entry-transaction.mjs'
import {createCardValueEditor,updateCardPreset} from './card-values-host.mjs'
import {createReviews} from './review-actions.mjs'
import {createEntryEdit} from './entry-edit.mjs'
import {createEntryAI} from './entry-ai.mjs'
import {createImplementation} from './implementation.mjs'
import {textExporter} from './recognition-text.mjs'
import {guardDestructive,ensureNoSync} from './entry-identity.mjs'
import {withWorkspaceLock,revision,readWorkspace,stale} from './review-store.mjs'
import {ruleDecisions} from './rule-decisions.mjs'
export { READ_ACTIONS, WRITE_ACTIONS } from '../../../shared/contracts.mjs'
import {editorState} from './editors.mjs'
import {releaseAction} from './release-host.mjs'
import {checkDependencyRepos, checkVersions} from './version-check.mjs'
import {workshopInfo, workshopPrepare, workshopPublish} from './workshop.mjs'
import { issueRevision, openFile, receiveAI, saveDesign, settings } from './workspace-actions.mjs'
import { projectReads, pendingWriteCounts, changedItems } from './project-reads.mjs'
import { appendRecord, readRecord } from './project-data.mjs'
import { createLocalData } from './local-data.mjs'
import { writeFile, rename, readFile, lstat, realpath, readdir, stat, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import os from 'node:os'

const digest = value => createHash('sha256').update(value).digest('hex')
// The inspection reads files from the project, so its cache key also covers the
// on-disk files that sync writes (generated code, localization, studio metadata).
export async function projectStamp(root, modId) {
  const parts = []
  const walk = async (folder, depth) => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = path.join(folder, entry.name)
      if (entry.isDirectory()) { if (depth < 4) await walk(full, depth + 1); continue }
      const info = await stat(full).catch(() => null)
      if (info) parts.push(path.relative(root, full).replaceAll('\\', '/') + ':' + info.size + ':' + Math.round(info.mtimeMs))
    }
  }
  await walk(path.join(root, 'Scripts'), 1)
  if (modId) await walk(path.join(root, modId, 'localization'), 1)
  await walk(path.join(root, '.modstudio'), 1)
  return digest(parts.sort().join('|'))
}
import { extractDocxText, decodeText } from '../../../docx.js'

const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'])
const frameNames = new Set(['attack', 'skill', 'power', 'ancient', 'quest', 'default', 'banner', 'ancient-banner', 'card-default', 'power-default','border-attack','border-skill','border-power','plaque','energy'])
const MAX_IMAGE = 8 * 1024 * 1024
const EXTERNAL_DOC_LIMIT = 20 * 1024 * 1024
const EXTERNAL_DOC_TEXT_LIMIT = 200000
// Design documents are not only Markdown: Word files, plain text and text files
// that carry C#/pseudocode describe the same mechanism layer.
const DOC_FORMATS = new Set(['md', 'markdown', 'txt', 'text', 'rst', 'adoc', 'docx', 'pdf', 'cs', 'gd', 'py', 'js', 'ts', 'lua', 'java', 'cpp', 'h', 'json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'sh', 'ps1', 'xml', 'csv'])
const DOC_PATTERN = /\.(?:md|markdown|txt|text|rst|adoc|docx|pdf|cs|gd|py|js|ts|lua|java|cpp|h|json|yaml|yml|toml|ini|cfg|sh|ps1|xml|csv)$/i

function externalDocumentPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('请输入外部文档的绝对路径。')
  const absolute = path.resolve(value)
  if (!DOC_PATTERN.test(absolute)) throw new Error('仅支持 Markdown、文本、DOCX、PDF，以及含代码或伪代码的文本文件。')
  return absolute
}

function readExternalText(buffer, format) {
  const text = format === 'docx' ? extractDocxText(buffer) : decodeText(buffer)
  if (format === 'docx' && !text.trim()) throw new Error('DOCX 正文为空。')
  if (text.length > EXTERNAL_DOC_TEXT_LIMIT) {
    throw new Error(`文档正文超过 ${EXTERNAL_DOC_TEXT_LIMIT} 字符，请分篇后再导入。`)
  }
  return text
}

// External references are explicit, user-picked local files: Design docs absorb
// Markdown/text/DOCX bodies, PDFs only register a source reference.
async function readExternalDocument(absolute) {
  const info = await stat(absolute).catch(() => null)
  if (!info?.isFile()) throw new Error('文件不存在或不是普通文件：' + absolute)
  if (info.size > EXTERNAL_DOC_LIMIT) throw new Error('文档超过 20 MiB。')
  const format = path.extname(absolute).slice(1).toLowerCase()
  const name = path.basename(absolute)
  if (format === 'pdf') return { ok: true, text: '', unsupported: true, format, name, path: absolute, size: info.size }
  const text = readExternalText(await readFile(absolute), format)
  return { ok: true, text, format, name, path: absolute, size: info.size }
}

function externalFormat(name) {
  const format = path.extname(String(name || '')).slice(1).toLowerCase()
  if (!DOC_FORMATS.has(format)) throw new Error('仅支持 Markdown、文本、DOCX、PDF，以及含代码或伪代码的文本文件。')
  return format
}

// Dragged files arrive as bytes (the browser does not expose their path): absorb
// them into document text just like a picked file, without a source path.
async function readExternalBuffer(input) {
  const name = path.basename(String(input?.name || 'document'))
  const format = externalFormat(name)
  const raw = String(input?.dataBase64 || '')
  const buffer = Buffer.from(raw, 'base64')
  if (!buffer.length) throw new Error('文件内容为空。')
  if (buffer.length > EXTERNAL_DOC_LIMIT) throw new Error('文档超过 20 MiB。')
  if (format === 'pdf') return { ok: true, text: '', unsupported: true, format, name, size: buffer.length }
  const text = readExternalText(buffer, format)
  return { ok: true, text, format, name, size: buffer.length }
}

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

export function startupReason(error){
  if(['EACCES','EPERM'].includes(error.code))return '没有访问权限，请检查文件夹权限。'
  if(['ENOENT','ENODEV','ENXIO'].includes(error.code))return '路径不存在，磁盘可能未连接或工程已移动。'
  if(error.message?.includes('excluded'))return '该目录已被排除，请选择其他工程。'
  if(error.message?.includes('project.godot'))return '未找到 project.godot 或 .csproj，请选择工程根目录。'
  if(error.code==='ENOTDIR'||error.message?.includes('actual project directory'))return '原路径不是文件夹，请重新选择工程目录。'
  return '请检查工程路径和访问权限，或重新选择工程。'
}

export async function createHost({ collabHome, workspace, data, excludedRoots = [], previewFrames, setDataRoot, reviewCheckpoint, aiRunner, chatRunner, recognitionCli, receiptRunner, implementationRunner, feedbackRunner, desktopTasks, entryCheckpoint, proposalCheckpoint, testRuntime }, loadStudio) {
  const workspaceRoot = await realpath(workspace)
  const dataRoot = await closestReal(path.resolve(data))
  const excluded = excludedRoots.map(value => path.resolve(value))
  function checkExcluded(candidate, scanning = false) {
    if (excluded.some(root => within(root, candidate) || (scanning && within(candidate, root)))) {
      throw new Error('This directory is excluded from Creation Studio.')
    }
  }
  async function projectPath(input) {
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('Enter an absolute project directory path.')
    checkExcluded(path.resolve(input), true)
    const resolved = await realpath(input)
    checkExcluded(resolved, true)
    if (!(await stat(resolved)).isDirectory()) throw new Error('Choose an actual project directory, not a file.')
    if (within(dataRoot, resolved) || within(resolved, dataRoot)) throw new Error('Choose a project directory separate from studio data.')
    const entries = await readdir(resolved, { withFileTypes: true })
    if (!entries.some(entry => entry.isFile() && (entry.name.toLowerCase() === 'project.godot' || entry.name.toLowerCase().endsWith('.csproj')))) {
      throw new Error('Choose the project root containing project.godot or a .csproj file.')
    }
    return resolved
  }
  async function contentPath(input, selectedRoot) {
    checkExcluded(path.resolve(input))
    const resolved = await realpath(input)
    checkExcluded(resolved)
    if (within(dataRoot, resolved) || (!within(workspaceRoot, resolved) && !(selectedRoot && within(selectedRoot, resolved)))) {
      throw new Error('Choose a file inside the workspace or selected project.')
    }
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
  // Reject a native rebind before recovery can modify another profile's state.
  if (setDataRoot) await setDataRoot(dataRoot)
  await mkdir(dataRoot, { recursive: true })
  async function guardData(file) {
    if (!within(dataRoot, await closestReal(file))) throw new Error('Saved data path leaves the workspace data directory.')
    return file
  }
  const local = createLocalData(dataRoot, guardData)
  const artBrief=createArtBrief()
  const transfer=createMediaTransfers()
  const godotEditor=createGodotEditor({checkExcluded})
  // Only the native adapter supplies a data-root setter. Neither the project
  // manifest nor a panel request can opt out of the Codex release checks.
  const nativeDsh=typeof setDataRoot==='function'&&!desktopTasks
  const workshopPreparations=new Map()
  const targetGuard=current=>fn=>withReleaseTargets({dataRoot,guardData,local,root:current.root},async(targets,hashes)=>{
    const live=await state()
    if(live.root!==current.root||live.project?.modId!==current.project.modId||
      (await readJson(await guardData(selection)))?.root!==current.root)stale()
    return fn(targets,hashes)
  })
  async function ensureGroupSettled(current){
    const modId=current.project?.modId
    if(current.root&&modId&&(await local.implementationGroups.get(current.root,modId))?.pending)
      stale('有中断的联动写入，请先到「机制复核 → AI 实现计划 → 写入历史」核对恢复。')
  }
  const buffers=createEditBufferStore(dataRoot,guardData)
  const revisions=createEditBufferStore(dataRoot,guardData,true)
  const selection = await guardData(path.join(dataRoot, 'mod-studio', 'state.json'))
  const selected = await readJson(selection)
  let startupIssue = null
  async function recover(message) {
    startupIssue = { root: selected?.root ?? null, scope: 'project', message }
    for (const [file, bytes] of [[selection + '.bak', await readFile(selection)], [selection, '{"root":null}']]) {
      const temp = await guardData(file + '.' + crypto.randomUUID())
      await writeFile(temp, bytes, { flag: 'wx' })
      await rename(temp, await guardData(file))
    }
  }
  async function checkIdentity(root,old,moving=false){
    if(!old?.modId)return
    const files=(await readdir(root,{withFileTypes:true})).filter(x=>x.isFile()).map(x=>x.name)
    const projects=files.filter(n=>n.toLowerCase().endsWith('.csproj'))
    if ((old.csproj && projects[0]!==old.csproj) || (moving && projects.length>1))
      throw Error('工程文件不匹配或存在多个候选工程，原记录已保留。')
    const manifests=[]
    for(const name of files.filter(n=>n.toLowerCase().endsWith('.json'))){
      const data=await readJson(path.join(root,name)).catch(()=>null)
      if(typeof data?.id==='string')manifests.push({name,id:data.id,named:typeof data.name==='string'})
    }
    const manifest=manifests.find(x=>x.named)||manifests[0]
    const modId=manifest?.id??(projects[0]&&path.basename(projects[0],'.csproj'))
    if ((moving && manifests.length!==1) || (old.manifest && (manifest || moving) && old.manifest!==manifest?.name) || modId!==old.modId)
      throw Error('Mod ID 不一致或存在多个候选工程，原记录已保留。')
  }
  async function checkRemembered(root){
    const old=(await local.recent.list()).find(x=>path.relative(x.root,root)==='')
    await checkIdentity(root,old)
  }
  if (selected?.root) {
    try {
      const resolved=await projectPath(selected.root)
      if(path.relative(selected.root,resolved)!=='')throw Error('工程真实路径已变化。')
      await checkRemembered(resolved)
    }
    catch (error) { await recover('上次工程无法打开：'+startupReason(error)) }
  }
  async function remember(project,previous,activate=true) {
    if (!project?.root) return
    // Only the "last project could not open" notice is resolved by a successful
    // project load; a broken source mount is a separate issue and must stay.
    if (activate && startupIssue?.scope === 'project') startupIssue = null
    try { await local.recent.add(project.root, project.modName || project.modId || path.basename(project.root), {modId:project.modId,manifest:project.modJsonFile,csproj:project.csproj},previous,activate?null:(await state()).root) }
    catch (error) { console.error('Cannot update recent projects:', error.message) }
  }
  async function registerCreated({root,modId,name}){
    await remember({root,modId,modName:name,modJsonFile:modId+'.json',csproj:modId+'.csproj'},null,false)
  }
  async function availability(entries) {
    return Promise.all(entries.map(async item => {
      try {
        const resolved=await projectPath(item.root)
        if(path.relative(item.root,resolved)!=='')throw Error('工程真实路径已变化。')
        await checkIdentity(resolved,item)
        return { ...item, available: true }
      }
      catch { return { ...item, available: false } }
    }))
  }
  // The engine treats an unreadable mount as absent, so a stale source area must
  // not abort startup; report it and let the panel re-mount the folder.
  const mounted = await readJson(await guardData(path.join(dataRoot, 'source-area.json'))).catch(() => null)
  if (mounted?.sourcePath) {
    try { await sourcePath(mounted.sourcePath) }
    catch (error) {
      // The engine rereads source-area.json. Never let it load a rejected path.
      if (!['ENOENT','ENODEV','ENXIO','ENOTDIR'].includes(error.code)) throw error
      startupIssue ??= { root: mounted.sourcePath, scope: 'mount', message: '上次挂载的游戏源码无法打开：' + startupReason(error) }
    }
  }
  async function guardStudioStorage() {
    // Validate links before every operation, but let the store parse only the
    // selected project's draft. A broken draft elsewhere must not block startup.
    for (const name of ['concepts','projects','drafts']) {
      const folder = await guardData(path.join(dataRoot, 'mod-studio', name))
      const files = await readdir(folder).catch(error => { if (error.code === 'ENOENT') return []; throw error })
      for (const file of files.filter(entry => entry.toLowerCase().endsWith('.json'))) {
        const info = await lstat(await guardData(path.join(folder, file)))
        if (info.isSymbolicLink() || info.nlink > 1) throw Error('Linked JSON in studio data directory.')
      }
    }
  }
  // Startup fails closed on linked studio storage: a junction under the data
  // directory could redirect writes outside the workspace, so it is refused
  // rather than skipped.
  await guardStudioStorage()

  if (!setDataRoot) process.env.DSH_HOME = dataRoot
  const engine=await loadStudio()
  const { apply, supportsSyncInspection, localizationEntries, readStudioOwnership } = engine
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
  function createQueue() {
    let queue = Promise.resolve()
    return operation => {
      const result = queue.then(operation)
      queue = result.catch(() => {})
      return result
    }
  }
  const vanilla=vanillaService({
    mount:async()=>{
      const config=await guardData(path.join(dataRoot,'source-area.json'))
      const saved=await readJson(config)
      return saved?.sourcePath?sourcePath(saved.sourcePath):null
    },
    check:(candidate,tree=false)=>{
      checkExcluded(candidate,tree)
      if(within(dataRoot,candidate)||(tree&&within(candidate,dataRoot)))throw Error('参考范围与创作台数据重叠。')
    }
  })
  const serial = createQueue()
  // Keep tab writes ordered and independent of long compiles. Reads of the
  // same file must join this queue too: on Windows they can block rename().
  const serialUI = createQueue()
  // Bridge queries are read-only. A stalled daemon must not block local saves.
  const serialBridgeReads = createQueue()
  async function withLastTab(body) {
    // The remembered page travels with the state so the panel can restore it
    // before the first paint instead of racing a second round trip.
    if (body?.root && body?.project) {
      try { const ui = await serialUI(() => local.ui.get(body.root)); if (ui?.tab) body.lastTab = ui.tab; if(ui?.contentFolded===true)body.contentFolded=true } catch {}
    }
    return body
  }
  async function state() {
    const response = await api(new Request('http://studio.invalid/api/mod-studio', { method: 'POST', body: '{"action":"state"}' }))
    return response.json()
  }
  const initial = await state()
  async function invoke(action,payload){
    // Already inside serial. Do not re-enter the public queue or expose this
    // internal save as a model-facing tool.
    await guardStudioStorage()
    const reply=await api(new Request('http://studio.invalid/api/mod-studio',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,action})
    }))
    const body=await reply.json()
    if(!body.ok)throw Error(body.error?.message||'无法读取工程。')
    return body
  }
  const reviews=createReviews({local,engine,buffers,checkpoint:reviewCheckpoint,aiRunner,chatRunner,recognitionCli,serial,invoke,
    receiptRunner,desktopTasks,exportText:textExporter(dataRoot,guardData),
    async verifyProject(root,modId){
      await guardStudioStorage()
      const current=await state()
      if(!current.ok||current.root!==root||current.project?.modId!==modId||await projectPath(root)!==root)
        stale('工程已变化，请重新打开。')
    }
  })
  const entryAI=createEntryAI({aiRunner,store:local.entryAI,reviews,serial,async verifyProject(root,modId){
    await guardStudioStorage()
    if(await projectPath(root)!==root)stale()
    return scanCurrent(root,modId)
  }})
  const entryEdit=createEntryEdit({store:local.entry,unlocked:reviews.unlocked,contentPath,checkpoint:entryCheckpoint,
    scanCurrent:async(root,modId)=>{
      const fresh=await scanCurrent(root,modId)
      await reviews.readDrafts(fresh)
      return fresh
    }})
  async function checkCardProject(root){
    if(!root||await projectPath(root)!==root||(await readJson(await guardData(selection)))?.root!==root)
      stale('工程已切换，请重新打开卡牌。')
    const source=(await readJson(await guardData(path.join(dataRoot,'source-area.json'))))?.sourcePath
    if(source){
      const resolved=await closestReal(source)
      if(within(resolved,root)||within(root,resolved))throw Error('游戏源码目录为只读，不能修改卡牌。')
    }
    await ensureNoSync(root)
  }
  async function checkCardWrite(current){
    await entryEdit.guard(current)
    await reviews.unlocked(current.root)
    return reviews.readDrafts(current)
  }
  const cardEditor=createCardValueEditor({engine,dataRoot,guardData,readStudioOwnership,
    checkProject:checkCardProject,checkDrafts:checkCardWrite,scanCurrent})
  async function verifyImplementation({root,modId}){
    await guardStudioStorage()
    await checkCardProject(root)
    const current=await state()
    if(!modId||current.root!==root||current.project?.modId!==modId)stale('工程已变化，未写入。')
    await checkCardWrite(current)
  }
  const implementation=createImplementation({local,runner:implementationRunner,serial,projectPath,verify:verifyImplementation,
    feedback:()=>testing,
    checkpoint:proposalCheckpoint,refresh:({root,modId})=>scanCurrent(root,modId),
    async inspect(identity){
      await verifyImplementation(identity)
      const {root,modId}=identity
      const current=await scanCurrent(root,modId)
      const drafts=await checkCardWrite(current)
      return {current,drafts,engine,invoke,revisions:await revisions.read(root),
        ledger:await reviews.unlocked(root),
        reads:projectReads(root,contentPath,localizationEntries,readStudioOwnership)}
    }})
  const fieldSync=createFieldSync({local,reviews,buffers,revisions,scanCurrent,verify:verifyImplementation,
    guard:ensureGroupSettled,checkpoint:proposalCheckpoint})
  const testing=createTestWorkflow({local,dataRoot,guardData,checkExcluded,runtime:testRuntime,runner:feedbackRunner??aiRunner,serial,scanCurrent,
    reads:root=>projectReads(root,contentPath,localizationEntries,readStudioOwnership),
    async verify({root,modId}){
      const selected=await state()
      if(selected.root!==root||selected.project?.modId!==modId||await projectPath(root)!==root)stale()
      await checkCardProject(root)
    }})
  const collaboration=createCollaboration({nativeDsh,home:collabHome,exportText:textExporter(dataRoot,guardData),async fresh(root,modId){
    await verifyImplementation({root,modId})
    const current=await scanCurrent(root,modId)
    await ensureGroupSettled(current)
    return {...current,presetOwner:engine.studioPresetOwner?.(),drafts:await checkCardWrite(current),buffers:await buffers.read(root),
      revisions:await revisions.read(root),ledger:await reviews.unlocked(root),
      reads:projectReads(root,contentPath,localizationEntries,readStudioOwnership)}
  }})
  async function scanCurrent(root,modId){
    const result=await api(new Request('http://studio.invalid/api/mod-studio',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'scan',projectRoot:root})}))
    const value=await result.json()
    if(!value.ok||value.root!==root||!modId||value.project?.modId!==modId)stale('工程身份变化，请重新打开。')
    return value
  }
  if (initial.ok && selected?.root && !startupIssue && !initial.project) await recover('上次工程加载失败，请检查工程配置与文件。')
  if (initial.project) await remember(initial.project)

  async function browseDirectory(input) {
    if (typeof input !== 'string' || !path.isAbsolute(input)) throw new Error('Enter an absolute directory path.')
    checkExcluded(path.resolve(input))
    const resolved = await realpath(input)
    checkExcluded(resolved)
    if (within(dataRoot, resolved)) throw new Error('The studio data directory cannot be browsed as source.')
    if (!(await stat(resolved)).isDirectory()) throw new Error('Choose an actual directory, not a file.')
    return resolved
  }
  let driveRoots
  async function sourceRoots() {
    driveRoots ??= (async () => {
      const candidates = process.platform === 'win32'
        ? Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index) + ':\\')
        : ['/']
      return (await Promise.all(candidates.map(async root => {
        try { return { name: root, path: await browseDirectory(root) } } catch { return null }
      }))).filter(Boolean)
    })()
    return driveRoots
  }
  async function listDirectory(input, purpose = 'project') {
    if (!['project', 'source'].includes(purpose)) throw new Error('Invalid directory picker purpose.')
    const folder = await browseDirectory(input || workspaceRoot)
    const entries = []
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const target = path.join(folder, entry.name)
      const isDirectory = entry.isDirectory() || (entry.isSymbolicLink() && await stat(target).then(info => info.isDirectory(), () => false))
      if (isDirectory) entries.push({ name: entry.name, path: target })
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    const crumbs = []
    for (let current = folder; ; current = path.dirname(current)) {
      crumbs.unshift({ name: path.basename(current) || current, path: current })
      if (path.dirname(current) === current) break
    }
    return { path: folder, entries, crumbs, roots: await sourceRoots(), truncated: false }
  }
  // External reference picker: list any user-picked folder with the supported
  // document files alongside its subdirectories.
  async function listExternalFiles(input) {
    const folder = await browseDirectory(input)
    const entries = []
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const target = path.join(folder, entry.name)
      if (entry.isDirectory()) { entries.push({ name: entry.name, path: target, kind: 'dir' }); continue }
      if (!entry.isFile() || !DOC_PATTERN.test(entry.name)) continue
      const info = await stat(target).catch(() => null)
      if (!info) continue
      entries.push({ name: entry.name, path: target, kind: 'file', format: path.extname(entry.name).slice(1).toLowerCase(), size: info.size })
    }
    entries.sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name, 'zh-CN') : a.kind === 'dir' ? -1 : 1)
    const crumbs = []
    for (let current = folder; ; current = path.dirname(current)) {
      crumbs.unshift({ name: path.basename(current) || current, path: current })
      if (path.dirname(current) === current) break
    }
    return { path: folder, entries, crumbs, roots: await sourceRoots(), truncated: false }
  }
  async function guardDocument(input) {
    const current = await state()
    const target = path.isAbsolute(input) ? input : path.resolve(current.root || workspaceRoot, input)
    return contentPath(target, current.root)
  }
  async function guardExternalDocument(input) {
    const requested = externalDocumentPath(input)
    checkExcluded(requested)
    const resolved = await realpath(requested)
    checkExcluded(resolved)
    if (within(dataRoot, resolved)) throw Error('Cannot reference a document inside studio data.')
    return externalDocumentPath(resolved)
  }
  async function guardConceptInput(args) {
    if (!args.docUid || (typeof args.text === 'string' && args.text.trim())) return
    const current = await state()
    const doc = current.drafts?.design?.find(entry => entry.uid === args.docUid)
    if (!doc?.sourcePath) return
    const expanded = doc.sourcePath.replace(/^~(?=$|[\\/])/, os.homedir())
    args.path = await contentPath(path.resolve(expanded), current.root)
    delete args.docUid // Upstream must read the canonical checked path.
  }
  async function guardCreate(args) {
    // The chosen parent need not be a project or a workspace. Restrict creation
    // to its single direct child, independently of the currently open project.
    const input = args.parentDir
    const parent = await browseDirectory(input)
    const folder = String(args.folderName ?? '').trim() || String(args.modId ?? '').trim()
    if (!folder || /[\\/:*?"<>|\x00-\x1f]|\.$/.test(folder) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(folder)) {
      throw new Error('请填写有效的单层工程文件夹名。')
    }
    const target = path.join(parent, folder)
    checkExcluded(path.resolve(input, folder), true)
    checkExcluded(target, true)
    if (within(dataRoot, target) || within(target, dataRoot)) throw new Error('工程目录不能与创作台数据目录重叠。')
    const existing = await lstat(target).catch(error => { if (error.code !== 'ENOENT') throw error })
    if (existing?.isSymbolicLink()) throw new Error('不能在链接或目录联接上创建工程，请直接选择目标父目录。')
    if (existing && (!existing.isDirectory() || (await readdir(target)).length)) throw new Error('目标目录非空或已存在同名文件，请选择其他目录或打开已有工程。')
    args.parentDir = parent
    args.folderName = folder
    if (args.gameInstall) checkExcluded(path.resolve(args.gameInstall), true)
  }
  // Cancellation must bypass the queue blocked by the compile it cancels.
  let compiling = null
  async function cancelCompile(payload) {
    if (!compiling || compiling.root !== payload?.projectRoot || compiling.id !== payload?.compileId) {
      return {status:409,body:{ok:false,error:{code:'mod-studio/project-changed',message:'工程或编译任务已变更。'}}}
    }
    compiling.controller.abort()
    return {status:200,body:{ok:true}}
  }
  async function dispatchNow(action, payload = {}) {
    if (typeof action !== 'string' || !payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid studio action or payload.')
    const args = { ...payload, action }
    await guardStudioStorage()
    if(action==='vanilla-library'){
      try{
        const result=await vanilla(args)
        return {status:200,body:{ok:true,...result}}
      }catch(error){return {status:409,body:{ok:false,error:{code:'mod-studio/vanilla',message:error.code?'请检查原版目录与访问权限。':error.message}}}}
    }
    if (action === 'read-external-doc') return { status: 200, body: await readExternalDocument(await guardExternalDocument(args.path)) }
    if (action === 'external-list') return { status: 200, body: { ok: true, ...(await listExternalFiles(args.path)) } }
    if (action === 'import-external-buffer') return { status: 200, body: await readExternalBuffer(args) }
    // The panel restores its page from this copy instead of a second round trip.
    if (action === 'state') return { status: 200, body: await withLastTab(await state()) }
    if(action==='desktop-ai-settings-read'||action==='desktop-ai-settings-save'){
      const current=await state()
      if(!current.root||args.projectRoot!==current.root||!current.project?.modId||args.modId!==current.project.modId)
        return {status:409,body:{ok:false,error:{code:'studio-codex/project-changed',message:'工程或 Mod 身份已变化。'}}}
      try{
        const {normalizeDesktopSettings,normalizeCliSettings}=await import('./shell/recognition-options.mjs')
        const cli=args.cli===true&&!!recognitionCli
        const normalize=cli?normalizeCliSettings:normalizeDesktopSettings
        const prefs=cli?local.cliSettings:local.aiSettings
        if(action==='desktop-ai-settings-read'){
          const saved=await prefs.get(current.root,current.project.modId)
          return {status:200,body:{ok:true,settings:normalize(saved?.modId===current.project.modId?saved.settings:undefined)}}
        }
        if(typeof args.settings?.model!=='string'||typeof args.settings?.effort!=='string')
          throw Error('请完整选择模型和推理强度。')
        const settings=normalize(args.settings)
        await prefs.save(current.root,{modId:current.project.modId,settings:{model:settings.model,effort:settings.effort}})
        return {status:200,body:{ok:true,settings:{model:settings.model,effort:settings.effort}}}
      }catch(error){return {status:400,body:{ok:false,error:{code:'studio-codex/ai-settings',message:error.message}}}}
    }
    if (action === 'startup-issue') return { status: 200, body: { ok: true, issue: startupIssue } }
    if(action==='desktop-ai-release'){
      const current=await state()
      if(!desktopTasks?.release||!current.root||!current.project?.modId||
        args.projectRoot!==current.root||args.modId!==current.project.modId||
        args.confirm!==true||typeof args.id!=='string'||!args.id||typeof args.jobId!=='string'||!args.jobId||
        !args.settings?.model||!args.settings?.effort)
        return {status:409,body:{ok:false,error:{code:'studio-codex/task-changed',message:'请重新核对当前工程、聊天和任务。'}}}
      try{
        if(await projectPath(current.root)!==current.root)throw Error()
        const {released}=await desktopTasks.release({root:current.root,modId:current.project.modId,jobId:args.jobId,
          id:args.id,settings:args.settings,confirm:true,threadId:args.threadId,...(args.projectId?{projectId:args.projectId}:{})})
        if(!released)throw Error()
        return {status:200,body:{ok:true,released:true}}
      }catch{return {status:409,body:{ok:false,error:{code:'studio-codex/task-changed',message:'任务已变化、取消或尚未请求材料，请重新核对。'}}}}
    }
    if(action==='desktop-ai-opened'){
      const current=await state()
      if(!desktopTasks?.opened||!current.root||args.projectRoot!==current.root||!current.project?.modId||
        args.modId!==current.project.modId||!args.id||!args.jobId)stale('工程已变化。')
      await desktopTasks.opened({root:current.root,modId:args.modId,jobId:args.jobId,taskId:args.id,copyOnly:args.copyOnly===true})
      return {status:200,body:{ok:true}}
    }
    if(action==='desktop-ai-next'){
      const current=await state()
      if(!desktopTasks||args.projectRoot!==current.root||args.modId!==current.project?.modId)stale('工程已变化，未打开聊天。')
      return {status:200,body:{ok:true,handoff:await desktopTasks.next({root:current.root,modId:args.modId,jobId:args.jobId})}}
    }
    if (action === 'recent-list' || action === 'recent-forget') {
      const entries = action === 'recent-list' ? await local.recent.list() : await local.recent.forget(args.root)
      return { status: 200, body: { ok: true, recent: await availability(entries) } }
    }
    let buildInfo={}
    const scopedActions = new Set(['layout-read','layout-save','mechanism-library-read','mechanism-library-save','edit-buffer-put','edit-buffer-read','edit-buffer-remove','locale-fill','locale-coverage','project-file-list','sync-recover','sync-inspect','sync-apply','studio-editors','studio-editor-select','studio-settings','studio-manifest','project-design-save','project-file-open','compile-record','ai-code-read','project-file-read','project-record-read','project-record-append','pending-summary','ui-state','delete-character','delete-character-preset','replace-character','delete-card','parse-mechanisms','mechanism-plan','mechanism-write', 'pools', 'create-pool', 'delete-pool', 'compile-project', 'concept', 'concept-text', 'parse-concept', 'save-concept', 'clear-concept', 'project-settings', 'save-drafts', 'clear-project', 'scan', 'sync', 'assets', 'read-doc', 'localize', 'translate-localization', 'create-enum', 'parse-design', 'import-presets', 'preview-generation', 'adapt-check', 'adapt-deps'])
    const ruleAction=action==='desktop-rules-read'||action==='desktop-rules-save'
    if (action.startsWith('source-ops-') || action.startsWith('b2-') || action.startsWith('collab-') || ruleAction || scopedActions.has(action) || action.startsWith('card-values-') || action.startsWith('entry-') || action.startsWith('review-') || action.startsWith('studio-git-') || action.startsWith('studio-release-') || action.startsWith('studio-workshop-')) {
      const current = await state()
      if (typeof args.projectRoot !== 'string' || args.projectRoot !== current.root) return {
        status: 409, body: { ok: false, error: { code: 'mod-studio/project-changed', message: 'The selected project changed. Reload the studio before retrying.' } },
      }
      const root = current.root
      const success = data => ({status:200,body:{ok:true,...data}})
      const reads = projectReads(root,contentPath,localizationEntries,readStudioOwnership)
      reads.resourceLibrary=current.project?.library
      try {
        if(action==='studio-git-restore'||action.startsWith('source-ops-')||action.startsWith('b2-')||['mechanism-library-read','mechanism-library-save','layout-read','layout-save'].includes(action)){
          const guard=async()=>{
            if(!current.project?.modId||await projectPath(root)!==root||(await readJson(selection))?.root!==root)stale()
            await checkIdentity(root,{modId:current.project.modId,manifest:current.project.modJsonFile,csproj:current.project.csproj})
          }
          if(action==='studio-git-restore'||action.startsWith('source-ops-')||action.startsWith('b2-')){
            await guard()
            if(['b2-vanilla-read','b2-vanilla-save'].includes(action))return success(await vanillaSettings(root,current.project.modId,args,guard))
            if(action.startsWith('b2-godot-'))return success(await godotEditor({root,modId:current.project.modId,args,guard}))
            if(['b2-visual-save','b2-sound-output','b2-resource-retain','b2-cues-save','b2-object-output','source-ops-batch','studio-git-restore','b2-resource-undo','b2-resource-organize','source-ops-refactor','source-ops-revert','source-ops-constant','source-ops-flow','source-ops-save','source-ops-undo','source-ops-recover','b2-resource-import','b2-new-folder','b2-resource-bind','b2-restore'].includes(action)){
              await ensureGroupSettled(current)
              await entryEdit.guard(current)
              await reviews.unlocked(root)
            }
            if(action==='studio-git-restore')return success(await releaseAction(root,action,args,{...current,nativeDsh,compile:await local.compile.get(root),sourceContext:{reads,local,guard}}))
            if(action.startsWith('b2-resource-')){
              const result=transfer({root,modId:current.project.modId,args})
              if(result)return success(result)
            }
            const handler=action.startsWith('b2-art-')?artBrief:action==='b2-media-integrity'?mediaIntegrity:action==='b2-sound-output'?soundOutput:action==='b2-spine-read'?spineRead:action.startsWith('b2-visual-')?visualSlots:action.startsWith('b2-cues-')?soundCues:action==='b2-object-output'?objectOutput:action.startsWith('source-ops-')?sourceOperations:studioOperations
            return success(await handler({root,modId:current.project.modId,args,reads,guard,local,current,
              readFlowDrafts:async()=>{
                const fresh=await scanCurrent(root,current.project.modId)
                if(fresh.project.library!==current.project.library)stale('工程框架已切换，请刷新后重新预览。')
                return {...await reviews.readDrafts(fresh),editing:[...await buffers.read(root),...await revisions.read(root)].map(r=>r.value)}
              },
              readMediaRefs:async()=>[await local.review.drafts(root)??current.drafts,await buffers.read(root),await revisions.read(root)]}))
          }
          if(action.startsWith('layout-')){
            if(action==='layout-save')await ensureGroupSettled(current)
            return success(await layoutSettings(root,current.project.modId,args,guard))
          }
          return success(await mechanismLibrary(root,current.project.modId,args,reads,guard))
        }
        if(action.startsWith('collab-')){
          if(!root||!current.project?.modId||await projectPath(root)!==root)stale()
          return success(await collaboration(current,args))
        }
        if(['sync','sync-apply','sync-recover','compile-project','entry-impl-apply','entry-impl-undo','entry-impl-batch-start',
          'entry-impl-batch-resume','entry-impl-batch-repair','entry-impl-batch-retry','entry-apply','entry-undo','entry-recover',
          'card-values-apply','card-values-undo','review-inspect','review-apply','review-complete','review-undo-apply',
          'delete-card','delete-character','replace-character','mechanism-write',
          'create-pool','delete-pool','create-enum','localize','translate-localization','project-settings'].includes(action)||
          action.startsWith('studio-release-')||action.startsWith('studio-workshop-'))await ensureGroupSettled(current)
        if(ruleAction){
          const {modId}=args
          const verify=async()=>{
            if(!(desktopTasks||nativeDsh)||!modId||current.project?.modId!==modId||await projectPath(root)!==root||
              (await readJson(await guardData(selection)))?.root!==root)stale('工程或 Mod 身份已变化。')
          }
          await verify()
          const run=async(empty=false)=>{
            await verify()
            await scanCurrent(root,modId)
            await verify()
            const ledger=await reviews.unlocked(root)
            const value=await readWorkspace(root)
            if(empty!==(value===null))stale('设计已变化，请刷新后核对。')
            return success(await ruleDecisions(local.ruleDecisions,root,modId,ledger,value,args))
          }
          // Reading an empty project must not create a .modstudio directory.
          if(await readWorkspace(root)===null){
            if(action==='desktop-rules-save')stale('请先保存设计再核对规则。')
            return await run(true)
          }
          return await withWorkspaceLock(root,run)
        }
        if(action.startsWith('card-values-')){
          if(!args.modId||current.project?.modId!==args.modId)stale('工程身份变化，请重新打开卡牌。')
          // The shared lock creates its parent directory. Reject a stale or
          // read-only project before acquiring it, then recheck under the lock.
          if(['card-values-preset','card-values-apply','card-values-undo'].includes(action))await checkCardProject(root)
          if(action==='card-values-preset')return await withWorkspaceLock(root,async()=>{
            await checkCardProject(root)
            const fresh=await scanCurrent(root,args.modId)
            const drafts=updateCardPreset(fresh,await checkCardWrite(fresh),args)
            await checkCardProject(root)
            await invoke('save-drafts',{projectRoot:root,drafts})
            return {status:200,body:await state()}
          })
          const edit=async()=>success(await cardEditor.edit(current,reads,args))
          if(action==='card-values-apply'||action==='card-values-undo')return await withWorkspaceLock(root,edit)
          return await edit()
        }
        if(action.startsWith('entry-test-')){
          if(!args.modId||args.modId!==current.project?.modId)stale()
          if(!['entry-test-read','entry-test-log','entry-test-restore'].includes(action))await ensureGroupSettled(current)
          return success(await testing.run({root,modId:args.modId},args))
        }
        if(action.startsWith('entry-fields-')){
          if(!args.modId||current.project?.modId!==args.modId||await projectPath(root)!==root)stale('工程已切换，请重新核对。')
          return success(await fieldSync.run(current,args))
        }
        if(action.startsWith('entry-')){
          if(!args.modId||current.project?.modId!==args.modId||await projectPath(root)!==root)stale('工程身份变化，请重新打开。')
          if(action.startsWith('entry-impl-'))return success(await implementation.run(current,args))
          if(action.startsWith('entry-ai-')){
            const source=['entry-ai-plan','entry-ai-start'].includes(action)?await scanCurrent(root,args.modId):current
            return success(await entryAI.run(source,args,reads))
          }
          const change=await entryEdit.run(current,args,reads)
          if(!['entry-read','entry-preview'].includes(action)){
            change.state=await scanCurrent(root,args.modId)
            change.state.reviewEpoch=(await local.review.get(root))?.epoch
          }
          return success(change)
        }
        if(['sync','sync-apply','localize','delete-character','delete-card','replace-character','delete-character-preset',
          'project-design-save','review-apply','review-complete','review-undo-apply','locale-fill','translate-localization'].includes(action))await entryEdit.guard(current)
        if(action.startsWith('review-')){
          if(await projectPath(root)!==root)stale('工程实际路径已改变，请重新打开。')
          return success(await reviews.run(current,args))
        }
        if(action==='save-drafts'||args.drafts&&['delete-character','delete-character-preset','replace-character','delete-card','import-presets','sync','localize'].includes(action))
          await reviews.checkSave(current,args)
        else if(['delete-character','delete-character-preset','replace-character','delete-card','import-presets','sync','sync-apply','localize'].includes(action))
          await reviews.unlocked(root)
        if (['delete-character','delete-character-preset','replace-character','delete-card'].includes(action)) {
          if (args.confirm !== true) return {status:400,body:{ok:false,error:{code:'studio-codex/confirm',message:'请先确认删除或替换操作。'}}}
          if (await projectPath(root) !== root) throw Error('工程实际路径已改变，请重新打开。')
          if(action!=='delete-character-preset')await guardDestructive(await scanCurrent(root,current.project.modId),args)
        }
        if((action==='mechanism-plan'||action==='mechanism-write')&&args.mechanism?.docId){
          args.mechanism=await confirmedMechanism(root,args.mechanism)
        }
        if(action==='translate-localization'&&args.confirmOnline!==true)throw Error('请先确认将中文本地化内容发送给在线翻译服务。')
        if (action === 'compile-record') return success({record:await local.compile.get(root)})
        if (action.startsWith('studio-') || ['translate-localization','edit-buffer-put','edit-buffer-read','edit-buffer-remove','locale-fill','locale-coverage','project-file-list','sync-recover','sync-inspect','sync-apply','project-design-save','project-file-open','ai-code-read','project-file-read','project-record-read','project-record-append','pending-summary','ui-state','compile-project','project-settings','adapt-check','adapt-deps'].includes(action)) {
          if (await projectPath(root) !== root) throw Error('工程实际路径已改变，请重新打开。')
        }
        if(action==='edit-buffer-read'){
          const records=await buffers.read(root)
          if(args.includeSourceCards===true)records.push(...await revisions.read(root))
          return success({records})
        }
        if(action==='edit-buffer-put'||action==='edit-buffer-remove'){
          const put=action==='edit-buffer-put',id=put?args.record?.id:args.id
          const [kind,uid]=JSON.parse(id)
          const original=kind==='cards'&&typeof uid==='string'&&uid.startsWith('source-card:')
          const target=original?revisions:buffers
          if(put){
            if(original!==(args.record?.value?.sourceCard===true))throw Error('原卡修改稿身份不匹配。')
            await target.put(root,args.record,args.previousRev)
          }else if(!await target.remove(root,id,args.rev))return {status:409,body:{ok:false,error:{code:'studio-codex/stale-draft',message:'草稿有更新，未清除。请刷新核对。'}}}
          return success({})
        }
        if(action==='locale-coverage')return success(await reads.inspect(current))
        if(action==='locale-fill')return success(await reads.fill(current,args))
        if(action==='project-file-list')return success(await reads.fileList())
        if(action==='translate-localization'){
          if(args.overwrite)throw Error('补译不允许覆盖已有译文。')
          if(args.localeRevision!==(await reads.coverage(current.project.modId)).localeRevision)throw Error('本地化文件已变化，请刷新并重新确认。')
          args.overwrite=false
        }
        if (action === 'project-settings' && current.project?.modJsonFile) {
          if(args.externalDependencies!==undefined){
            const snapshot=await settings(current,reads,{action:'studio-settings'})
            if(snapshot.revision!==args.manifestRevision)throw Error('工程清单已更改，请重新读取后再编辑依赖。')
            const ids=args.externalDependencies
            if(!Array.isArray(ids)||ids.length>40||ids.some(id=>typeof id!=='string'||!/^[A-Za-z0-9_.-]{1,80}$/.test(id)||/(^|[-_.])(baselib|ritsulib)$/i.test(id))||new Set(ids.map(x=>x.toLowerCase())).size!==ids.length)throw Error('依赖列表无效，未修改清单。')
          }
          const manifest = path.resolve(root,current.project.modJsonFile)
          if (!within(root,manifest) || !within(root,await realpath(manifest))) throw Error('工程清单路径已改变。')
        }
        if (action === 'compile-project') buildInfo={library:current.project.library,modVersion:current.project.version,
          beforeBuild:await observeBuild(current)}
        if (action === 'adapt-check') return success(await checkVersions({root,project:current.project,state:current}))
        if (action === 'adapt-deps') return success(await checkDependencyRepos({root,contentPath}))
        if (action.startsWith('studio-workshop-')) {
          if (action === 'studio-workshop-info') return success(await workshopInfo({state:current}))
          if((!current.project?.modJsonFile||!current.project.modId||
             typeof current.project.version!=='string'||!current.project.version.trim()))
            throw Error('未识别到有效的工程清单、Mod ID 和版本，请先核对根目录并重新扫描。')
          const input={root,state:{...current,nativeDsh,workshopPreparations,withTargetGuard:targetGuard(current)},contentPath,args}
          if (action === 'studio-workshop-prepare') return success(await workshopPrepare(input))
          if (action === 'studio-workshop-publish') return success(await workshopPublish(input))
          throw Error('未知的创意工坊操作。')
        }
        if (action.startsWith('studio-git-')||action.startsWith('studio-release-')){
          const input={...current,nativeDsh,compile:await local.compile.get(root)}
          if(action.startsWith('studio-release-')){
            if(await projectPath(root)!==root)stale()
            return await withWorkspaceLock(root,()=>targetGuard(current)(async (activeTargets,debugHashes)=>{
              return success(await releaseAction(root,action,args,{...input,activeTargets,debugHashes,contentPath}))
            }))
          }
          return success(await releaseAction(root,action,args,input))
        }
        if(action==='studio-editors'||action==='studio-editor-select')return success(await editorState(local,root,action==='studio-editor-select'?args.id:undefined,args.refresh===true))
        if(action==='project-file-open'){
          const {editors,selected,missing}=await editorState(local,root)
          const editor=editors.find(x=>x.id===selected)
          if(!editor||missing)throw Error('请在工程设置重新选择编辑器。')
          return success(await openFile(root,reads,args.path,editor.exe,args.line,args.column))
        }
        if(action==='project-design-save'&&args.kind==='design'&&args.name==='workspace'){
          return success(await withWorkspaceLock(root,async()=>{
            const ledger=await reviews.unlocked(root)
            const disk=await readWorkspace(root)
            if((disk!==null||args.revision!==undefined)&&revision(root,disk)!==args.revision)
              stale('设计记录已变化，请刷新后核对，本次未覆盖。')
            await saveDesign(current,args)
            // Remember removals even if the author re-adds the same item before
            // opening the rule panel. A private file error must not undo a design save.
            if((desktopTasks||nativeDsh)&&current.project?.modId)
              await ruleDecisions(local.ruleDecisions,root,current.project.modId,ledger,args.value)
                .catch(error=>console.error('无法更新本机规则复核状态',error.message))
            return {saved:true,revision:revision(root,args.value)}
          }))
        }
        if (action === 'project-design-save')return success(await saveDesign(current,args))
        if(action==='studio-settings')return success(await settings(current,reads,args))
        if(action==='studio-manifest')return success(await withWorkspaceLock(root,()=>settings(current,reads,args)))
        if(action==='ai-code-read'){
          if(typeof args.path!=='string'||!(/\.(cs|gd)$/i.test(args.path))||args.path.split(/[\\/]/).some(x=>x.startsWith('.')))throw Error('关联代码仅限非隐藏目录中的 C# 或 GDScript。')
          return success(await reads.text(args.path))
        }
        if(action==='project-record-read'&&args.kind==='design'&&args.name==='ai-results'){
          const history=await readRecord(root,'design','ai-history')
          return success({value:history?.batches?.[0]??await readRecord(root,'design','ai-results')})
        }
        if (action === 'project-file-read') return success(await reads.text(args.path))
        if (action === 'project-record-read') {
          const value=await readRecord(root,args.kind,args.name)
          if(args.kind==='design'&&args.name==='workspace')return success({value,revision:revision(root,value)})
          return success(args.kind==='design'&&args.name==='issues'?{value,revision:issueRevision(root,value)}:{value})
        }
        if (action === 'project-record-append') {
          if (args.kind !== 'records' || !args.entry || typeof args.entry !== 'object' || Array.isArray(args.entry)) throw Error('记录类型或内容无效。')
          if(args.name==='releases')throw Error('请从发布页核对正式包后保存发布记录。')
          if(args.name==='resolved-issues'){
            const records=await readRecord(root,'records',args.name)
            if(records?.entries?.some(x=>x.version===args.entry.version&&x.id===args.entry.id))return success(records)
          }
          return success(await appendRecord(root,args.kind,args.name,args.entry))
        }
        if (action === 'pending-summary') {
          if(supportsSyncInspection){
            // Reuse the last inspection only while every input is unchanged; the
            // localization gaps are cheap and are always read fresh.
            const fingerprint = digest(JSON.stringify({
              root,
              scan: current.scan?.scannedAt ?? null,
              sync: current.lastSync ?? null,
              manifest: current.manifest ?? null,
              drafts: current.drafts ?? null,
            })) + ':' + await projectStamp(root, current.project?.modId)
            // A broken cache entry must never fail the action; treat it as a miss.
            let cached = null
            try { cached = await local.pending.get(root) } catch {}
            const validInspection = value => value &&
              Array.isArray(value.changes) && value.changes.every(entry => entry && typeof entry.path === 'string' && typeof entry.type === 'string') &&
              Array.isArray(value.conflicts) && value.conflicts.every(entry => entry && typeof entry.path === 'string')
            let inspection = cached?.fingerprint === fingerprint && validInspection(cached.inspection) ? cached.inspection : null
            if(!inspection){
              const started = Date.now()
              const result=await dispatchNow('sync-inspect',{projectRoot:root})
              if(!result.body.ok)return result
              inspection={
                changes:(result.body.changes||[]).map(({path:file,type})=>({path:file,type})),
                conflicts:(result.body.conflicts||[]).map(({path:file,reason,key})=>({path:file,reason,key})),
              }
              try { await local.pending.save(root,{fingerprint,inspection,at:new Date().toISOString(),ms:Date.now()-started}) } catch {}
            }
            const {missingLocalization,noPrimary}=await reads.pending(current,[])
            const {changes,conflicts}=inspection
            return success({missingLocalization,noPrimary,unwritten:changes.length,writeCounts:pendingWriteCounts(changes),changedItems:changedItems(changes),conflicts:[...new Set(conflicts.map(x=>x.path))]})
          }
          const preview = await dispatchNow('preview-generation',{projectRoot:root,includeContent:true})
          if (!preview.body.ok) return preview
          return success(await reads.pending(current,preview.body.files))
        }
        if (action === 'ui-state') {
          if (args.read === true) return success({tab:(await local.ui.get(root))?.tab ?? null})
          if(typeof args.contentFolded==='boolean'&&args.tab===undefined){
            const prior=await local.ui.get(root)
            await local.ui.save(root,{...prior,contentFolded:args.contentFolded})
            return success({contentFolded:args.contentFolded})
          }
          const tab=typeof args.tab==='string'&&/^[a-z][a-z0-9-]{0,32}$/.test(args.tab)?args.tab:null
          if(!tab)throw Error('页面标识无效。')
          await local.ui.save(root,{...await local.ui.get(root),tab,at:new Date().toISOString()})
          return success({tab})
        }
      } catch (error) {
        return {status:error.status===409?409:400,body:{ok:false,error:{code:error.code?.startsWith('studio-codex/') ? error.code : 'studio-codex/file-forbidden',message:error.message}}}
      }
    }
    if (action === 'directory-list') return { status: 200, body: { ok: true, ...(await listDirectory(args.path, args.purpose)) } }
    if (action === 'set-project') {
      args.root = await projectPath(args.root)
      if (args.relocateFrom !== undefined) {
        const recent = await local.recent.list()
        const old = recent.find(x=>x.root===args.relocateFrom)
        if (!old?.modId || !old.manifest || recent.some(x=>path.relative(x.root,args.root)===''))
          throw Error('原记录缺少工程标识或目标已登记，请单独打开工程。')
        if (!await lstat(old.root).then(()=>false,error=>error.code==='ENOENT'))
          throw Error('旧目录仍存在或无法确认，不能重新定位。')
        await checkIdentity(args.root,old,true)
      } else {
        await checkRemembered(args.root)
      }
    }
    const createAndOpen = action==='create-project' && args.openAfterCreate!==false && !args.externalDependencies?.length
    if (action === 'create-project') {
      await guardCreate(args)
      if (createAndOpen) args.openAfterCreate=false
    }
    if (action === 'source-configure') args.path = args.path ? await sourcePath(args.path) : ''
    const externalConcept = ['parse-concept', 'save-concept'].includes(action) && args.external === true && !!args.path
    if (externalConcept) {
      const absolute = await guardExternalDocument(args.path)
      if (/\.pdf$/i.test(absolute)) throw new Error('PDF 概念文档请先转为 DOCX 或 Markdown。')
      const info = await stat(absolute).catch(() => null)
      if (!info?.isFile()) throw new Error('文件不存在或不是普通文件：' + absolute)
      if (info.size > EXTERNAL_DOC_LIMIT) throw new Error('文档超过 20 MiB。')
      args.path = absolute
    }
    if (['read-doc', 'parse-design', 'parse-concept', 'save-concept', 'parse-mechanisms'].includes(action) && args.path && !externalConcept) {
      const checked = await guardDocument(args.path)
      if (action === 'read-doc') {
        const current = await state()
        if (!current.root || !within(current.root, checked)) throw new Error('Document is outside the selected project.')
        args.path = path.relative(current.root, checked)
      } else args.path = checked
    }
    if (['parse-concept', 'save-concept'].includes(action)) await guardConceptInput(args)
    let response
    if (action === 'compile-project') compiling = {root:args.projectRoot,id:args.compileId,controller:new AbortController()}
    try {
      const execute = () => api(new Request('http://studio.invalid/api/mod-studio', {
        signal: compiling?.controller.signal,
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args),
      }))
      if(action==='project-settings'){
        return await withWorkspaceLock(args.projectRoot,async()=>{
          const live=await state()
          if(live.root!==args.projectRoot||await projectPath(live.root)!==live.root)stale()
          if(args.externalDependencies!==undefined){
            const reads=projectReads(live.root,contentPath,localizationEntries,readStudioOwnership)
            if((await settings(live,reads,{action:'studio-settings'})).revision!==args.manifestRevision)stale()
          }
          const reply=await execute()
          return {status:reply.status,body:await reply.json()}
        })
      }
      response = ['save-drafts','import-presets','delete-card','delete-character','replace-character','delete-character-preset',
        'sync','sync-apply','sync-recover','localize','translate-localization','mechanism-write','create-pool','delete-pool','create-enum'].includes(action)
        ? await withWorkspaceLock(args.projectRoot,execute) : await execute()
    } catch (error) {
      if (action === 'compile-project') await local.compile.save(args.projectRoot,{...buildInfo,compileId:args.compileId,at:new Date().toISOString(),projectRoot:args.projectRoot,passed:false,error:{code:error.code,message:error.message}})
      throw error
    } finally { if (action === 'compile-project') compiling = null }
    const body = await response.json()
    if(action==='create-project' && body.ok && body.opened===false){
      if(createAndOpen){
        try {
          const opened=await invoke('set-project',{root:await projectPath(body.root)})
          Object.assign(body,opened,{opened:true})
        } catch(error) { body.openError='工程已创建，打开失败：'+error.message }
      }
      if(!body.opened){
        await registerCreated(body)
        return {status:response.status,body}
      }
    }
    if(action==='sync-inspect'&&body.ok){
      for(const change of body.changes){
        const {previewCode,priorHash}=change
        delete change.previewCode
        delete change.priorHash
        let before
        if(priorHash&&typeof previewCode==='string'){
          const original=await readExact(args.projectRoot,change.path).catch(()=>null)
          if(original!==null&&fingerprint(original)===priorHash)before=original
        }
        const metadata=change.section==='localization'||!change.path.endsWith('.cs')||
          /(?:^|\/)Pools\//i.test(change.path)||
          /^\s*public\s+(?:sealed\s+)?class\s+\w+\s*:\s*TypeList(?:Card|Relic|Potion)PoolModel\b/m.test(previewCode??'')
        change.behavior=localBehavior({...change,before,generated:previewCode,expected:!metadata})
      }
    }
    if (action === 'compile-project') {
      const at = new Date().toISOString()
      const current=await state()
      if(current.root===args.projectRoot)buildInfo.afterBuild=await observeBuild(current)
      await local.compile.save(args.projectRoot,{...body,...buildInfo,compileId:args.compileId,at,projectRoot:args.projectRoot,passed:body.passed === true})
      body.recordedAt = at
    }
    if (body.ok && action === 'set-project') await withLastTab(body)
    if(body.ok&&['source-clear','source-configure'].includes(action))await vanilla({op:'clear'})
    if (body.ok && ['source-clear','source-configure'].includes(action) && startupIssue?.scope === 'mount') startupIssue = null
    if (body.ok && ['set-project','create-project'].includes(action)) await remember(body.project || body.state?.project,action==='set-project'?args.relocateFrom:null)
    if(body.ok&&['set-project','create-project','clear-project'].includes(action)){
      workshopPreparations.clear()
      await implementation.reset()
      fieldSync.reset()
      await testing.reset()
      cardEditor.reset()
      entryAI.reset()
      entryEdit.reset()
      await reviews.reset(projectPath)
    }
    if (action === 'project-defaults' && body.ok) body.defaultParent = workspaceRoot
    return { status: response.status, body }
  }
  async function agentNow(input) {
    const args = { ...input }
    await guardStudioStorage()
    if (['ai-result','git-status','commit-draft'].includes(args.action)){
      const current=await state()
      if(!current.root || args.projectRoot!==current.root || await projectPath(current.root)!==current.root)throw Error('工程已切换，请重新获取状态。')
      if(args.action==='ai-result')return reviews.receive(current.root,args,receiveAI)
      const status=await dispatchNow('studio-git-status',{projectRoot:current.root})
      if(!status.body.ok)throw Error(status.body.error.message)
      const git=status.body
      const files=(git.files||[]).filter(entry=>entry?.selected).slice(0,40)
      const text=[
        'Git '+(git.repo?'仓库':'目录')+' · 分支 '+(git.branch||'(未命名)')+' · HEAD '+(git.head?String(git.head).slice(0,8):'(无提交)'),
        ...files.map(entry=>'  '+String(entry.status||'').trim()+' '+entry.path),
        git.repo&&!files.length?'  工作区没有待提交的工程文件':'',
        git.remote?'远端 '+git.remote:'',
        git.blocked?'远端配置已阻断，请在 Git 客户端核对后再推送':'',
        '',
        git.message||'',
      ].filter(line=>typeof line==='string').join('\n').trim()
      return {text,action:args.action,data:git}
    }
    if (args.action === 'open') {
      args.project = await projectPath(args.project)
      await checkRemembered(args.project)
      if (args.source) args.source = await sourcePath(args.source)
    }
    if (args.action === 'create') await guardCreate(args)
    if (['parse', 'import', 'concept-import'].includes(args.action) && args.path) args.path = await guardDocument(args.path)
    if (args.action === 'concept-import') await guardConceptInput(args)
    let writeRoot
    if(['import','sync','localize'].includes(args.action)&&args.write){
      const current=await state()
      writeRoot=current.root
      if(current.root){await ensureGroupSettled(current);await entryEdit.guard(current);await reviews.unlocked(current.root)}
    }
    const execute=()=>tool.execute(args, { signal: new AbortController().signal })
    const result = writeRoot?await withWorkspaceLock(writeRoot,execute):await execute()
    if (args.action === 'defaults' && result?.data) {
      result.data.defaultParent = workspaceRoot
      result.text = String(result.text || '').replace(/^Default parent:.*$/m, () => 'Default parent: ' + workspaceRoot)
    }
    if (args.action==='create' && result.data?.opened===false && result.data.root) await registerCreated(result.data)
    if (args.action === 'open' && args.source && result.data?.project && startupIssue?.scope === 'mount') startupIssue = null
    if (args.action === 'open' || (args.action === 'create' && result.data?.opened)) {
      workshopPreparations.clear()
      await implementation.reset()
      fieldSync.reset()
      await testing.reset()
      cardEditor.reset()
      entryAI.reset()
      entryEdit.reset()
      await reviews.reset(projectPath)
      await remember((await state()).project)
    }
    return result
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
      const file = await contentPath(path.resolve(current.root, cleaned), current.root)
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
    dispatch(action, payload) {
      if (action === 'cancel-compile') return cancelCompile(payload)
      const enqueue = action === 'ui-state' ? serialUI : ['collab-status','collab-list'].includes(action) ? serialBridgeReads : serial
      return enqueue(async()=>{
        const reply=await dispatchNow(action,payload)
        const b=reply.body
        if(b.ok&&b.root&&b.drafts&&b.reviewEpoch===undefined){
          const record=await local.review.get(b.root).catch(()=>null)
          if(record?.epoch)b.reviewEpoch=record.epoch
        }
        return reply
      })
    },
    agent: args => serial(() => agentNow(args)),
    image: (...args) => serial(() => imageNow(...args)),
    parameters: tool.parameters,
  }
}
