import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Archify integration: candidate mapping, plugin discovery and the CLI render
// bridge. The render checks only run when the opt-in plugin is installed.
const workspace = path.resolve('.')
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mod-studio-archify-'))
process.env.DSH_HOME = path.join(tempRoot, 'dsh-home')
await fs.mkdir(process.env.DSH_HOME, { recursive: true })

const model = await import(pathToFileURL(path.join(workspace, 'adapters/codex/src/shell/design-archify-model.mjs')).href)
const { createStore } = await import(pathToFileURL(path.join(workspace, 'index.js')).href)

let failed = 0
const check = (name, condition, detail) => {
  if (condition) console.log(`PASS ${name}`)
  else {
    failed += 1
    console.log(`FAIL ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail).slice(0, 900)}`)
  }
}

const logic = {
  title: '夜暗逻辑结构', summary: '法力与持器分层。',
  layers: [{ name: '表现层' }, { name: '逻辑层' }, { name: '数据层' }],
  components: [
    { name: 'NManaPanel', kind: 'ui', layer: '表现层', role: '显示法力池', dependencies: ['ManaService'] },
    { name: 'ManaService', kind: 'service', layer: '逻辑层', role: '法力收支与切换', dependencies: ['ManaState'] },
    { name: 'ManaState', kind: 'class', layer: '逻辑层', role: '保存三池' },
    { name: 'ManaStore', kind: 'data', layer: '数据层', role: '持久化' },
  ],
  flows: [{ from: 'ManaService', to: 'ManaStore', label: '写入' }],
}
const network = {
  title: '回合数据流', summary: '从触发到结算',
  lanes: ['回合开始', '打出卡牌', '结算', '反馈', '回合结束'],
  nodes: [
    { id: 'turn', label: '回合开始', kind: 'event', lane: '回合开始' },
    { id: 'play', label: '打出手牌', kind: 'event', lane: '打出卡牌' },
    { id: 'mana', label: 'ManaService', kind: 'service', lane: '结算' },
    { id: 'damage', label: '伤害结算', kind: 'service', lane: '反馈' },
    { id: 'end', label: '回合结束', kind: 'event', lane: '回合结束' },
  ],
  edges: [
    { from: 'turn', to: 'play', label: '进入出牌' },
    { from: 'play', to: 'mana', label: '消耗' },
    { from: 'mana', to: 'damage', label: '传递' },
    { from: 'damage', to: 'end', label: '结束' },
  ],
}
const fallbackNetwork = {
  title: '大型网络', summary: '同阶段调用',
  lanes: ['触发', '结算'],
  nodes: Array.from({ length: 6 }, (_, index) => ({ id: 'node-' + index, label: '节点 ' + index, kind: 'service', lane: '触发' })),
  edges: [{ from: 'node-0', to: 'node-1', label: '同阶段' }],
}
const logicCandidate = model.logicArchitecture(logic)
check('logic candidate is architecture', logicCandidate?.diagram_type === 'architecture' && logicCandidate.components.length === 4 && logicCandidate.boundaries.length === 3)
check('logic candidate has connections', logicCandidate.connections.length >= 2, logicCandidate.connections)
const dataflow = model.networkDataflow(network)
check('dataflow candidate stages/nodes', dataflow?.diagram_type === 'dataflow' && dataflow.stages.length === 5 && dataflow.nodes.length === 5 && dataflow.flows.length === 4)
check('dataflow labels are offset', dataflow.flows.every(flow => flow.labelDy === 26))
const fallback = model.networkDataflow(fallbackNetwork)
check('dense/same-stage network falls back to architecture', fallback?.diagram_type === 'architecture' && fallback.cards.some(card => card.title === '布局说明') && fallback.connections.every(edge => edge.label === undefined), fallback && { type: fallback.diagram_type, cards: fallback.cards?.length })
const hierarchy = model.hierarchyArchitecture({
  title: '代码分层', layers: [{ id: 'ui', label: '表现层' }, { id: 'core', label: '核心层' }],
  nodes: [
    { id: 'panel', label: 'NManaPanel', kind: 'ui', layer: 'ui', description: '界面' },
    { id: 'service', label: 'ManaService', kind: 'interface', layer: 'core', description: '接口' },
  ],
  edges: [{ from: 'panel', to: 'service', label: '调用' }],
})
check('hierarchy candidate maps layers', hierarchy?.components.every(component => component.tag) === true && hierarchy.boundaries.length === 2)

const store = createStore()
await store.load()
const status = await store.archifyStatus()
check('archify status has a definitive answer', typeof status.available === 'boolean', status)
if (status.available) {
  const rendered = await store.archifyRender({ type: 'architecture', candidate: logicCandidate })
  check('archify render returns standalone HTML', rendered.html.startsWith('<!DOCTYPE html>') && rendered.bytes > 100000, { bytes: rendered.bytes, type: rendered.type })
  const dataflowRendered = await store.archifyRender({ type: 'dataflow', candidate: dataflow })
  check('archify renders dataflow without layout errors', dataflowRendered.html.startsWith('<!DOCTYPE html>'), { bytes: dataflowRendered.bytes })
} else {
  console.log('SKIP archify render (plugin not installed in this profile)')
}

const oldProfile = process.env.DSH_PROFILE_DIR
process.env.DSH_PROFILE_DIR = path.join(tempRoot, 'missing-profile')
await fs.mkdir(process.env.DSH_PROFILE_DIR, { recursive: true })
await fs.writeFile(path.join(process.env.DSH_PROFILE_DIR, 'package.json'), JSON.stringify({ name: 'missing', dependencies: {} }))
const missing = await store.archifyStatus()
check('archify reports a missing plugin', missing.available === false && !!missing.installHint, missing)
let missingRender = null
try { await store.archifyRender({ type: 'architecture', candidate: logicCandidate }) } catch (error) { missingRender = error }
check('archify render refuses without plugin', missingRender?.code === 'mod-studio/archify-missing', missingRender?.message)
if (oldProfile === undefined) delete process.env.DSH_PROFILE_DIR
else process.env.DSH_PROFILE_DIR = oldProfile

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS')
process.exitCode = failed ? 1 : 0
