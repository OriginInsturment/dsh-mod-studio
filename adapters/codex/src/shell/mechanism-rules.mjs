// Only explicit condition operators are executable. Text and source code are evidence.
export function simulate(rule, facts = {}) {
  const { op, keys = [] } = rule?.condition ?? {}
  if (op === 'always') return { value: true, path: ['无条件命中'] }
  if (!['all', 'any', 'bothOnly'].includes(op)) return { value: null, path: ['条件待核对'] }
  if (!Array.isArray(keys) || !keys.length || keys.some(k => typeof k !== 'string' || !k.trim()) ||
      new Set(keys).size !== keys.length || (op === 'bothOnly' && keys.length !== 2)) {
    return { value: null, path: ['条件项不完整或重复'] }
  }
  const values = keys.map(key => facts && Object.hasOwn(facts, key) ? facts[key] : undefined)
  const path = keys.map((key, i) => key + (values[i] === true ? '成立' : values[i] === false ? '不成立' : '未知'))
  if (values.some(value => typeof value !== 'boolean')) {
    return { value: null, path: [...path, '条件值不完整'] }
  }
  const matched = op === 'any' ? values.some(Boolean) : values.every(Boolean)
  if (!matched && op === 'bothOnly') return { value: null, path: [...path, '此分支未定义'] }
  return { value: matched, path: [...path, matched ? '命中' : '未命中'] }
}

export function scenarios(rule) {
  const keys = rule?.condition?.keys ?? []
  if (!Array.isArray(keys) || keys.length > 3) return []
  return Array.from({ length: 2 ** keys.length }, (_, index) => {
    const facts = Object.fromEntries(keys.map((key, i) => [key, Boolean(index & (1 << (keys.length - i - 1)))]))
    return { facts, value: simulate(rule, facts).value }
  })
}
