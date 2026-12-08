/**
 * Semantic effect layer for Creation Studio.
 *
 * Design documents describe intent in prose. This module turns the supported
 * subset of that prose into a small, stable effect AST. The Host lowers the AST
 * into draft fields and the generator emits commands from it. Keeping the AST
 * framework-neutral lets the Studio, CLI, agent tool and tests share one
 * interpretation instead of growing separate regex copies.
 *
 * The layer deliberately stays conservative: an action that is not understood
 * is reported as a warning and never invented into code.
 */

export const EFFECT_ACTIONS = Object.freeze([
  'damage',
  'block',
  'draw',
  'energy',
  'stars',
  'power',
  'heal',
  'maxhp',
  'gold',
  'losehp',
  'forge',
  'summon',
])

export const EFFECT_TARGETS = Object.freeze([
  'AnyEnemy',
  'AllEnemies',
  'RandomEnemy',
  'AnyAlly',
  'AllAllies',
  'AnyPlayer',
  'Self',
  'None',
  'TargetedNoCreature',
  'Osty',
])

export const EFFECT_ACTION_LABELS = Object.freeze({
  damage: '伤害',
  block: '格挡',
  draw: '抽牌',
  energy: '能量',
  stars: '星星',
  power: '状态',
  heal: '治疗',
  maxhp: '最大生命',
  gold: '金币',
  losehp: '失去生命',
  forge: '铸造',
  summon: '召唤',
})

export const KEYWORD_ALIASES = Object.freeze({
  消耗: 'Exhaust',
  虚无: 'Ethereal',
  固有: 'Innate',
  不能被打出: 'Unplayable',
  保留: 'Retain',
  奇巧: 'Sly',
  永恒: 'Eternal',
  exhaust: 'Exhaust',
  ethereal: 'Ethereal',
  innate: 'Innate',
  unplayable: 'Unplayable',
  retain: 'Retain',
  sly: 'Sly',
  eternal: 'Eternal',
})

export const POWER_ALIASES = Object.freeze({
  易伤: 'Vulnerable',
  虚弱: 'Weak',
  脆弱: 'Frail',
  中毒: 'Poison',
  力量: 'Strength',
  敏捷: 'Dexterity',
  人工制品: 'Artifact',
  神器: 'Artifact',
  再生: 'Regen',
  荆棘: 'Thorns',
  无实体: 'Intangible',
  燃烧: 'Burn',
  中毒层数: 'Poison',
  vulnerable: 'Vulnerable',
  weak: 'Weak',
  frail: 'Frail',
  poison: 'Poison',
  strength: 'Strength',
  dexterity: 'Dexterity',
  artifact: 'Artifact',
  regen: 'Regen',
  thorns: 'Thorns',
  intangible: 'Intangible',
  burn: 'Burn',
})

const DEBUFF_POWERS = new Set(['Vulnerable', 'Weak', 'Frail', 'Poison', 'Burn'])
const POWER_NAMES = new Set(Object.values(POWER_ALIASES))
const CHINESE_DIGITS = Object.freeze({
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
})

/** Convert Arabic, full-width or simple Chinese numerals to a number. */
export function parseAmount(raw, fallback = 0) {
  let text = String(raw ?? '').trim()
  if (text === '') return fallback
  text = text.replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
  if (/^[-+]?\d+(?:\.\d+)?$/.test(text)) return Number(text)
  let total = 0
  let current = 0
  for (const character of text) {
    if (character === '十') {
      current = current === 0 ? 10 : current * 10
      total += current
      current = 0
    } else if (character === '百') {
      current = current === 0 ? 100 : current * 100
      total += current
      current = 0
    } else if (Object.hasOwn(CHINESE_DIGITS, character)) {
      current = current * 10 + CHINESE_DIGITS[character]
    }
  }
  total += current
  return Number.isFinite(total) && total > 0 ? total : fallback
}

function cleanPowerName(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const mapped = POWER_ALIASES[raw.toLowerCase()] || POWER_ALIASES[raw] || raw
  const identifier = mapped.replace(/[^A-Za-z0-9_]/g, '')
  if (!identifier) return ''
  return identifier.endsWith('Power') ? identifier : `${identifier}Power`
}

