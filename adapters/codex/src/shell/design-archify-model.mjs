// Archify candidate builders: pure mapping from the studio's structures to the
// Archify JSON IR. Rendering and plugin discovery stay in the Host.
const COMPONENT_TYPES = new Set(['frontend', 'backend', 'database', 'cloud', 'security', 'messagebus', 'external'])
const TYPE_MAP = {
  ui: 'frontend', frontend: 'frontend',
  data: 'database', database: 'database', store: 'database',
  service: 'backend', backend: 'backend', class: 'backend', interface: 'backend', enum: 'backend', record: 'backend', component: 'backend',
  external: 'external', security: 'security', event: 'messagebus', messagebus: 'messagebus',
}
const idPattern = /^[A-Za-z][A-Za-z0-9_-]*$/

function text(value, max = 240) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}
function componentType(kind) {
  return COMPONENT_TYPES.has(TYPE_MAP[String(kind || '').toLowerCase()]) ? TYPE_MAP[String(kind || '').toLowerCase()] : 'backend'
}
function idFactory() {
  const used = new Set()
  const map = new Map()
  return value => {
    const key = String(value ?? '')
    if (map.has(key)) return map.get(key)
    const base = key.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
    let id = base && /^[A-Za-z]/.test(base) ? base : 'node'
    let index = 2
    while (used.has(id)) id = `${base || 'node'}-${index++}`
    used.add(id)
    map.set(key, id)
    return id
  }
}
function cardsFor(code, layers, components, connections) {
  const cards = []
  cards.push({
    dot: 'cyan',
    title: '结构与规模',
    items: [
      `${layers.length} 个分层 · ${components.length} 个组件 · ${connections.length} 条依赖/调用`,
      `由创作台的${code}解析结果生成，Archify 负责布局与交互`,
    ],
  })
  for (const [index, layer] of layers.slice(0, 5).entries()) {
    const members = components.filter(component => component.layer === layer.name)
    if (!members.length) continue
    const names = members.slice(0, 5).map(component => component.name).join('、')
    const dependencies = connections.filter(edge => members.some(component => component.name === edge.involves)).length
    cards.push({
      dot: ['emerald', 'violet', 'amber', 'rose', 'orange'][index % 5],
      title: layer.name,
      items: [
        `${members.length} 个组件：${names}${members.length > 5 ? ' 等' : ''}`,
        dependencies ? `${dependencies} 条跨组件关系参与本层` : '本层没有显式跨组件关系',
      ],
    })
  }
  return cards.slice(0, 7)
}

function architecture(code, { title, subtitle, layers, components, edges }) {
  const layerNames = layers.map(layer => text(layer.name, 120)).filter(Boolean)
  if (!components.length) return null
  if (!layerNames.length) layerNames.push('逻辑结构')
  const normalizedLayers = layerNames.map((name, index) => ({ id: `layer-${index + 1}`, name }))
  const layerFor = value => {
    const key = text(value, 120)
    return layerNames.find(name => name === key) || layerNames[0]
  }
  const id = idFactory()
  const seenNames = new Set()
  const normalized = components.map(component => ({
    name: text(component.name, 120),
    kind: component.kind,
    layer: layerFor(component.layer),
    role: text(component.role, 600),
    dependencies: Array.isArray(component.dependencies) ? component.dependencies.map(dep => text(dep, 120)) : [],
  })).filter(component => {
    if (!component.name || seenNames.has(component.name)) return false
    seenNames.add(component.name)
    return true
  })
  if (!normalized.length) return null
  const names = new Set(normalized.map(component => component.name))
  const componentIds = new Map(normalized.map(component => [component.name, id(component.name)]))
  const connections = []
  const seen = new Set()
  const push = (from, to, label, variant) => {
    if (!names.has(from) || !names.has(to) || from === to) return
    const a = componentIds.get(from), b = componentIds.get(to)
    const key = `${a}\u0000${b}\u0000${label}`
    if (seen.has(key)) return
    seen.add(key)
    connections.push({ from: a, to: b, label: text(label, 120) || '关系', variant: variant || 'default' })
  }
  for (const component of normalized) for (const dependency of component.dependencies) push(component.name, dependency, '依赖', 'dashed')
  for (const edge of edges || []) push(text(edge.from, 120), text(edge.to, 120), edge.label, edge.variant)
  const boundaries = normalizedLayers.map(layer => {
    const wraps = normalized.filter(component => component.layer === layer.name).map(component => componentIds.get(component.name))
    return wraps.length ? { kind: 'region', label: layer.name, wraps } : null
  }).filter(Boolean)
  const nodes = normalized.map(component => ({
    id: componentIds.get(component.name),
    type: componentType(component.kind),
    label: component.name,
    ...(component.role ? { sublabel: text(component.role, 80) } : {}),
    ...(component.layer ? { tag: component.layer } : {}),
    ...(component.role ? { explanation: text(component.role, 1200) } : {}),
  }))
  const decoratedConnections = connections.map(edge => ({
    ...edge,
    involves: normalized.find(component => componentIds.get(component.name) === edge.from)?.name || '',
  }))
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      title: text(title, 160) || '逻辑结构图',
      subtitle: text(subtitle, 300),
      locale: 'zh-CN',
      output: `${code}-architecture.html`,
      quality_profile: 'standard',
      feedback_links: false,
    },
    layout: { mode: 'auto' },
    components: nodes,
    boundaries,
    connections: connections.map(({ involves, ...edge }) => edge),
    cards: cardsFor(code, normalizedLayers, normalized.map(component => ({ ...component, layer: component.layer })), decoratedConnections),
  }
}

