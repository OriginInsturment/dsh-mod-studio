import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Logical-structure documents and the AI network batch schema: the concept
// reference now has two kinds, and graphs must survive validation to be cached.
const workspace = path.resolve('.')
const fixture = path.join(workspace, '.fixtures', 'mod-project')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-logic-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
const projectRoot = path.join(tempRoot, 'TestMod')
await fs.cp(fixture, projectRoot, { recursive: true })
const sourceRoot = path.join(tempRoot, 'GameSource')
await fs.mkdir(sourceRoot, { recursive: true })
await fs.writeFile(path.join(sourceRoot, 'project.godot'), 'config_version=5\n')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_HOME, 'source-area.json'), JSON.stringify({ version: 1, sourcePath: sourceRoot }))

const design = await import(pathToFileURL(path.join(workspace, 'design.js')).href)
const model = await import(pathToFileURL(path.join(workspace, 'adapters/codex/src/shell/design-model.mjs')).href)
const { createStore } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`)
  }
}

const logicDocument = `# 夜暗逻辑结构

法力与持器的分层设计。

## 表现层
- NManaPanel：显示法力池与当前类型。
- NWeaponPanel（表现层）：显示主手、副手与槽位。

## 逻辑层
### ManaService
职责：法力收支、切换与费用结算。
- ManaState：保存三池与当前类型。
接口：IManaService

## 数据层
- ManaStore：持久化法力状态与切换记录。

ManaService 调用 ManaState。
NManaPanel 读取 ManaService。
ManaService → ManaStore。
`
const logic = design.parseLogicDesign(logicDocument, { title: '夜暗逻辑结构' })
check('logic brief format', logic.format === 'mod-studio/logic-brief')
check('logic layers parsed', logic.layers.length >= 2, logic.layers)
check('logic components parsed', ['ManaService', 'ManaState', 'NManaPanel', 'ManaStore'].every((name) => logic.components.some((component) => component.name === name)), logic.components.map((component) => component.name))
check('logic interfaces parsed', logic.interfaces.includes('IManaService'), logic.interfaces)
check('logic call flows parsed', logic.flows.some((flow) => flow.from === 'ManaService' && ['ManaState', 'ManaStore'].includes(flow.to)), logic.flows)
check('logic reference markdown', /分层/.test(design.logicReferenceMarkdown(logic)) && /ManaService/.test(design.logicReferenceMarkdown(logic)))

const conceptDocument = `# 夜暗概念

## 设计理念
夜暗是一个用三系法力换取强攻的角色，核心压力来自维持器具。

## 资源
资源：魔力、神力、灵力
`
const store = createStore()
await store.load()
await store.setProject(projectRoot)
const savedLogic = await store.saveConcept({ text: logicDocument, title: '夜暗逻辑结构', kind: 'logic' })
check('logic reference saved', savedLogic?.kind === 'logic' && savedLogic.brief?.format === 'mod-studio/logic-brief', savedLogic?.brief?.format)
const savedConcept = await store.saveConcept({ text: conceptDocument, title: '夜暗概念', kind: 'concept' })
check('concept reference saved separately', savedConcept?.kind === 'concept' && savedConcept.brief?.format === 'mod-studio/concept-brief')
check('both kinds are stored', (await store.conceptSnapshot('logic'))?.title === '夜暗逻辑结构' && (await store.conceptSnapshot('concept'))?.title === '夜暗概念')
const logicText = await store.conceptText('logic')
check('logic source text on demand', logicText?.text.includes('ManaService') && logicText.kind === 'logic')
const refs = path.join(process.env.DSH_HOME, 'mod-studio', 'concepts')
const logicFile = path.join(refs, (await fs.readdir(refs)).find(name => name.endsWith('.logic.json')))
const oldRecord = JSON.parse(await fs.readFile(logicFile, 'utf8'))
delete oldRecord.brief.parserRevision
oldRecord.brief.components = []
const oldText = JSON.stringify(oldRecord)
await fs.writeFile(logicFile, oldText)
const reopened = createStore()
await reopened.load()
const refreshed = await reopened.conceptSnapshot('logic')
check('old snapshots are redrawn from saved text', refreshed?.brief.parserRevision === 2 && refreshed.brief.components.some(c => c.name === 'ManaService' && c.layer === '逻辑层'))
check('view does not overwrite original or bump revision', refreshed?.revision === oldRecord.revision && await fs.readFile(logicFile, 'utf8') === oldText)
await store.clearConcept('logic')
check('clear logic keeps concept', (await store.conceptSnapshot('logic')) === null && (await store.conceptSnapshot('concept'))?.title === '夜暗概念')

const digest = 'a'.repeat(64)
const dataflow = { nodes: [{ id: 'event', label: '回合开始', kind: 'event' }, { id: 'mana', label: 'ManaService', kind: 'service' }], edges: [{ from: 'event', to: 'mana', label: '触发' }], lanes: ['回合开始', '结算'] }
let dataflowError = null
let accepted = null
try { accepted = model.safeResult({ id: 'graph-1', designDigest: digest, dataflow }) } catch (error) { dataflowError = error }
check('dataflow batch accepted', !dataflowError && accepted?.id === 'graph-1', dataflowError?.message)
let rejected = null
try { model.safeResult({ id: 'graph-2', designDigest: digest, dataflow: { nodes: [{ id: 'a', label: 'A' }], edges: [{ from: 'a', to: 'missing' }] } }) } catch (error) { rejected = error }
check('invalid graph edges rejected', !!rejected, rejected?.message)
const hierarchy = { layers: [{ id: 'ui', label: '表现层' }, { id: 'core', label: '核心层' }], nodes: [{ id: 'panel', label: 'NManaPanel', layer: 'ui', kind: 'class' }, { id: 'service', label: 'ManaService', layer: 'core', kind: 'service' }], edges: [{ from: 'panel', to: 'service' }] }
let hierarchyError = null
try { model.safeResult({ id: 'graph-3', designDigest: digest, hierarchy }) } catch (error) { hierarchyError = error }
check('hierarchy batch accepted', !hierarchyError, hierarchyError?.message)
check('network batch label', model.batchLabel({ id: 'graph-1', dataflow, savedAt: new Date().toISOString() }, 0).includes('数据流网络'))

// The AI write path caches the graph batch; the preview token must be reused.
const { receiveAI } = await import(pathToFileURL(path.join(workspace, 'adapters/codex/src/workspace-actions.mjs')).href)
const emptyDigest = await model.designDigest({ docs: [] })
const batch = { id: 'graph-cache-1', designDigest: emptyDigest, dataflow }
const preview = await receiveAI(projectRoot, { batch, write: false })
check('graph preview returns token', !!preview?.data?.token && preview.data.batch.id === 'graph-cache-1', preview?.data)
await receiveAI(projectRoot, { batch, write: true, token: preview.data.token })
const history = JSON.parse(await fs.readFile(path.join(projectRoot, '.modstudio', 'design', 'ai-history.json'), 'utf8'))
check('graph cached in ai-history', history.batches[0]?.dataflow?.nodes?.length === 2 && history.batches[0].id === 'graph-cache-1', history.batches[0]?.id)

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS')
process.exitCode = failed ? 1 : 0