function powerDisplayName(value) {
  const name = String(value ?? '').replace(/Power$/, '')
  return POWER_ALIASES[name.toLowerCase()] || POWER_ALIASES[name] || name
}

function normalizeTarget(value, fallback) {
  const raw = String(value ?? '').trim()
  if (!raw) return fallback
  if (EFFECT_TARGETS.includes(raw)) return raw
  const lower = raw.toLowerCase().replace(/[_\s-]+/g, '')
  const aliases = {
    所有敌人: 'AllEnemies', 全体敌人: 'AllEnemies', allenemies: 'AllEnemies',
    随机敌人: 'RandomEnemy', randomenemy: 'RandomEnemy',
    任意敌人: 'AnyEnemy', 一名敌人: 'AnyEnemy', anyenemy: 'AnyEnemy',
    所有友方: 'AllAllies', 全体友方: 'AllAllies', 所有友方单位: 'AllAllies', allallies: 'AllAllies',
    任意友方: 'AnyAlly', 一名友方: 'AnyAlly', 任意友方单位: 'AnyAlly', 一名友方单位: 'AnyAlly', anyally: 'AnyAlly',
    任意玩家: 'AnyPlayer', anyplayer: 'AnyPlayer',
    自身: 'Self', 自己: 'Self', self: 'Self',
    奥斯提: 'Osty', osty: 'Osty',
    无目标: 'None', none: 'None',
    指定位置: 'TargetedNoCreature',
  }
  return aliases[lower] || fallback
}

/**
 * Pull target words that appear immediately before a verb. The phrase is
 * removed from the measured text so "对所有敌人造成 6 点伤害" is not read as
 * "造成 6 点伤害" plus a stray target.
 */
function takeTargetPrefix(text) {
  const match = /^(对所有敌人|对全体敌人|对随机敌人|对一名敌人|对任意敌人|对所有友方(?:单位)?|对一名友方(?:单位)?|对任意友方(?:单位)?|对任意玩家|对自身|对奥斯提|to all enemies|to a random enemy|to an enemy|to all allies|to an ally|to yourself)\s*/i.exec(text)
  if (!match) return [text, '']
  return [text.slice(match[0].length), normalizeTarget(match[1].replace(/^to\s+/i, '').replace(/^对/, ''), '')]
}

function pushEffect(effects, effect) {
  if (!effect || !EFFECT_ACTIONS.includes(effect.action)) return
  if (!(Number(effect.amount) > 0)) return
  effects.push({
    action: effect.action,
    amount: Number(effect.amount) || 0,
    target: normalizeTarget(effect.target, effect.target || 'Self'),
    ...(effect.power ? { power: effect.power } : {}),
    ...(effect.times && Number(effect.times) > 1 ? { times: Number(effect.times) } : {}),
    ...(effect.note ? { note: String(effect.note) } : {}),
  })
}

/**
 * Parse one prose block into effects.
 *
 * Supported Chinese and English phrasings are intentionally documented in
 * docs/DESIGN-PIPELINE.md. Unknown clauses are left alone; `warnings` receives a
 * short explanation only when a whole input yields no effect.
 */