/** Logic-structure brief → Archify architecture diagram. */
export function logicArchitecture(brief, options = {}) {
  const layers = (brief?.layers || []).map(layer => ({ name: text(layer.name, 120), purpose: text(layer.purpose, 300) }))
  const components = (brief?.components || []).map(component => ({
    name: component.name,
    kind: component.kind,
    layer: component.layer,
    role: component.role,
    dependencies: component.dependencies,
  }))
  return architecture('logic', {
    title: options.title || brief?.title || '逻辑结构图',
    subtitle: options.subtitle || brief?.summary || `${components.length} 个组件`,
    layers,
    components,
    edges: (brief?.flows || []).map(flow => ({
      from: flow.from,
      to: flow.to,
      label: flow.label || '调用',
      variant: flow.kind === 'event' ? 'dashed' : 'default',
    })),
  })
}

/** Hierarchy network → Archify architecture diagram with one boundary per layer. */
export function hierarchyArchitecture(graph, options = {}) {
  const layers = (graph?.layers || []).map(layer => ({ name: text(layer.label || layer.id, 120), sourceId: layer.id }))
  const layerName = node => (layers.find(layer => layer.sourceId === node.layer || layer.name === node.layer) || {}).name
  const components = (graph?.nodes || []).map(node => ({
    name: node.label || node.id,
    kind: node.kind,
    layer: layerName(node),
    role: node.description,
    dependencies: [],
  }))
  return architecture('hierarchy', {
    title: options.title || graph?.title || '代码结构分层',
    subtitle: options.subtitle || graph?.summary || `${components.length} 个类型`,
    layers,
    components,
    edges: (graph?.edges || []).map(edge => ({
      from: (graph.nodes.find(node => node.id === edge.from) || {}).label,
      to: (graph.nodes.find(node => node.id === edge.to) || {}).label,
      label: edge.label || '依赖',
      variant: 'default',
    })),
  })
}

/** Data-flow network → Archify dataflow diagram. */
export function networkDataflow(graph, options = {}) {
  const sourceNodes = (graph?.nodes || []).filter(node => node && node.label)
  if (sourceNodes.length < 2) return null
  let stages = (graph.lanes || []).map(lane => text(lane, 80)).filter(Boolean).slice(0, 5)
  if (stages.length < 2) stages = ['输入 / 触发', '结算', '输出 / 反馈']
  const stageIndex = lane => Math.max(0, Math.min(stages.length - 1, stages.indexOf(text(lane, 80))))
  const id = idFactory()
  const ids = new Map(sourceNodes.map(node => [node.id, id(node.id || node.label)]))
  const rows = new Map()
  const nodes = sourceNodes.map(node => {
    const stage = stageIndex(node.lane)
    const row = rows.get(stage) || 0
    rows.set(stage, row + 1)
    return {
      id: ids.get(node.id),
      type: componentType(node.kind),
      label: text(node.label, 120),
      stage,
      row,
      ...(node.kind ? { sublabel: text(node.kind, 60) } : {}),
      ...(node.lane ? { tag: text(node.lane, 60) } : {}),
      ...(node.description ? { explanation: text(node.description, 1200) } : {}),
    }
  })
  const flows = []
  const seen = new Set()
  for (const edge of graph.edges || []) {
    const from = ids.get(edge.from), to = ids.get(edge.to)
    if (!from || !to || from === to) continue
    const label = text(edge.label, 120) || '流转'
    const key = `${from}\u0000${to}\u0000${label}`
    if (seen.has(key)) continue
    seen.add(key)
    flows.push({ from, to, label, labelDy: 26, variant: edge.kind === 'event' ? 'dashed' : 'default' })
  }
  const inbound = new Map(nodes.map(node => [node.id, 0]))
  for (const flow of flows) inbound.set(flow.to, (inbound.get(flow.to) || 0) + 1)
  const hubs = [...inbound].sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([, count]) => count > 0)
  return {
    schema_version: 1,
    diagram_type: 'dataflow',
    meta: {
      title: text(options.title || graph.title, 160) || '数据流网络',
      subtitle: text(options.subtitle || graph.summary, 300),
      locale: 'zh-CN',
      output: 'dataflow-network.html',
      quality_profile: 'standard',
      feedback_links: false,
    },
    stages: stages.map(label => ({ label })),
    nodes,
    flows,
    cards: [
      { dot: 'cyan', title: '数据流概览', items: [`${nodes.length} 个节点 · ${flows.length} 条流转`, `${stages.length} 个阶段：${stages.join(' → ')}`] },
      ...(hubs.length ? [{ dot: 'emerald', title: '汇入热点', items: hubs.map(([node, count]) => `${nodes.find(entry => entry.id === node)?.label || node}：${count} 条汇入`) }] : []),
    ],
  }
}
