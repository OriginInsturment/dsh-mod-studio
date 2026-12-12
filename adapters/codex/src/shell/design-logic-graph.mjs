// Logic-structure brief → layered graph for the self-drawn structure map.
// Pure mapping; nothing here invents components: every node comes from the
// brief's components/interfaces, or from a code-like flow endpoint the document
// names (kept in a separate "文中提及" band).

const KIND_ORDER = ['ui', 'service', 'class', 'component', 'interface', 'record', 'enum', 'data', 'event']
const KIND_BANDS = { ui: '界面', service: '服务', class: '类', component: '组件', interface: '接口', record: '记录', enum: '枚举', data: '数据', event: '事件' }
const CODE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*(?:\(\))?$/
const namedEndpoint = text => CODE_NAME.test(text) || /^[\u3400-\u9fff\w]{1,30}(?:面板|组件|模块|服务|控制器|管理器|仓库|接口|总线|处理器)$/.test(text)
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
  const contracts = new Set((brief?.interfaces || []).map(clean))
  for (const component of components) {
    if (contracts.has(component.name) && kindOf(component.kind) === 'component') component.kind = 'interface'
  }
  for (const name of contracts) {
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
  const aliases = new Map()
  const remember = (map, key, id) => map.set(key, map.has(key) ? null : id)
  const register = (name, node) => {
    ids.set(name, node.id)
    remember(lower, name.toLowerCase(), node.id)
    if (name.includes('.')) remember(aliases, name.split('.').at(-1).toLowerCase(), node.id)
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
    // Prefer the longest declared prefix: Game.Mana.Add() belongs to Game.Mana,
    // not Game. Only use a short type name when it identifies one declaration.
    const parts = clean(value).replace(/\(\)$/, '').split('.')
    for (let n = parts.length; n > 0; --n) {
      const name = parts.slice(0,n).join('.'), key = name.toLowerCase()
      if (!ids.has(name) && !lower.has(key) && !aliases.has(key)) continue
      const id = ids.get(name) || (lower.has(key) ? lower.get(key) : aliases.get(key))
      return { id, member: parts.slice(n).join('.') }
    }
    return null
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
  const unresolved = [], reasons = new Map()
  for (const flow of brief?.flows || []) {
    const fromText = clean(flow.from), toText = clean(flow.to)
    let from = resolve(fromText), to = resolve(toText)
    const label = clean(flow.label) || (to ? to.member : splitEndpoint(toText).member) || '调用'
    let reason = ''
    if ((from && !from.id) || (to && !to.id)) reason = '名称有歧义'
    else if ((!from && !namedEndpoint(fromText)) || (!to && !namedEndpoint(toText))) reason = '未识别端点'
    else if (!from && !to && splitEndpoint(fromText).base.toLowerCase() === splitEndpoint(toText).base.toLowerCase()) reason = '组件内部调用'
    else if (mentioned + Number(!from) + Number(!to) > MAX_MENTIONED) reason = '提及节点已达上限'
    else {
      from ??= { id: mention(fromText) }
      to ??= { id: mention(toText) }
      if (!link(from.id, to.id, label, ['event','depend'].includes(flow.kind) ? 'dashed' : 'default')) reason = '组件内部调用'
    }
    if (reason) { unresolved.push(flow); reasons.set(flow,reason) }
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
    reasons,
    perRow: widest > 8 ? 4 : 3,
    groupedByKind: byKind,
    mentioned,
  }
}