export function parseEffectText(input) {
  let text = String(input ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
    .replace(/[；;]/g, '，')
    .replace(/[、]/g, '，')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return { effects: [], warnings: [] }

  const effects = []
  const warnings = []
  // Upgrade-only sentences are handled by parseUpgradeText; keep them out of
  // the base effect set or every card would gain both values.
  text = text.replace(/(?:^|[，。\s])(?:升级后?|upgrade(?:d)?)[:：]?[^。；;\n]*/gi, ' ')
    .replace(/^[，。\s]+|[，。\s]+$/g, '')
    .trim()

  const patterns = [
    {
      action: 'damage',
      regex: /(?:造成|造成|deal|deals|dealt)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:伤害|damage)(?:\s*(?:([0-9]+|[一二两三四五六七八九十]+)\s*(?:次|times?|hits?)))?/gi,
      amount: (match) => parseAmount(match[1]),
      times: (match) => parseAmount(match[2], 1),
      fallbackTarget: 'AnyEnemy',
    },
    {
      action: 'block',
      regex: /(?:获得|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:格挡|block)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'draw',
      regex: /(?:抽|draw)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:张|cards?)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'energy',
      regex: /(?:获得|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:能量|energy)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'stars',
      regex: /(?:获得|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:星星|星|stars?)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'heal',
      regex: /(?:回复|恢复|治疗|heal)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:生命|hp|health)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'maxhp',
      regex: /(?:获得|增加|提高|gain|max(?:imum)?\s*hp)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:最大生命|max(?:imum)?\s*hp)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'maxhp',
      regex: /(?:最大生命(?:值)?|max(?:imum)?\s*hp)\s*(?:\+|＋|增加|提高|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'gold',
      regex: /(?:获得|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:枚|个|点)?\s*(?:金币|gold)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'losehp',
      regex: /(?:失去|lose)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|pts?)?\s*(?:生命|hp|health)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'forge',
      regex: /(?:铸造|forge)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
    {
      action: 'summon',
      regex: /(?:召唤|summon)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)/gi,
      amount: (match) => parseAmount(match[1]),
      fallbackTarget: 'Self',
    },
  ]

  // Power phrases are parsed first so a phrase such as "获得 1 点能量" cannot
  // masquerade as a power named 能量. The matched span is blanked afterwards.
  const powerPattern = /(?:施加|给予|apply|inflict)\s*(?:给|对)?\s*(?:目标|敌人|所有敌人|全体敌人|随机敌人|一名敌人)?\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)?\s*(?:层|点|stacks?)?\s*([A-Za-z][A-Za-z0-9_]*|[\u4e00-\u9fff]{1,8})/gi
  let powerMatch
  while ((powerMatch = powerPattern.exec(text)) !== null) {
    const name = cleanPowerName(powerMatch[2])
    if (!name || !POWER_NAMES.has(name.replace(/Power$/, ''))) continue
    const before = text.slice(0, powerMatch.index)
    const target = takeTargetPrefix(before)[1] || (DEBUFF_POWERS.has(name) ? 'AnyEnemy' : 'Self')
    pushEffect(effects, { action: 'power', amount: parseAmount(powerMatch[1], 1), power: name, target })
    text = `${text.slice(0, powerMatch.index)} ${' '.repeat(powerMatch[0].length)} ${text.slice(powerPattern.lastIndex)}`
    powerPattern.lastIndex = powerMatch.index
  }
  const gainPowerPattern = /(?:获得|gain)\s*([0-9]+(?:\.[0-9]+)?|[一二两三四五六七八九十百]+)\s*(?:点|层|pts?)?\s*(力量|敏捷|人工制品|神器|再生|荆棘|无实体|strength|dexterity|artifact|regen|thorns|intangible)/gi
  let gainPower
  while ((gainPower = gainPowerPattern.exec(text)) !== null) {
    const name = cleanPowerName(gainPower[2])
    if (!name) continue
    const before = text.slice(0, gainPower.index)
    const target = takeTargetPrefix(before)[1] || (DEBUFF_POWERS.has(name) ? 'AnyEnemy' : 'Self')
    pushEffect(effects, { action: 'power', amount: parseAmount(gainPower[1], 1), power: name, target })
    text = `${text.slice(0, gainPower.index)} ${' '.repeat(gainPower[0].length)} ${text.slice(gainPowerPattern.lastIndex)}`
    gainPowerPattern.lastIndex = gainPower.index
  }

  for (const pattern of patterns) {
    let match
    while ((match = pattern.regex.exec(text)) !== null) {
      const before = text.slice(0, match.index)
      const [, targetFromBefore] = takeTargetPrefix(before)
      const effect = {
        action: pattern.action,
        amount: pattern.amount(match),
        ...(pattern.times ? { times: pattern.times(match) } : {}),
        target: targetFromBefore || pattern.fallbackTarget,
      }
      // "造成 6 点伤害 2 次" carries its count inside the match.
      if (pattern.action === 'damage' && match[2] && !effect.times) effect.times = parseAmount(match[2], 1)
      pushEffect(effects, effect)
      text = `${text.slice(0, match.index)} ${' '.repeat(match[0].length)} ${text.slice(pattern.regex.lastIndex)}`
      pattern.regex.lastIndex = match.index
    }
  }

  // Remove a target prefix that was not adjacent to a matched action; it still
  // belongs to the candidate's card target and is handled by design.js.
  const normalized = mergeEffects(effects)
  if (normalized.length === 0 && text.replace(/[\s，。:：\-]/g, '').length > 0) {
    warnings.push('未识别出可生成的效果；已保留原文，复杂逻辑仍需手写。')
  }
  return { effects: normalized, warnings }
}

