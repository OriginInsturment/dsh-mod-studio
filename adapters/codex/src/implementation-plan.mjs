import { dependencyIndex, impact } from './rule-dependencies.mjs'

const baseKinds = new Set([
  'mechanism', 'monsterRule', 'powers', 'keywords', 'variables', 'tips',
  'resource', 'state', 'keyword', 'term', 'interaction'
])
const isBase = (group, tiers) => group.some(id => tiers[id] === 'base')
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0

// Stops count completed groups. A cycle or a shared file never has an internal stop.
export function reviewStops(groups, tiers, policy = 'item') {
  if (!['item','phase','final'].includes(policy)) throw Error('请选择有效的确认方式。')
  const stops = []
  for (const [i, group] of groups.entries()) {
    const next = groups[i + 1]
    if (!next || policy === 'item' || (policy === 'phase' && isBase(group, tiers) !== isBase(next, tiers))) {
      stops.push(i + 1)
    }
  }
  return stops
}

// Bidirectional links make selected co-writers atomic in the same SCC pass as
// dependency cycles. They never create a dependency on an unselected writer.
function sharedFiles(items, chosen) {
  const owners = new Map(), links = []
  for (const { id, files } of items) {
    if (!chosen.has(id)) continue
    for (const file of files ?? []) {
      const key = file.replaceAll('\\','/').toLowerCase()
      if (!key) continue
      if (!owners.has(key)) owners.set(key, id)
      else if (owners.get(key) !== id) links.push([owners.get(key), id], [id, owners.get(key)])
    }
  }
  return links
}

export function planGroups({ items, selected, policy = 'item' }) {
  if (!Array.isArray(selected) || selected.some(id => typeof id !== 'string' || !id.trim())) {
    throw Error('请核对勾选的实现条目。')
  }
  const chosen = new Set(selected)
  const ids = [...chosen].sort()
  const byId = new Map(), reasons = new Map()
  for (const item of items) {
    if (byId.has(item.id)) reasons.set(item.id, '条目 ID 不唯一')
    else byId.set(item.id, item)
  }
  for (const id of ids) {
    const item = byId.get(id)
    if (!item) reasons.set(id, '未找到已选条目')
    else if (item.blocked) reasons.set(id, item.blocked)
  }
  const tiers = Object.fromEntries(ids.map(id => [id, baseKinds.has(byId.get(id)?.kind) ? 'base' : 'content']))
  const index = dependencyIndex(items)
  for (const { id, name, reason } of index.unresolved) {
    if (!reasons.has(id)) reasons.set(id, reason + '：' + name)
  }

  // Traverse backwards for the full prerequisite list, then forwards to
  // propagate blockers. Do not visit other users of a shared prerequisite.
  const scope = new Set(impact(index.edges.map(([a,b]) => [b,a]), ids).flat())
  const missing = [...scope].filter(id => !chosen.has(id)).sort()
  for (const id of missing) reasons.set(id, '未勾选必要依赖')
  const edges = index.edges.filter(([,to]) => scope.has(to))
    .sort(([a,b],[c,d]) => compare(a,c) || compare(b,d))
  const parents = new Map()
  for (const [from,to] of edges) {
    if (!parents.has(to)) parents.set(to, [])
    parents.get(to).push(from)
  }

  const groups = [], phases = new Map()
  const links = [...edges, ...sharedFiles(items, chosen)]
  for (const group of impact(links, scope)) {
    const parentsOfGroup = group.flatMap(id => parents.get(id) ?? [])
    const blocker = group.find(id => reasons.has(id)) ?? parentsOfGroup.find(id => reasons.has(id))
    if (blocker !== undefined) {
      const label = byId.get(blocker)?.name || blocker
      const reason = chosen.has(blocker) ? '关联条目受阻：' : '未勾选必要依赖：'
      for (const id of group) if (!reasons.has(id)) reasons.set(id, reason + label)
      continue
    }
    // Keep P2b's stable order within each phase. A base group requiring
    // content moves to a later base phase, never ahead of its prerequisite.
    let phase = 0
    for (const parent of parentsOfGroup) phase = Math.max(phase, phases.get(parent) ?? 0)
    if ((phase % 2 === 0) !== isBase(group, tiers)) phase++
    for (const id of group) phases.set(id, phase)
    groups.push(group)
  }
  groups.sort(([a],[b]) => phases.get(a) - phases.get(b))
  const blocked = ids.filter(id => reasons.has(id)).map(id => ({ id, reason: reasons.get(id) }))
  return { groups, tiers, stops: reviewStops(groups, tiers, policy), missing, blocked, edges }
}
