function add(index, key, value) {
  if (!index.has(key)) index.set(key, new Set())
  index.get(key).add(value)
}

const nameOf = value => typeof value === 'string' ? value.trim() : ''
const list = value => Array.isArray(value) ? value : []
export const dependencyNames = item => new Set([item?.name, item?.alias, ...list(item?.aliases)].map(nameOf).filter(Boolean))

// A confirmed link is an ID, never a name. Prose alone does not establish a dependency.
export function dependencyIndex(items) {
  const byId = new Map(), byName = new Map()
  const users = new Map(), unresolved = [], monsters = []
  for (const item of items) {
    add(byId, item.id, item)
    if (item.kind === 'monster') monsters.push(item.id)
    for (const name of dependencyNames(item)) add(byName, name, item)
  }
  for (const item of items) {
    const { id } = item
    const details = item.kind === 'monsterRule' ? item.details : null
    function resolve(name, candidates, kind, insight=false) {
      const reject = reason => unresolved.push({ id, name, reason })
      if (!candidates?.size) return reject('未找到依赖项')
      if (candidates.size > 1) return reject(kind ? '引用 ID 不唯一' : '名称不唯一')
      const [target] = candidates
      if (byId.get(target.id).size > 1 || byId.get(id).size > 1) return reject('条目 ID 不唯一')
      if (kind && target.kind !== kind) return reject('引用类型不符')
      if (insight && target.docId !== item.docId && !mechanisms.includes(target.id) && !list(item.rules).includes(target.id))
        return reject('跨稿依赖待关联')
      // A rule names its recipients in appliesTo. Each recipient consumes the rule.
      if (kind === 'monster') add(users, id, target.id)
      else add(users, target.id, id)
    }
    const mechanisms = [...list(item.mechanisms), ...list(details?.mechanismIds)]
    for (const ref of list(item.filePeers)) resolve(ref, byId.get(ref))
    for (const ref of new Set(mechanisms)) resolve(ref, byId.get(ref), 'mechanism')
    for (const ref of new Set(list(item.rules))) resolve(ref, byId.get(ref), 'monsterRule')
    for (const name of new Set(list(item.dependencies).map(nameOf))) resolve(name, byName.get(name))
    for (const name of new Set(list(item.insightDependencies))) resolve(name, byName.get(name), null, true)
    const recipients = new Set(list(details?.appliesTo))
    if (recipients.delete('all')) for (const monster of monsters) recipients.add(monster)
    for (const ref of recipients) resolve(ref, byId.get(ref), 'monster')
  }
  const edges = []
  for (const [parent, targets] of users) for (const target of targets) edges.push([parent, target])
  return { edges, unresolved }
}

// Iterative Kosaraju: visit only downstream nodes, then collect strongly connected
// groups on the reverse graph in topological order. Deep chains need no call stack.
export function impact(edges, changed) {
  const downstream = new Map(), upstream = new Map()
  for (const [from, to] of edges) {
    add(downstream, from, to)
    add(upstream, to, from)
  }
  const reached = new Set(), finished = []
  const stack = [...new Set(changed)].map(id => [id, false])
  while (stack.length) {
    const [id, exiting] = stack.pop()
    if (exiting) {
      finished.push(id)
      continue
    }
    if (reached.has(id)) continue
    reached.add(id)
    stack.push([id, true])
    for (const next of downstream.get(id) ?? []) stack.push([next, false])
  }

  // Keep independent groups in stable ID order within a layer, even when
  // the changed set names a different member of the same cycle.
  const groups = [], depth = new Map()
  while (finished.length) {
    const start = finished.pop()
    if (!reached.delete(start)) continue
    const group = [start]
    let level = 0
    for (const id of group) {
      for (const parent of upstream.get(id) ?? []) {
        if (reached.delete(parent)) group.push(parent)
        else if (depth.has(parent)) level = Math.max(level, depth.get(parent) + 1)
      }
    }
    for (const id of group) depth.set(id, level)
    groups.push(group.sort())
  }
  return groups.sort(([a], [b]) => depth.get(a) - depth.get(b) || (a < b ? -1 : a > b ? 1 : 0))
}