/** Parse only the upgrade sentence. Deltas are relative to the base values. */
export function parseUpgradeText(input, base = {}) {
  const text = String(input ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
  const result = {
    damage: 0, block: 0, draw: 0, energy: 0, powers: {}, addedKeywords: [], removedKeywords: [], cost: 0, notes: [],
  }
  if (!text.trim()) return result
  const flat = text.replace(/\s+/g, ' ')

  const delta = (label, value) => {
    const number = parseAmount(value, 0)
    if (number > 0) result[label] += number
  }
  let match
  const damageDelta = /(?:伤害|damage)[^\d一二两三四五六七八九十]{0,8}[+＋]?\s*([0-9]+|[一二两三四五六七八九十]+)/gi
  while ((match = damageDelta.exec(flat)) !== null) delta('damage', match[1])
  const blockDelta = /(?:格挡|block)[^\d一二两三四五六七八九十]{0,8}[+＋]?\s*([0-9]+|[一二两三四五六七八九十]+)/gi
  while ((match = blockDelta.exec(flat)) !== null) delta('block', match[1])
  const drawDelta = /(?:抽牌|抽|draw)[^\d一二两三四五六七八九十]{0,8}[+＋]?\s*([0-9]+|[一二两三四五六七八九十]+)/gi
  while ((match = drawDelta.exec(flat)) !== null) delta('draw', match[1])
  const energyDelta = /(?:能量|energy)[^\d一二两三四五六七八九十]{0,8}[+＋]?\s*([0-9]+|[一二两三四五六七八九十]+)/gi
  while ((match = energyDelta.exec(flat)) !== null) delta('energy', match[1])
  const costMatch = /(?:费用|费|cost)[^\d一二两三四五六七八九十+\-＋－]{0,8}([+\-＋－])\s*([0-9]+|[一二两三四五六七八九十]+)/i.exec(flat)
  if (costMatch) {
    const number = parseAmount(costMatch[2], 0)
    result.cost = costMatch[1] === '-' || costMatch[1] === '－' ? -number : number
  }

  const upgradeEffects = parseEffectText(flat).effects
  for (const effect of upgradeEffects) {
    if (effect.action === 'damage') result.damage = Math.max(result.damage, effect.amount - Number(base.damage || 0))
    else if (effect.action === 'block') result.block = Math.max(result.block, effect.amount - Number(base.block || 0))
    else if (effect.action === 'draw') result.draw = Math.max(result.draw, effect.amount - Number(base.draw || 0))
    else if (effect.action === 'energy') result.energy = Math.max(result.energy, effect.amount - Number(base.energy || 0))
    else if (effect.action === 'power') {
      const name = effect.power.replace(/Power$/, '')
      const baseAmount = Number(base.powers?.[name] || base.powers?.[effect.power] || 0)
      result.powers[name] = Math.max(result.powers[name] || 0, effect.amount - baseAmount)
    }
  }

  const keywordPattern = /(获得|添加|失去|移除|gain|lose|remove)\s*(?:关键词)?\s*(消耗|虚无|固有|不能被打出|保留|奇巧|永恒|exhaust|ethereal|innate|unplayable|retain|sly|eternal)/gi
  while ((match = keywordPattern.exec(flat)) !== null) {
    const keyword = KEYWORD_ALIASES[match[2].toLowerCase()] || KEYWORD_ALIASES[match[2]]
    if (!keyword) continue
    if (/失去|移除|lose|remove/i.test(match[1])) result.removedKeywords.push(keyword)
    else result.addedKeywords.push(keyword)
  }
  result.addedKeywords = [...new Set(result.addedKeywords)]
  result.removedKeywords = [...new Set(result.removedKeywords)]
  return result
}

/** Normalize arbitrary draft/API values into the effect AST. */
export function normalizeEffects(value) {
  if (typeof value === 'string') return parseEffectText(value).effects
  if (!Array.isArray(value)) return []
  const effects = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const action = String(entry.action ?? '').trim().toLowerCase()
    if (!EFFECT_ACTIONS.includes(action)) continue
    const amount = Number(entry.amount)
    if (!Number.isFinite(amount) || amount <= 0) continue
    const effect = {
      action,
      amount,
      target: normalizeTarget(entry.target, action === 'damage' || action === 'power' ? 'AnyEnemy' : 'Self'),
    }
    if (action === 'power') {
      const power = cleanPowerName(entry.power)
      if (!power) continue
      effect.power = power
    }
    if (Number(entry.times) > 1) effect.times = Math.trunc(Number(entry.times))
    if (entry.note) effect.note = String(entry.note).slice(0, 160)
    effects.push(effect)
  }
  return mergeEffects(effects)
}

