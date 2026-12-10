// Logic-structure brief → layered graph for the self-drawn structure map.
// Pure mapping; nothing here invents components: every node comes from the
// brief's components/interfaces, or from a code-like flow endpoint the document
// names (kept in a separate "文中提及" band).

const KIND_ORDER = ['ui', 'service', 'class', 'component', 'interface', 'record', 'enum', 'data', 'event']
const KIND_BANDS = { ui: '界面', service: '服务', class: '类', component: '组件', interface: '接口', record: '记录', enum: '枚举', data: '数据', event: '事件' }
const CODE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\(\))?$/
const MAX_MENTIONED = 24

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim()
const kindOf = value => clean(value).toLowerCase() || 'component'

/** Splits `Type.Member` into the type and the member used as an edge label. */
function splitEndpoint(value) {
  const text = clean(value).replace(/\(\)$/, '')
  const dot = text.indexOf('.')
  return dot > 0 ? { base: text.slice(0, dot), member: text.slice(dot + 1) } : { base: text, member: '' }
}

export function logicGraph(brief) {
  const layers = (brief?.layers || []).map(layer => ({ name: clean(layer.name), purpose: clean(layer.purpose) })).filter(layer => layer.name)
  const seen = new Set()
  const components = (brief?.components || []).map(component => ({ ...component, name: clean(component.name) }))
    .filter(component => component.name && !seen.has(component.name) && seen.add(component.name))
  for (const name of brief?.interfaces || []) {
    const value = clean(name)
    if (value && !seen.has(value)) { seen.add(value); components.push({ name: value, kind: 'interface', layer: '', role: '' }) }
  }

  // Bands: real layers when the document has several; otherwise group the
  // single layer by component kind so a flat list still reads as structure.
  const byKind = layers.length <= 1
  const bands = []
  const bandOf = new Map()
  const addBand = (id, label, purpose = '') => {
    if (!bandOf.has(id)) { bandOf.set(id, bands.length); bands.push({ id, label, purpose }) }
    return id
  }
  const nodes = []
  const ids = new Map()
  const lower = new Map()
  const register = (name, node) => {
    ids.set(name, node.id)
    if (!lower.has(name.toLowerCase())) lower.set(name.toLowerCase(), node.id)
    nodes.push(node)
  }
  const prefix = layers[0]?.name && layers[0].name !== '逻辑结构' ? layers[0].name + ' · ' : ''
  if (byKind) {
    const kinds = [...new Set(components.map(component => kindOf(component.kind)))]
      .sort((a, b) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99))
    for (const kind of kinds) addBand('kind-' + kind, prefix + (KIND_BANDS[kind] || kind), layers[0]?.purpose || '')
  } else {
    layers.forEach((layer, index) => addBand('layer-' + (index + 1), layer.name, layer.purpose))
  }
  components.forEach((component, index) => {
    const kind = kindOf(component.kind)
    let layer
    if (byKind) layer = 'kind-' + kind
    else {
      const at = layers.findIndex(entry => entry.name === clean(component.layer))
      layer = at >= 0 ? 'layer-' + (at + 1) : addBand('layer-extra', '未归层')
    }
    register(component.name, {
      id: 'c' + (index + 1), label: component.name, kind, layer,
      description: clean(component.role), line: component.line || undefined,
    })
  })

  const resolve = value => {
    const text = clean(value)
    if (ids.has(text)) return { id: ids.get(text), member: '' }
    const { base, member } = splitEndpoint(text)
    const id = ids.get(base) || lower.get(base.toLowerCase())
    return id ? { id, member } : null
  }
  const edges = []
  const edgeKeys = new Set()
  const link = (from, to, label, variant) => {
    if (!from || !to || from === to) return false
    const key = from + '>' + to + '>' + label
    if (edgeKeys.has(key)) return true
    edgeKeys.add(key)
    edges.push({ from, to, label, variant })
    return true
  }
  for (const component of components) {
    const from = ids.get(component.name)
    for (const dependency of component.dependencies || []) link(from, resolve(dependency)?.id, '依赖', 'dashed')
    for (const contract of component.interfaces || []) link(from, resolve(contract)?.id, '实现', 'dashed')
  }

  let mentioned = 0
  const mention = value => {
    const { base } = splitEndpoint(value)
    if (lower.has(base.toLowerCase())) return lower.get(base.toLowerCase())
    if (mentioned >= MAX_MENTIONED) return null
    mentioned += 1
    const layer = addBand('mentioned', '文中提及（不在组件表中）')
    const node = { id: 'm' + mentioned, label: base, kind: 'external', layer, description: '设计文档的调用关系里出现了这个名字，但组件表没有登记它。' }
    register(base, node)
    return node.id
  }
  const unresolved = []
  for (const flow of brief?.flows || []) {
    const fromText = clean(flow.from), toText = clean(flow.to)
    let from = resolve(fromText), to = resolve(toText)
    const label = clean(flow.label) || to?.member || splitEndpoint(toText).member || '调用'
    const same = splitEndpoint(fromText).base.toLowerCase() === splitEndpoint(toText).base.toLowerCase()
    if ((!from || !to) && !same && CODE_NAME.test(fromText) && CODE_NAME.test(toText)) {
      from = from || { id: mention(fromText) }
      to = to || { id: mention(toText) }
    }
    if (!(from?.id && to?.id && link(from.id, to.id, label, flow.kind === 'event' ? 'dashed' : 'default'))) unresolved.push(flow)
  }

  const used = new Set(nodes.map(node => node.layer))
  const graph = {
    title: '',
    summary: '',
    lanes: [],
    layers: bands.filter(band => used.has(band.id)),
    nodes,
    edges,
    kind: 'hierarchy',
  }
  const widest = Math.max(1, ...graph.layers.map(band => nodes.filter(node => node.layer === band.id).length))
  return {
    graph,
    unresolved,
    perRow: widest > 8 ? 4 : 3,
    groupedByKind: byKind,
    mentioned,
  }
}