/**
 * Merge duplicate effects. Damage with the same target and equal hit counts is
 * added together; different hit counts stay separate so multi-hit cards keep
 * their intended shape. Other duplicate actions add their amounts.
 */
export function mergeEffects(effects) {
  const output = []
  for (const effect of effects) {
    const key = [effect.action, effect.target || '', effect.power || '', effect.times || 1].join('|')
    const existing = output.find((entry) => [entry.action, entry.target || '', entry.power || '', entry.times || 1].join('|') === key)
    if (existing) existing.amount += effect.amount
    else output.push({ ...effect })
  }
  return output
}

/** Compact one-line-per-effect text used by the preset editor. */
export function effectsToText(effects) {
  return normalizeEffects(effects).map((effect) => {
    const parts = [effect.action, effect.amount]
    if (effect.power) parts.push(effect.power.replace(/Power$/, ''))
    if (effect.times) parts.push(`x${effect.times}`)
    if (effect.target) parts.push(effect.target)
    return parts.join(' ')
  }).join('\n')
}

export function describeEffect(effect) {
  const label = EFFECT_ACTION_LABELS[effect.action] || effect.action
  const targetLabel = effect.target === 'AllEnemies' ? '所有敌人'
    : effect.target === 'RandomEnemy' ? '随机敌人'
      : effect.target === 'AllAllies' ? '所有友方'
        : effect.target === 'AnyAlly' ? '一名友方'
          : effect.target === 'AnyPlayer' ? '一名玩家'
            : effect.target === 'Osty' ? '奥斯提'
              : effect.target === 'AnyEnemy' ? '敌人' : ''
  if (effect.action === 'power') {
    return `对${targetLabel || '目标'}施加 ${effect.amount} 层 ${powerDisplayName(effect.power)}`
  }
  if (effect.action === 'damage') return `对${targetLabel || '敌人'}造成 ${effect.amount} 点伤害${effect.times ? ` ×${effect.times}` : ''}`
  return `${label} ${effect.amount}${targetLabel ? `（${targetLabel}）` : ''}`
}

/** Human-readable warnings for the generation pipeline. */
export function validateSemanticEffects(effects) {
  const warnings = []
  for (const effect of normalizeEffects(effects)) {
    if (!EFFECT_ACTIONS.includes(effect.action)) warnings.push(`未知效果：${effect.action}`)
    if (effect.action === 'power' && !effect.power) warnings.push('状态效果缺少状态类名。')
    if (effect.action === 'damage' && effect.target === 'None') warnings.push('伤害效果没有目标。')
  }
  return warnings
}

export { cleanPowerName, powerDisplayName, normalizeTarget }
