/**
 * Design-document parser and preset importer.
 *
 * This module intentionally speaks a small, documented Markdown dialect rather
 * than pretending to understand arbitrary prose. It recognises category
 * headings, per-entry field lists, key/value tables and compact bullet rows.
 * Every interpretation produces evidence (line, field, confidence) and
 * warnings, and the caller can review candidates before importing them.
 *
 * The parser is pure so the Host API, CLI, agent tool and tests can share it.
 */

import {
  KEYWORD_ALIASES,
  POWER_ALIASES,
  describeEffect,
  normalizeEffects,
  parseAmount,
  parseEffectText,
  parseUpgradeText,
  cleanPowerName,
} from './semantic.js'

export const DESIGN_KINDS = Object.freeze(['character', 'cards', 'relics', 'powers', 'potions', 'events', 'enchantments'])

// A detailed design is only enough to build a preset when the fields the preset
// cannot invent are present. Anything listed here is reported back as "conditions
// missing" so the author knows exactly which terms to add.
export const KIND_REQUIREMENTS = Object.freeze({
  character: [
    { key: 'maxHp', label: '最大生命', hint: '最大生命：80' },
    { key: 'startingGold', label: '初始金币', hint: '初始金币：99' },
  ],
  cards: [
    { key: 'cost', label: '费用', hint: '费用：1' },
    { key: 'type', label: '类型', hint: '类型：攻击' },
  ],
  relics: [
    { key: 'rarity', label: '稀有度', hint: '稀有度：普通' },
    { key: 'effect', label: '效果', hint: '效果：每回合开始抽 1 张牌' },
  ],
  powers: [
    { key: 'description', label: '描述', hint: '描述：每层造成 1 点伤害' },
  ],
  potions: [
    { key: 'rarity', label: '稀有度', hint: '稀有度：普通' },
    { key: 'effect', label: '效果', hint: '效果：回复 10 点生命' },
  ],
  events: [
    { key: 'description', label: '事件文本', hint: '描述：你在塔中遇到……' },
  ],
  enchantments: [
    { key: 'description', label: '描述', hint: '描述：附魔后的效果说明' },
  ],
})

/** Terms a design must state before a preset can be generated for that kind. */
export function missingRequirements(kind, fields) {
  const required = KIND_REQUIREMENTS[kind] || []
  return required.filter((entry) => !String(fields?.[entry.key] ?? '').trim())
}


const KIND_ALIASES = Object.freeze({
  character: ['角色', '人物', 'character', 'characters'],
  cards: ['卡牌', '卡', '卡牌设计', 'cards', 'card'],
  relics: ['遗物', '遗物设计', 'relics', 'relic'],
  powers: ['状态', '能力', '状态设计', 'power', 'powers', 'buff', 'debuff'],
  potions: ['药水', '药水设计', 'potion', 'potions'],
  events: ['事件', '事件设计', 'event', 'events'],
  enchantments: ['附魔', '附魔设计', 'enchantment', 'enchantments', 'enchant'],
})

const KIND_LABELS = Object.freeze({
  character: '角色', cards: '卡牌', relics: '遗物', powers: '状态', potions: '药水', events: '事件', enchantments: '附魔',
})

const CLASS_PREFIX = Object.freeze({
  character: 'Character', cards: 'Card', relics: 'Relic', powers: 'Power', potions: 'Potion', events: 'Event', enchantments: 'Enchantment',
})

const FIELD_ALIASES = Object.freeze({
  name: ['名称', '名字', '标题', '卡名', '遗物名', '事件名', 'name', 'title'],
  className: ['类名', '类名/英文名', '英文名', 'class', 'classname', 'type name'],
  type: ['类型', '卡牌类型', 'type'],
  rarity: ['稀有度', 'rarity'],
  cost: ['费用', '费', 'cost', 'energy cost'],
  target: ['目标', 'target'],
  effect: ['效果', '卡牌效果', '作用', '效果文本', 'effect', 'effects', 'text'],
  description: ['描述', '说明', 'description', 'story'],
  upgrade: ['升级', '升级效果', '升级后', 'upgrade'],
  keywords: ['关键词', '关键字', 'keywords', 'keyword'],
  pool: ['卡池', '池', 'pool'],
  flavor: ['风味', '风味文本', 'flavor', 'flavour'],
  timing: ['时机', '触发', 'timing', 'trigger'],
  value: ['数值', '数量', 'value', 'amount'],
  act: ['章节', '幕', 'act'],
  story: ['故事', '事件故事', 'story', 'text'],
  options: ['选项', 'options', 'choices'],
  maxHp: ['生命', '最大生命', 'hp', 'maxhp', 'max hp'],
  startingGold: ['金币', '初始金币', 'gold', 'starting gold'],
  gender: ['性别', 'gender'],
  color: ['颜色', 'color', 'colour'],
  usage: ['使用方式', 'usage'],
  cards: ['抽牌', '抽卡', 'cards', 'draw'],
  energy: ['能量', 'energy'],
  heal: ['治疗', '回复', 'heal'],
  powerType: ['状态类型', 'powertype', 'power type'],
  stackType: ['叠层', '叠层方式', 'stacktype', 'stack type'],
  instanceType: ['实例', '实例类型', 'instancetype', 'instance type'],
  smartDescription: ['智能描述', 'smartdescription', 'smart description'],
  remoteDescription: ['多人描述', 'remotedescription', 'remote description'],
  extraText: ['额外文本', '附魔文本', 'extratext', 'extra text'],
  showAmount: ['显示数值', 'showamount', 'show amount'],
})

const FIELD_LOOKUP = new Map()
for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
  for (const alias of aliases) FIELD_LOOKUP.set(alias.toLowerCase(), field)
}

const CARD_TYPES = Object.freeze({
  攻击: 'Attack', 攻击牌: 'Attack', attack: 'Attack',
  技能: 'Skill', 技能牌: 'Skill', skill: 'Skill',
  能力: 'Power', 能力牌: 'Power', power: 'Power',
  状态: 'Status', 状态牌: 'Status', status: 'Status',
  诅咒: 'Curse', curse: 'Curse',
  任务: 'Quest', quest: 'Quest',
})

const CARD_RARITIES = Object.freeze({
  基础: 'Basic', 普通: 'Common', 常见: 'Common', 罕见: 'Uncommon', 稀有: 'Rare',
  远古: 'Ancient', 事件: 'Event', 衍生: 'Token', 状态: 'Status', 诅咒: 'Curse', 任务: 'Quest',
  basic: 'Basic', common: 'Common', uncommon: 'Uncommon', rare: 'Rare', ancient: 'Ancient',
  event: 'Event', token: 'Token', status: 'Status', curse: 'Curse', quest: 'Quest',
})

const RELIC_RARITIES = Object.freeze({
  初始: 'Starter', 普通: 'Common', 罕见: 'Uncommon', 稀有: 'Rare',  boss: 'Boss', Boss: 'Boss',
  商店: 'Shop', 事件: 'Event', 远古: 'Ancient',
  starter: 'Starter', common: 'Common', uncommon: 'Uncommon', rare: 'Rare', shop: 'Shop', ancient: 'Ancient',
})

const CARD_TARGETS = Object.freeze({
  任意敌人: 'AnyEnemy', 一名敌人: 'AnyEnemy', 敌人: 'AnyEnemy',
  所有敌人: 'AllEnemies', 全体敌人: 'AllEnemies',
  随机敌人: 'RandomEnemy',
  任意友方: 'AnyAlly', 一名友方: 'AnyAlly', 友方: 'AnyAlly',
  所有友方: 'AllAllies', 全体友方: 'AllAllies',
  任意玩家: 'AnyPlayer', 玩家: 'AnyPlayer',
  自身: 'Self', 自己: 'Self',
  无目标: 'None', 无: 'None',
  指定位置: 'TargetedNoCreature', 位置: 'TargetedNoCreature',
  奥斯提: 'Osty',
  anyenemy: 'AnyEnemy', allenemies: 'AllEnemies', randomenemy: 'RandomEnemy',
  anyally: 'AnyAlly', allallies: 'AllAllies', anyplayer: 'AnyPlayer', self: 'Self', none: 'None', osty: 'Osty',
})

const GENERIC_HEADINGS = new Set([
  '设计', '总览', '设计总览', '设计目标', '内容范围', '设计约束', '验收要点', '验收', '说明', '备注',
  '玩法', '平衡', '兼容', '兼容性', '其他', '附录', '风险', '依赖', 'overview', 'goals', 'scope',
  'constraints', 'acceptance', 'notes', 'appendix', 'other', 'design',
])

function nowIso() {
  return new Date().toISOString()
}

function uid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID()
  return `design-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function normalizeHeading(value) {
  return String(value ?? '').replace(/[#*`]/g, '').replace(/[：:]\s*$/, '').trim()
}

function detectKind(value) {
  const text = normalizeHeading(value).toLowerCase()
  for (const [kind, aliases] of Object.entries(KIND_ALIASES)) {
    for (const alias of aliases) {
      const lower = alias.toLowerCase()
      if (text === lower) return { kind, name: '' }
      if (text.startsWith(`${lower}：`) || text.startsWith(`${lower}:`)) {
        return { kind, name: normalizeHeading(text.slice(lower.length + 1)) }
      }
      // "卡牌 - 烈焰斩" and "卡牌 | 烈焰斩"
      const separated = new RegExp(`^${lower}\\s*[-—|/]\\s*(.+)$`, 'i').exec(text)
      if (separated) return { kind, name: separated[1].trim() }
    }
  }
  return null
}

function parseFieldKey(raw) {
  const key = String(raw ?? '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  return FIELD_LOOKUP.get(key) || null
}

function parseFieldsFromLines(lines) {
  const fields = {}
  const paragraphs = []
  const warnings = []
  let inCode = false
  for (const entry of lines) {
    const line = entry.text.trim()
    if (line.startsWith('```')) { inCode = !inCode; continue }
    if (inCode || !line) continue
    if (/^\|.*\|$/.test(line)) continue
    const bullet = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line)
    const body = bullet ? bullet[1] : line
    const kv = /^([^：:]{1,40})[：:]\s*(.*)$/.exec(body)
    if (kv) {
      const key = parseFieldKey(kv[1])
      if (key) {
        const value = kv[2].replace(/^[*_`]+|[*_`]+$/g, '').trim()
        if (value) fields[key] = fields[key] ? `${fields[key]}\n${value}` : value
        continue
      }
    }
    if (!bullet) paragraphs.push(body)
  }
  return { fields, paragraphs, warnings }
}

function parseTable(lines) {
  const rows = []
  for (const entry of lines) {
    const line = entry.text.trim()
    if (!/^\|.*\|$/.test(line)) continue
    const cells = line.slice(1, -1).replace(/\\\|/g, '\u0000').split('|').map((cell) => cell.replace(/\u0000/g, '|').trim())
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue
    rows.push({ cells, line: entry.line })
  }
  return rows
}

function tableToFields(rows) {
  if (rows.length < 2) return null
  const header = rows[0].cells.map((cell) => parseFieldKey(cell) || cell.toLowerCase())
  if (!header.includes('name')) return null
  return rows.slice(1).filter((row) => row.cells.some(Boolean)).map((row) => {
    const fields = {}
    header.forEach((field, index) => {
      const value = row.cells[index] || ''
      if (value) fields[field] = value
    })
    return { fields, line: row.line }
  })
}

function parseKvTable(rows) {
  if (rows.length < 2) return null
  const fields = {}
  let useful = false
  for (const row of rows) {
    if (row.cells.length < 2) continue
    const key = parseFieldKey(row.cells[0])
    if (!key) continue
    fields[key] = row.cells.slice(1).join(' ').trim()
    useful = true
  }
  return useful ? fields : null
}

function parseInlineBullet(line, lineNumber = 0) {
  const text = String(line ?? '').trim()
  const match = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(text)
  if (!match) return null
  const body = match[1]
  const separator = body.search(/[：:]/)
  if (separator < 0) return null
  const left = body.slice(0, separator).trim()
  const right = body.slice(separator + 1).trim()
  if (!left || !right || left.length > 40) return null
  if (parseFieldKey(left)) return null
  // A compact row may put metadata in parentheses before the colon.
  const name = left.replace(/[（(].*?[）)]/g, '').trim()
  if (!name) return null
  return { name, meta: left, body: right, line: lineNumber }
}

function slugClassName(name, kind, index) {
  const ascii = String(name ?? '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
  if (ascii) {
    const candidate = ascii.split(/\s+/).map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join('')
    if (/^[A-Za-z_]\w*$/.test(candidate)) return candidate
  }
  return `${CLASS_PREFIX[kind] || 'Generated'}${index}`
}

function titleCase(value) {
  return String(value ?? '').replace(/\b[a-z]/g, (character) => character.toUpperCase())
}

function normalizeClassName(value, fallback) {
  const raw = String(value ?? '').replace(/[^A-Za-z0-9_]/g, '')
  return /^[A-Za-z_]\w*$/.test(raw) ? raw : fallback
}

function splitClauses(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split(/\n|(?<=[。！？!?；;])|(?<=[，,])/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function inferCardType(text) {
  const value = String(text ?? '')
  if (/攻击|attack/i.test(value)) return 'Attack'
  if (/技能|skill/i.test(value)) return 'Skill'
  if (/能力|power/i.test(value)) return 'Power'
  if (/诅咒|curse/i.test(value)) return 'Curse'
  if (/任务|quest/i.test(value)) return 'Quest'
  if (/状态牌|status card/i.test(value)) return 'Status'
  return ''
}

function inferTarget(text, effects, type) {
  const value = String(text ?? '')
  for (const [alias, target] of Object.entries(CARD_TARGETS)) {
    if (value.includes(alias) && target) return target
  }
  const damage = effects.find((effect) => effect.action === 'damage')
  if (damage?.target) return damage.target
  if (type === 'Power' || type === 'Status' || type === 'Curse' || type === 'Quest') return 'Self'
  return type === 'Attack' ? 'AnyEnemy' : 'Self'
}

function inferTiming(text, fallback) {
  const value = String(text ?? '')
  if (/拾取|获得时|upon pickup|when obtained/i.test(value)) return 'pickup'
  if (/战斗结束|victory|combat end/i.test(value)) return 'combat-victory'
  if (/回合开始|turn start|每回合/i.test(value)) return 'turn-start'
  return fallback
}

function cardEffectsForDraft(effects, cardTarget) {
  const core = { damage: 0, hits: 1, block: 0, draw: 0, energy: 0, powers: [], semanticEffects: [] }
  for (const effect of effects) {
    if (effect.action === 'damage') {
      core.damage += effect.amount
      core.hits = Math.max(core.hits, effect.times || 1)
    } else if (effect.action === 'block') core.block += effect.amount
    else if (effect.action === 'draw') core.draw += effect.amount
    else if (effect.action === 'energy') core.energy += effect.amount
    else if (effect.action === 'power') {
      const followsCard = effect.target === cardTarget
        || (effect.target === 'AnyEnemy' && ['AllEnemies', 'RandomEnemy'].includes(cardTarget))
      const target = followsCard ? 'card' : effect.target
      const existing = core.powers.find((power) => power.name === effect.power.replace(/Power$/, '') && power.target === target)
      if (existing) existing.amount += effect.amount
      else core.powers.push({ name: effect.power.replace(/Power$/, ''), amount: effect.amount, upgrade: 0, target })
    } else {
      core.semanticEffects.push(effect)
    }
  }
  return core
}

function baseCard(fields, name, className, index, warnings) {
  const effectText = [fields.effect, fields.description, fields.story].filter(Boolean).join('\n')
  const parsed = parseEffectText(effectText)
  warnings.push(...parsed.warnings)
  const type = CARD_TYPES[String(fields.type ?? '').trim()] || CARD_TYPES[String(fields.type ?? '').trim().toLowerCase()] || inferCardType(`${fields.type ?? ''} ${effectText}`) || 'Attack'
  const targetField = String(fields.target ?? '').trim()
  const target = CARD_TARGETS[targetField] || CARD_TARGETS[targetField.toLowerCase()] || inferTarget(effectText, parsed.effects, type)
  const locked = cardEffectsForDraft(parsed.effects, target)
  const costText = String(fields.cost ?? '').trim()
  const costX = /^x$/i.test(costText)
  const cost = costX ? 1 : Math.max(0, Math.trunc(parseAmount(costText, type === 'Attack' ? 1 : 0)))
  const upgrade = parseUpgradeText(fields.upgrade, {
    damage: locked.damage, block: locked.block, draw: locked.draw, energy: locked.energy,
    powers: Object.fromEntries(locked.powers.map((power) => [power.name, power.amount])),
  })
  const keywords = new Set()
  for (const word of Object.keys(KEYWORD_ALIASES)) {
    if (String(fields.keywords ?? '').toLowerCase().includes(word.toLowerCase())) keywords.add(KEYWORD_ALIASES[word])
  }
  const rarity = CARD_RARITIES[String(fields.rarity ?? '').trim()] || CARD_RARITIES[String(fields.rarity ?? '').trim().toLowerCase()] || 'Common'
  const semanticEffects = locked.semanticEffects
  if (parsed.effects.length === 0 && effectText.trim()) {
    warnings.push('未从效果文本中识别出结构化效果；原文会作为补充文本保留。')
  }
  return {
    className,
    title: name,
    description: effectText,
    descriptionManual: false,
    cost,
    costUpgrade: upgrade.cost,
    costX,
    type,
    rarity,
    target,
    pool: String(fields.pool ?? '').trim(),
    hasAttack: locked.damage > 0,
    damage: locked.damage,
    hits: locked.hits,
    upgradeDamage: upgrade.damage,
    hasBlock: locked.block > 0,
    block: locked.block,
    upgradeBlock: upgrade.block,
    draw: locked.draw,
    upgradeDraw: upgrade.draw,
    energy: locked.energy,
    upgradeEnergy: upgrade.energy,
    powers: locked.powers.map((power) => ({ ...power, upgrade: upgrade.powers[power.name] || 0 })),
    keywords: [...keywords].filter((keyword) => !upgrade.removedKeywords.includes(keyword)),
    upgradeKeywordsAdded: upgrade.addedKeywords,
    upgradeKeywordsRemoved: upgrade.removedKeywords,
    dynamicVars: [],
    hoverTips: [],
    semanticEffects,
    customText: parsed.effects.length === 0 ? effectText : '',
    portrait: '',
    frame: '',
    starter: /起始|初始|starter/i.test(effectText),
    starterCount: 1,
  }
}

function baseRelic(fields, name, className, warnings) {
  const effectText = [fields.effect, fields.description].filter(Boolean).join('\n')
  const parsed = parseEffectText(effectText)
  warnings.push(...parsed.warnings)
  const coreEffects = parsed.effects.filter((effect) => ['draw', 'energy', 'block', 'heal', 'maxhp', 'gold', 'power'].includes(effect.action))
  const primary = coreEffects[0] || null
  const semanticEffects = parsed.effects.filter((effect) => effect !== primary)
  const effect = primary?.action || 'none'
  const value = primary?.amount || Math.max(1, Math.trunc(parseAmount(fields.value, 1)))
  const timing = inferTiming(effectText, effect === 'heal' ? 'combat-victory' : effect === 'maxhp' || effect === 'gold' ? 'pickup' : 'turn-start')
  const rarity = RELIC_RARITIES[String(fields.rarity ?? '').trim()] || RELIC_RARITIES[String(fields.rarity ?? '').trim().toLowerCase()] || 'Common'
  if (parsed.effects.length === 0 && effectText.trim()) warnings.push('未从遗物效果文本中识别出结构化效果；原文会作为描述保留。')
  return {
    className,
    title: name,
    description: effectText,
    descriptionManual: false,
    flavor: String(fields.flavor ?? '').trim(),
    rarity,
    pool: String(fields.pool ?? '').trim(),
    starter: /起始|初始|starter/i.test(effectText),
    shop: !/不能.*商店|not.*shop/i.test(effectText),
    effect,
    value,
    powerName: primary?.action === 'power' ? primary.power.replace(/Power$/, '') : '',
    timing,
    hoverTips: [],
    dynamicVars: [],
    semanticEffects,
    icon: '',
    iconOutline: '',
    bigIcon: '',
  }
}

function basePower(fields, name, className, warnings) {
  const description = [fields.description, fields.effect].filter(Boolean).join('\n')
  if (!description.trim()) warnings.push('状态没有描述；生成后请在预设中补充。')
  const rawType = String(fields.powerType ?? fields.type ?? '').trim().toLowerCase()
  const powerType = /debuff|减益|负面/.test(rawType) ? 'Debuff' : /none|无/.test(rawType) ? 'None' : 'Buff'
  const rawStack = String(fields.stackType ?? '').trim().toLowerCase()
  const stackType = /single|单层|不叠/.test(rawStack) ? 'Single' : /none|无/.test(rawStack) ? 'None' : 'Counter'
  return {
    className,
    title: name,
    description,
    smartDescription: String(fields.smartDescription ?? '').trim(),
    remoteDescription: String(fields.remoteDescription ?? '').trim(),
    powerType,
    stackType,
    instanceType: /instanc|独立/.test(String(fields.instanceType ?? '').toLowerCase()) ? 'Instanced' : 'None',
    icon: '',
    bigIcon: '',
  }
}

function basePotion(fields, name, className, warnings) {
  const effectText = [fields.effect, fields.description].filter(Boolean).join('\n')
  const parsed = parseEffectText(effectText)
  warnings.push(...parsed.warnings)
  let cards = Math.max(0, Math.trunc(parseAmount(fields.cards, 0)))
  let energy = Math.max(0, Math.trunc(parseAmount(fields.energy, 0)))
  let heal = Math.max(0, Math.trunc(parseAmount(fields.heal, 0)))
  const semanticEffects = []
  for (const effect of parsed.effects) {
    if (effect.action === 'draw') cards += effect.amount
    else if (effect.action === 'energy') energy += effect.amount
    else if (effect.action === 'heal') heal += effect.amount
    else semanticEffects.push(effect)
  }
  const usageRaw = String(fields.usage ?? '').trim()
  const usage = ['CombatOnly', 'AnyTime', 'Automatic', 'None'].includes(usageRaw) ? usageRaw : 'CombatOnly'
  const targetRaw = String(fields.target ?? '').trim()
  const target = ['Self', 'AnyEnemy', 'AllEnemies', 'None'].includes(targetRaw) ? targetRaw : 'Self'
  return {
    className,
    title: name,
    description: effectText,
    descriptionManual: false,
    rarity: CARD_RARITIES[String(fields.rarity ?? '').trim()] || 'Common',
    target,
    usage,
    cards: Math.trunc(cards),
    energy: Math.trunc(energy),
    heal: Math.trunc(heal),
    semanticEffects,
    icon: '',
    outline: '',
  }
}

function baseEvent(fields, name, className, warnings) {
  const story = String(fields.story ?? fields.description ?? fields.effect ?? '').trim()
  const optionLines = splitClauses(fields.options || '')
  const options = []
  for (const line of optionLines) {
    const match = /^[-*+]?\s*([^：:]{1,40})[：:]\s*(.*)$/.exec(line)
    if (!match) continue
    const title = match[1].replace(/[（(].*?[）)]/g, '').trim()
    if (!title) continue
    const text = match[2].trim()
    const parsed = parseEffectText(text)
    options.push({
      uid: uid(),
      id: title.replace(/[^A-Za-z0-9_]/g, '').toUpperCase() || `OPTION_${options.length + 1}`,
      title,
      description: text,
      target: 'END',
      effects: parsed.effects,
    })
  }
  if (options.length === 0) options.push({ uid: uid(), id: 'LEAVE', title: '离开', description: '', target: 'END', effects: [] })
  const act = String(fields.act ?? '').trim() || 'Glory'
  return {
    className,
    title: name,
    description: story,
    descriptionManual: true,
    act,
    backgroundMode: 'image',
    backgroundImage: '',
    backgroundScene: '',
    layoutScene: '',
    stages: [
      {
        uid: uid(), id: 'INITIAL', title: '初始页', description: story,
        backgroundImage: '', backgroundScene: '', terminal: false, options,
      },
      { uid: uid(), id: 'END', title: '结束阶段', description: '', backgroundImage: '', backgroundScene: '', terminal: true, options: [] },
    ],
  }
}

function baseEnchantment(fields, name, className, warnings) {
  const description = [fields.description, fields.effect].filter(Boolean).join('\n')
  if (!description.trim()) warnings.push('附魔没有描述；生成后请在预设中补充。')
  return {
    className,
    title: name,
    description,
    descriptionManual: true,
    extraText: String(fields.extraText ?? '').trim(),
    icon: '',
    showAmount: fields.showAmount === undefined ? true : !/false|否|不/i.test(String(fields.showAmount)),
  }
}

function baseCharacter(fields, name, className, warnings) {
  const maxHp = Math.max(1, Math.trunc(parseAmount(fields.maxHp, 80)))
  const gold = Math.max(0, Math.trunc(parseAmount(fields.startingGold, 99)))
  const genderRaw = String(fields.gender ?? '').trim().toLowerCase()
  const gender = /fem|女/.test(genderRaw) ? 'Feminine' : /masc|男/.test(genderRaw) ? 'Masculine' : 'Neutral'
  const color = /^#[0-9a-f]{6}$/i.test(String(fields.color ?? '').trim()) ? String(fields.color).trim() : '#8d7bff'
  if (!fields.maxHp) warnings.push('未写最大生命，使用默认 80。')
  return {
    className,
    title: name,
    description: String(fields.description ?? fields.effect ?? '').trim(),
    maxHp,
    startingGold: gold,
    gender,
    color,
    cardPool: String(fields.pool ?? '').trim(),
    relicPool: 'SharedRelicPool',
    potionPool: 'SharedPotionPool',
  }
}

/**
 * Parse a Markdown design document.
 *
 * @param {string} text
 * @param {{path?: string, kinds?: string[]}} [options]
 */
export function parseDesignText(text, options = {}) {
  const sourcePath = options.path || ''
  const allowed = new Set((options.kinds && options.kinds.length ? options.kinds : DESIGN_KINDS).filter((kind) => DESIGN_KINDS.includes(kind)))
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((value, index) => ({ text: value, line: index + 1 }))
  const blocks = []
  let activeKind = null
  let entry = null

  const flushEntry = () => {
    if (!entry) return
    blocks.push(entry)
    entry = null
  }
  const startEntry = (kind, name, line, level) => {
    flushEntry()
    entry = { kind, name: name || '', line, level, lines: [] }
  }

  for (const line of lines) {
    const trimmed = line.text.trim()
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (heading) {
      const level = heading[1].length
      const title = normalizeHeading(heading[2])
      const detected = detectKind(title)
      if (level <= 2) {
        flushEntry()
        if (detected) {
          activeKind = detected.kind
          if (detected.name) startEntry(detected.kind, detected.name, line.line, level)
        } else {
          const lower = title.toLowerCase()
          if (GENERIC_HEADINGS.has(lower) || level === 1) activeKind = null
          else activeKind = null
        }
        continue
      }
      if (detected) {
        activeKind = detected.kind
        if (detected.name) startEntry(detected.kind, detected.name, line.line, level)
        else flushEntry()
        continue
      }
      if (activeKind) startEntry(activeKind, title, line.line, level)
      else flushEntry()
      continue
    }
    if (entry) entry.lines.push(line)
  }
  flushEntry()

  const candidates = []
  const warnings = []
  const counters = Object.fromEntries(DESIGN_KINDS.map((kind) => [kind, 0]))
  const seen = new Set()

  const addCandidate = (kind, name, fields, line, evidence) => {
    if (!allowed.has(kind)) return
    counters[kind] += 1
    const index = counters[kind]
    const cleanName = String(name || fields.name || fields.title || '').trim() || `${KIND_LABELS[kind]}${index}`
    const explicitClass = normalizeClassName(fields.className, '')
    const className = explicitClass || slugClassName(cleanName, kind, index)
    const candidateWarnings = []
    if (!explicitClass && /[^\x00-\x7F]/.test(cleanName)) {
      candidateWarnings.push(`名称不是 ASCII，已生成占位类名 ${className}；请在预设中改成合法英文类名。`)
    }
    let preset
    if (kind === 'cards') preset = baseCard(fields, cleanName, className, index, candidateWarnings)
    else if (kind === 'relics') preset = baseRelic(fields, cleanName, className, candidateWarnings)
    else if (kind === 'powers') preset = basePower(fields, cleanName, className, candidateWarnings)
    else if (kind === 'potions') preset = basePotion(fields, cleanName, className, candidateWarnings)
    else if (kind === 'events') preset = baseEvent(fields, cleanName, className, candidateWarnings)
    else if (kind === 'enchantments') preset = baseEnchantment(fields, cleanName, className, candidateWarnings)
    else preset = baseCharacter(fields, cleanName, className, candidateWarnings)

    const fullEffects = kind === 'cards'
      ? [
        ...(preset.hasAttack ? [{ action: 'damage', amount: preset.damage, target: preset.target, ...(preset.hits > 1 ? { times: preset.hits } : {}) }] : []),
        ...(preset.hasBlock ? [{ action: 'block', amount: preset.block, target: preset.target }] : []),
        ...(preset.draw ? [{ action: 'draw', amount: preset.draw, target: 'Self' }] : []),
        ...(preset.energy ? [{ action: 'energy', amount: preset.energy, target: 'Self' }] : []),
        ...(preset.powers || []).map((power) => ({ action: 'power', amount: power.amount, power: `${power.name.replace(/Power$/, '')}Power`, target: power.target === 'card' ? preset.target : power.target })),
        ...(preset.semanticEffects || []),
      ]
      : kind === 'relics'
        ? [
          ...(preset.effect && preset.effect !== 'none' ? [{ action: preset.effect === 'power' ? 'power' : preset.effect, amount: preset.value, ...(preset.effect === 'power' ? { power: `${preset.powerName}Power` } : {}), target: preset.effect === 'power' ? 'Self' : 'Self' }] : []),
          ...(preset.semanticEffects || []),
        ]
        : kind === 'potions'
          ? [
            ...(preset.cards ? [{ action: 'draw', amount: preset.cards, target: 'Self' }] : []),
            ...(preset.energy ? [{ action: 'energy', amount: preset.energy, target: 'Self' }] : []),
            ...(preset.heal ? [{ action: 'heal', amount: preset.heal, target: 'Self' }] : []),
            ...(preset.semanticEffects || []),
          ]
          : (preset.semanticEffects || [])
    const key = `${kind}:${className.toLowerCase()}`
    if (seen.has(key)) {
      warnings.push(`第 ${line} 行：${KIND_LABELS[kind]}“${cleanName}”与前面的候选类名重复，已跳过。`)
      return
    }
    seen.add(key)
    const confidence = Math.min(1, 0.45
      + (fields.effect || fields.description || fields.story ? 0.22 : 0)
      + (fullEffects.length > 0 ? 0.22 : 0)
      + (fields.className ? 0.11 : 0))
    const missing = missingRequirements(kind, fields)
    if (missing.length > 0) {
      candidateWarnings.push(`条件不足：缺少${missing.map((entry) => entry.label).join('、')}。`)
    }
    candidates.push({
      id: `${kind}-${index}-${line}`,
      kind,
      name: cleanName,
      className,
      line,
      evidence: evidence || [],
      confidence: Number(confidence.toFixed(2)),
      missing,
      ready: missing.length === 0,
      warnings: [...candidateWarnings],
      effects: fullEffects,
      effectSummary: fullEffects.length ? fullEffects.map(describeEffect) : ['未识别到结构化效果'],
      fields,
      preset,
      sourcePath,
    })
  }

  // Table candidates: a section-level table with a name column is the most
  // compact way to write a content list, so prefer it over bullet guessing.
  let sectionKind = null
  let sectionLines = []
  const flushSection = () => {
    if (!sectionKind) { sectionLines = []; return }
    const table = tableToFields(parseTable(sectionLines))
    if (table) {
      for (const row of table) addCandidate(sectionKind, row.fields.name || row.fields.title, row.fields, row.line, ['table'])
    } else {
      // Compact bullet rows only if no explicit entry headings existed.
      const hasEntries = blocks.some((block) => block.kind === sectionKind)
      if (!hasEntries) {
        for (const entry of sectionLines) {
          const inline = parseInlineBullet(entry.text, entry.line)
          if (!inline) continue
          const fields = { effect: inline.body }
          const meta = inline.meta
          const cost = /([0-9]+|[一二两三四五六七八九十]+)\s*费/.exec(meta)
          if (cost) fields.cost = cost[1]
          const rarity = Object.keys(CARD_RARITIES).find((key) => meta.includes(key))
          if (rarity) fields.rarity = rarity
          addCandidate(sectionKind, inline.name, fields, entry.line, ['bullet'])
        }
      }
    }
    sectionKind = null
    sectionLines = []
  }

  // Re-walk sections for tables and bullet rows, while blocks handle headings.
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const heading = /^(#{1,6})\s+(.+)$/.exec(line.text.trim())
    if (heading) {
      const level = heading[1].length
      const title = normalizeHeading(heading[2])
      const detected = detectKind(title)
      if (level <= 2) {
        flushSection()
        sectionKind = detected && !detected.name ? detected.kind : null
      } else {
        // Entry headings and their bodies are handled from `blocks`; table
        // scanning is only for a section body before the first entry.
        flushSection()
        sectionKind = detected && !detected.name ? detected.kind : null
      }
      continue
    }
    if (sectionKind) sectionLines.push(line)
  }
  flushSection()

  for (const block of blocks) {
    const parsed = parseFieldsFromLines(block.lines)
    const fields = { ...parsed.fields }
    const tableRows = parseTable(block.lines)
    const kv = parseKvTable(tableRows)
    if (kv) Object.assign(fields, kv)
    const tableCandidates = tableToFields(tableRows)
    if (tableCandidates) {
      for (const row of tableCandidates) addCandidate(block.kind, row.fields.name || row.fields.title || block.name, row.fields, row.line, ['table'])
      continue
    }
    if (!fields.effect && !fields.description && !fields.story && parsed.paragraphs.length > 0) {
      fields.effect = parsed.paragraphs.join('\n')
    }
    if (!fields.name && block.name) fields.name = block.name
    addCandidate(block.kind, block.name || block.lines[0]?.text || '', fields, block.line, ['heading'])
  }

  candidates.sort((left, right) => left.line - right.line || left.kind.localeCompare(right.kind))
  const stats = Object.fromEntries(DESIGN_KINDS.map((kind) => [kind, candidates.filter((candidate) => candidate.kind === kind).length]))
  return {
    format: 'mod-studio/design-candidates',
    version: 1,
    parsedAt: nowIso(),
    sourcePath,
    stats,
    candidates,
    warnings,
  }
}

/**
 * Merge reviewed candidates into drafts. The Host persists the returned drafts;
 * the UI can import directly and the CLI can preview without writing.
 */
export function applyDesignCandidates(drafts, candidates, options = {}) {
  const base = {
    version: 2,
    character: null,
    characters: [],
    cards: [],
    relics: [],
    powers: [],
    potions: [],
    events: [],
    enchantments: [],
    keywords: [],
    variables: [],
    tips: [],
    design: [],
    settings: { cardFrame: '', relicFrame: '' },
    ...(drafts || {}),
  }
  for (const key of ['cards', 'relics', 'powers', 'potions', 'events', 'enchantments']) {
    base[key] = Array.isArray(base[key]) ? [...base[key]] : []
  }
  const used = new Set()
  for (const key of ['cards', 'relics', 'powers', 'potions', 'events', 'enchantments']) {
    for (const item of base[key]) if (item?.className) used.add(String(item.className).toLowerCase())
  }
  if (base.character?.className) used.add(String(base.character.className).toLowerCase())
  for (const item of options.scan?.items || []) if (item?.className) used.add(String(item.className).toLowerCase())
  const existingClasses = new Set(used)

  const imported = []
  const skipped = []
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const kind = String(candidate?.kind ?? '')
    if (!DESIGN_KINDS.includes(kind)) {
      skipped.push({ id: candidate?.id, name: candidate?.name, reason: 'unknown-kind' })
      continue
    }
    const preset = candidate?.preset
    if (!preset || typeof preset !== 'object') {
      skipped.push({ id: candidate?.id, name: candidate?.name, reason: 'missing-preset' })
      continue
    }
    const requested = normalizeClassName(preset.className || candidate.className, '')
    if (!requested) {
      skipped.push({ id: candidate?.id, name: candidate?.name, reason: 'invalid-class-name' })
      continue
    }
    if (existingClasses.has(requested.toLowerCase())) {
      skipped.push({ id: candidate?.id, name: candidate?.name, className: requested, reason: 'class-already-exists' })
      continue
    }
    if (kind === 'character') {
      if (base.character && options.replaceCharacter !== true) {
        skipped.push({ id: candidate?.id, name: candidate?.name, reason: 'character-exists' })
        continue
      }
      base.character = {
        ...preset,
        uid: uid(),
        enabled: true,
        className: requested,
        sourceDesign: { path: candidate.sourcePath || '', line: candidate.line || 0, title: candidate.name || '' },
      }
      const characters = Array.isArray(base.characters) ? [...base.characters] : []
      const savedIndex = characters.findIndex((entry) => entry.className === base.character.className)
      if (savedIndex >= 0) characters[savedIndex] = base.character
      else characters.push(base.character)
      base.characters = characters
      imported.push({ kind, className: base.character.className, name: candidate.name || preset.title })
      existingClasses.add(base.character.className.toLowerCase())
      continue
    }
    const className = requested
    const item = {
      ...preset,
      className,
      uid: uid(),
      enabled: true,
      sourceDesign: { path: candidate.sourcePath || '', line: candidate.line || 0, title: candidate.name || '' },
    }
    if (kind === 'cards') {
      item.powers = Array.isArray(item.powers) ? item.powers : []
      item.keywords = Array.isArray(item.keywords) ? item.keywords : []
      item.dynamicVars = Array.isArray(item.dynamicVars) ? item.dynamicVars : []
      item.hoverTips = Array.isArray(item.hoverTips) ? item.hoverTips : []
    }
    if (kind === 'relics') {
      item.dynamicVars = Array.isArray(item.dynamicVars) ? item.dynamicVars : []
      item.hoverTips = Array.isArray(item.hoverTips) ? item.hoverTips : []
    }
    if (kind === 'events' && !Array.isArray(item.stages)) item.stages = []
    base[kind].push(item)
    existingClasses.add(className.toLowerCase())
    imported.push({ kind, className, name: candidate.name || preset.title })
  }
  return { drafts: base, imported, skipped }
}

export function summarizeCandidates(candidates) {
  const stats = Object.fromEntries(DESIGN_KINDS.map((kind) => [kind, 0]))
  for (const candidate of candidates || []) if (Object.hasOwn(stats, candidate.kind)) stats[candidate.kind] += 1
  return stats
}

/* ------------------------------------------------------------------ */
/* Concept design reference                                            */
/* ------------------------------------------------------------------ */

/**
 * A concept document is not a content list. It explains why a character
 * exists: its pillars, its economy and the ideas that are still unsettled.
 * The brief below is deliberately evidence-based: every derived statement
 * points at source lines, and nothing is upgraded into a requirement.
 */
export const CONCEPT_GUIDANCE = Object.freeze({
  role: 'concept-reference',
  authority: 'advisory',
  binding: false,
  mutable: true,
  statement: '概念设计只作为项目内设计参考：帮助理解创作意图、取舍与不变量，不要求实现逐字对应；文档会随开发推进修订，冲突时以最新草稿、工程代码和作者决定为准。',
})

const PHILOSOPHY_LABELS = Object.freeze({
  summary: ['设计理念', '核心理念', '设计哲学', '核心体验', '体验目标', '设计目标', '设计愿景', 'philosophy', 'design philosophy', 'core experience', 'vision', 'goals'],
  pillars: ['设计支柱', '核心支柱', '设计支点', 'pillars', 'design pillars'],
  principles: ['设计原则', '原则', 'principles', 'design principles'],
  themes: ['主题', '题材', '基调', '风格', '美术风格', '叙事基调', 'themes', 'tone', 'theme'],
  nonGoals: ['非目标', '不做', '不追求', 'non-goals', 'non goals', 'out of scope'],
})

const PHILOSOPHY_LOOKUP = new Map()
for (const [field, labels] of Object.entries(PHILOSOPHY_LABELS)) {
  for (const label of labels) PHILOSOPHY_LOOKUP.set(label.toLowerCase(), field)
}

const CONCEPT_SECTION_WORDS = new Set([
  '词条', '通用词条', '基础词条', '特殊效果', '特殊ui', '术式类型', '器具池', '初始卡组', '初始遗物',
  '基础遗物', '升级遗物', '特殊事件', '普通事件', '资源', '体系', '机制', '玩法', '概述', '总览',
])

const CONCEPT_EXCLUDED_TERMS = /^(?:初始|附属|特殊附属|来源|版本|作者|说明|描述|选项|第.体系|特殊ui|词条|卡池|稀有度)|(?:类型|档位|上限|数量)$/

function conceptLines(text) {
  return String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((value, index) => ({ text: value, line: index + 1 }))
}

function conceptText(value) {
  return String(value ?? '').replace(/^\s*(?:[-*+>]+|\d+[.)])\s*/, '').replace(/[*_`]/g, '').trim()
}

function conceptHeading(entry) {
  const match = /^(#{1,6})\s+(.+)$/.exec(entry.text.trim())
  return match ? { level: match[1].length, title: conceptText(match[2]) } : null
}

function philosophyField(value) {
  return PHILOSOPHY_LOOKUP.get(conceptText(value).replace(/[：:]\s*$/, '').toLowerCase()) || null
}

function collectStatedPhilosophy(lines) {
  const stated = { summary: [], pillars: [], principles: [], themes: [], nonGoals: [] }
  for (let index = 0; index < lines.length; index += 1) {
    const entry = lines[index]
    const heading = conceptHeading(entry)
    const raw = heading ? heading.title : conceptText(entry.text)
    const inline = /^(.{1,24}?)[：:]\s*(.+)$/.exec(raw)
    const field = philosophyField(heading ? heading.title : (inline ? inline[1] : raw))
    if (!field) continue
    const direct = heading ? '' : (inline ? inline[2].trim() : '')
    const values = []
    if (direct) values.push(direct)
    if (!direct || heading) {
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        const next = lines[cursor]
        const nextHeading = conceptHeading(next)
        if (nextHeading && nextHeading.level <= (heading?.level ?? 1)) break
        if (!next.text.trim()) {
          if (values.length) break
          continue
        }
        if (!heading && /^.{1,20}[：:]/.test(next.text.trim()) && values.length) break
        values.push(conceptText(next.text))
      }
    }
    for (const value of values) {
      if (!value) continue
      if (field === 'pillars' || field === 'principles') {
        const split = /^([^：:]{1,16})[：:]\s*(.+)$/.exec(value)
        stated[field].push({
          name: split ? split[1].trim() : '',
          statement: split ? split[2].trim() : value,
          basis: 'stated',
          evidence: [entry.line],
        })
      } else {
        stated[field].push(value)
      }
    }
  }
  return stated
}

function detectSystems(lines) {
  const systems = []
  const seen = new Set()
  for (const entry of lines) {
    const text = conceptText(entry.text)
    const explicit = /^第\s*[一二三四五六七八九十百千0-9]+\s*体系(?:机制)?\s*[：:]\s*(.+)$/.exec(text)
    const heading = conceptHeading(entry) && /^(.{2,24}?)体系$/.exec(conceptText(entry.text))
    const name = explicit ? explicit[1] : (heading ? heading[1] : '')
    const clean = conceptText(name)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    systems.push({ name: clean, line: entry.line })
  }
  return systems
}

function detectResources(lines) {
  const resources = []
  for (const entry of lines) {
    const match = /^(?:特殊附属法?力?|附属法?力?|资源(?:类型|体系)?)\s*[：:]\s*(.+)$/.exec(conceptText(entry.text))
    if (!match) continue
    for (const part of match[1].split(/[、,，/|]/)) {
      const name = conceptText(part)
      if (!name || name.length > 8) continue
      if (!resources.some((resource) => resource.name === name)) resources.push({ name, line: entry.line })
    }
  }
  return resources
}

function detectDefinitions(lines) {
  const definitions = []
  for (const entry of lines) {
    const text = conceptText(entry.text)
    const match = /^([\u3400-\u9fffA-Za-z][\u3400-\u9fffA-Za-z0-9\-－·]{1,17})\s*[：:]\s*(.{4,})$/.exec(text)
    if (!match) continue
    const term = match[1].trim()
    const definition = match[2].trim()
    if (CONCEPT_SECTION_WORDS.has(term.toLowerCase()) || CONCEPT_EXCLUDED_TERMS.test(term)) continue
    if (definitions.some((entry) => entry.term === term)) continue
    definitions.push({ term, definition: definition.slice(0, 160), line: entry.line })
  }
  return definitions
}

function systemMechanics(system, index, systems, definitions) {
  const start = system.line
  const end = systems[index + 1]?.line ?? Number.POSITIVE_INFINITY
  return definitions.filter((entry) => entry.line > start && entry.line < end).slice(0, 8)
}

function pillarStatement(system, mechanics) {
  if (mechanics.length === 0) return '文档把它作为一条独立体系展开，并有配套内容与卡牌。'
  const terms = mechanics.slice(0, 4).map((entry) => `「${entry.term}」`).join('')
  return `通过${terms}等 ${mechanics.length} 条词条，把该体系写成可结算的资源规则。`
}

/**
 * Parse a free-form concept design document into an advisory design brief.
 *
 * Explicit 设计理念/非目标 sections are used when present. Otherwise the brief
 * is derived from documented structure (systems, resources, vocabulary) and
 * marks every derived statement as such. No text is ever turned into a
 * requirement: `guidance.binding` is always false.
 *
 * @param {string} text
 * @param {{path?: string, title?: string, sourceFormat?: string}} [options]
 */
export function parseConceptDesign(text, options = {}) {
  const lines = conceptLines(text)
  const nonEmpty = lines.filter((entry) => entry.text.trim())
  const stated = collectStatedPhilosophy(lines)
  const systems = detectSystems(lines)
  const resources = detectResources(lines)
  const definitions = detectDefinitions(lines)
  const firstLine = nonEmpty[0] ? conceptText(nonEmpty[0].text) : ''
  const title = String(options.title ?? '').trim() || (firstLine.length <= 40 ? firstLine : '') || '概念设计'
  const allText = nonEmpty.map((entry) => entry.text).join('\n')

  const derivedPillars = systems.map((system, index) => {
    const mechanics = systemMechanics(system, index, systems, definitions)
    return { name: system.name, statement: pillarStatement(system, mechanics), basis: 'derived', evidence: [system.line] }
  })
  const pillars = stated.pillars.length ? stated.pillars : derivedPillars

  const principles = [...stated.principles]
  const addPrinciple = (statement, pattern) => {
    const evidence = nonEmpty.filter((entry) => pattern.test(entry.text)).slice(0, 2).map((entry) => entry.line)
    if (evidence.length) principles.push({ name: '', statement, basis: 'derived', evidence })
  }
  addPrinciple('资源即决策：把资源类型切换限制为每回合一次，避免无限重排。', /每(?:个)?回合.{0,10}切换|每回合仅可切换/)
  addPrinciple('框架优先：优先复用 RitsuLib 的次要资源、多角标与自定义目标能力。', /(?:RitsuLib|Ritsulib|框架|内置).{0,30}(?:允许|适配|复用|沿用)/i)
  addPrinciple('分阶段落地：先完成一个可验证的体系，再扩展其余内容。', /^(?:先做|首先|先实现|第一版先)/)

  const phases = nonEmpty.map((entry) => conceptText(entry.text)).filter((value) => /^(?:先做|首先|先实现|第一版先)/.test(value)).slice(0, 6)
  const openQuestions = []
  for (const entry of nonEmpty) {
    const value = conceptText(entry.text)
    if (!/(?:可以尝试|或许|待定|仍不确定|尚未决定|？|\?)/.test(value)) continue
    if (/^选项|选项\d|^(?:稀有|普通|罕见|稀有度)/.test(value)) continue
    if (value.length > 160 || openQuestions.includes(value)) continue
    openQuestions.push(value)
  }
  const frameworkReuse = nonEmpty
    .map((entry) => ({ text: conceptText(entry.text), line: entry.line }))
    .filter((entry) => /(?:RitsuLib|Ritsulib|框架|内置|原版).{0,30}(?:允许|适配|复用|沿用)/i.test(entry.text))
    .slice(0, 6)

  const coreLoop = []
  if (/回合开始时[\s\S]{0,24}?(?:切换|获得)|每个回合开始后可切换/.test(allText)) coreLoop.push('回合开始：结算法力获取，并决定是否切换当前法力类型。')
  if (/构造/.test(allText)) coreLoop.push('打出卡牌：消耗对应法力构造器具，或按术式类型释放术式。')
  if (/维持/.test(allText)) coreLoop.push('回合结束：支付领域、结界与器具的维持；可决定是否释放解放术式。')
  if (/损毁/.test(allText)) coreLoop.push('失去维持或被替换时损毁器具，触发回收与损毁效果。')

  const vocabulary = { total: definitions.length, samples: definitions.slice(0, 16) }
  const summaryParts = []
  if (systems.length) summaryParts.push(`以「${systems.map((system) => system.name).join('」「')}」${systems.length} 条体系为骨架`)
  else if (title) summaryParts.push(`围绕「${title}」展开`)
  if (resources.length) summaryParts.push(`用${resources.map((resource) => resource.name).join('/')} ${resources.length} 种资源形成取舍`)
  if (vocabulary.total >= 6) summaryParts.push(`以 ${vocabulary.total} 条可命名词条统一机制语言`)
  if (frameworkReuse.length) summaryParts.push('优先复用框架既有能力')
  if (phases.length) summaryParts.push('按原文顺序分阶段落地')
  const summary = stated.summary.length
    ? stated.summary.join(' ')
    : (summaryParts.length ? `${summaryParts.join('，')}。` : '')

  const mode = stated.summary.length ? (derivedPillars.length && !stated.pillars.length ? 'mixed' : 'stated') : 'derived'
  const warnings = []
  if (mode !== 'stated') warnings.push('文档没有单列设计理念章节；设计理念由体系、资源与词条结构推断，属于参考性归纳。')
  if (!stated.nonGoals.length) warnings.push('文档没有写明非目标；解析不会替作者补造非目标。')
  if (nonEmpty.length > 400) warnings.push(`文档较长（${nonEmpty.length} 行），仅对结构与词条做归纳。`)

  return {
    format: 'mod-studio/concept-brief',
    version: 1,
    parsedAt: nowIso(),
    title,
    sourcePath: String(options.path ?? ''),
    sourceFormat: String(options.sourceFormat ?? ''),
    philosophy: {
      mode,
      summary,
      pillars,
      principles,
      themes: stated.themes,
      nonGoals: stated.nonGoals,
    },
    coreLoop,
    systems: systems.map((system, index) => ({
      name: system.name,
      line: system.line,
      mechanics: systemMechanics(system, index, systems, definitions),
    })),
    resources,
    vocabulary,
    phases,
    frameworkReuse,
    openQuestions,
    guidance: { ...CONCEPT_GUIDANCE },
    stats: {
      lines: nonEmpty.length,
      definitions: definitions.length,
      systems: systems.length,
      resources: resources.length,
    },
    warnings,
  }
}

/** Render a brief as compact Markdown for the agent, CLI and UI preview. */
export function conceptReferenceMarkdown(brief) {
  if (!brief || typeof brief !== 'object') return ''
  const philosophy = brief.philosophy || {}
  const blocks = []
  blocks.push(`## 概念设计参考（仅参考）：${brief.title || '概念设计'}`)
  blocks.push('> 参考性材料，不是验收标准。实现可以偏离，概念设计会随开发推进修订。')
  if (philosophy.summary) {
    blocks.push(`**设计理念（${philosophy.mode === 'stated' ? '原文陈述' : '由结构推断'}）**：${philosophy.summary}`)
  }
  if ((philosophy.pillars || []).length) {
    blocks.push(['### 体系支柱', ...philosophy.pillars.map((pillar) => `- **${pillar.name || '支柱'}**：${pillar.statement}`)].join('\n'))
  }
  if ((brief.coreLoop || []).length) {
    blocks.push(['### 核心循环', ...brief.coreLoop.map((step, index) => `${index + 1}. ${step}`)].join('\n'))
  }
  if ((brief.resources || []).length) {
    blocks.push(`### 资源层\n${brief.resources.map((resource) => resource.name).join(' / ')}`)
  }
  if ((philosophy.principles || []).length) {
    blocks.push(['### 设计原则', ...philosophy.principles.map((principle) => `- ${principle.statement}`)].join('\n'))
  }
  if ((philosophy.nonGoals || []).length) {
    blocks.push(['### 非目标', ...philosophy.nonGoals.map((goal) => `- ${goal}`)].join('\n'))
  }
  if (brief.vocabulary?.samples?.length) {
    blocks.push([
      `### 机制词条（共 ${brief.vocabulary.total} 条，节选）`,
      ...brief.vocabulary.samples.slice(0, 10).map((entry) => `- ${entry.term}：${entry.definition}`),
    ].join('\n'))
  }
  if ((brief.openQuestions || []).length) {
    blocks.push(['### 待定方向', ...brief.openQuestions.slice(0, 8).map((question) => `- ${question}`)].join('\n'))
  }
  if (brief.sourcePath) blocks.push(`来源：${brief.sourcePath}`)
  return blocks.join('\n\n')
}

export { KIND_LABELS, CARD_TYPES, CARD_RARITIES, RELIC_RARITIES, CARD_TARGETS, parseAmount, cleanPowerName, POWER_ALIASES, titleCase }

// ---------------------------------------------------------------------------
// Mechanism documents
//
// A mechanism design is not a preset list: it describes layers, types, methods
// and pseudocode steps that later have to exist in C#. `parseMechanisms` reads
// such a document without inventing gameplay, and `generateMechanismSkeleton`
// turns one parsed section into compilable placeholders with TODO markers.
// ---------------------------------------------------------------------------

export const MECHANISM_SUBTYPES = Object.freeze({
  system: '系统 / 体系',
  resource: '资源',
  pipeline: '结算管线',
  contract: '接口契约',
  rule: '判定规则',
  flow: '流程 / 状态机',
  type: '类型',
  section: '设计段落',
})

const MECHANISM_TITLE = /(?:机制|体系|系统|资源|结算|通道|接口|流程|状态机|数据流|架构|分层|扩展点|缓存|分类|转换|构造|损毁|维持|法力|器具|伤害)/
const NARRATIVE_TITLE = /^(?:目录|附录|版本记录|风险|待验证|里程碑|验收|阅读指引|前言|概述|摘要|背景|目标|非目标|变更|记录|参考|引用)/
const CS_TYPES = new Set(['void', 'int', 'long', 'short', 'byte', 'sbyte', 'uint', 'ulong', 'ushort', 'float', 'double', 'decimal', 'bool', 'string', 'char', 'object', 'Guid', 'DateTime'])
const CS_STOP = new Set(['if', 'for', 'while', 'switch', 'catch', 'using', 'lock', 'foreach', 'return', 'new', 'throw', 'await', 'yield', 'else', 'do', 'try', 'finally', 'get', 'set', 'init', 'base', 'this', 'var', 'where', 'when'])
const COMMON_TYPES = new Set(['System', 'Godot', 'Task', 'Action', 'Func', 'List', 'Dictionary', 'IEnumerable', 'IReadOnlyList', 'CancellationToken', 'String', 'Int32', 'Boolean', 'Math', 'Console', 'Exception', 'NotImplementedException', 'RitsuLib', 'STS2RitsuLib', 'Sts2', 'STS2', 'Abstract', 'Override', 'Public', 'Private'])

const TYPE_DECL = /^(?:\[[^\]]*\]\s*)?(?:(?:public|private|protected|internal|static|sealed|abstract|partial|readonly|ref|unsafe|file|new)\s+)*(class|interface|struct|record(?:\s+(?:class|struct))?|enum)\s+([A-Za-z_]\w*)/
const METHOD_DECL = /^(?:\[[^\]]*\]\s*)?(?:(?:public|private|protected|internal|static|async|override|virtual|abstract|sealed|extern|unsafe|partial|new|readonly)\s+)*(?!if\b|for\b|while\b|switch\b|catch\b|using\b|lock\b|foreach\b|return\b|new\b|throw\b|await\b|yield\b|else\b|do\b|try\b)([A-Za-z_][\w<>\[\],.? ]*?)\s+([A-Za-z_]\w*)\s*(?:<[^>{};()]*>)?\s*\(([^;{}]*)\)\s*(?:where\s[^;{]*)?(?:=>|\{|;|$)/
const MEMBER_DECL = /^(?:\[[^\]]*\]\s*)?(?:(?:public|private|protected|internal|static|readonly|required|new|virtual|override|sealed|abstract)\s+)+([A-Za-z_][\w<>.\[\],? ]*?)\s+([A-Za-z_]\w*)\s*(=>|\{|=(?!=)|;)/
const EVENT_DECL = /\bevent\s+(?:[A-Za-z_][\w<>.?]*)\s+([A-Za-z_]\w*)/
const PSEUDO_DECL = /^(?:function|func|fn|def|method|procedure|proc)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/i

function mechanismLines(text) {
  return String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((value, index) => ({ text: value, line: index + 1 }))
}

function stripMechanismNumber(value) {
  return normalizeHeading(String(value ?? '')
    .replace(/^\s*\d+(?:\.\d+){0,3}\s*[、.．)]?\s*/, '')
    .replace(/^[一二三四五六七八九十]+\s*[、.．)]\s*/, ''))
}

function mechanismHeadings(lines) {
  const headings = []
  for (let index = 0; index < lines.length; index += 1) {
    const entry = lines[index]
    const text = entry.text.trim()
    if (!text) continue
    const markdown = /^(#{1,6})\s+(.+)$/.exec(text)
    if (markdown) {
      headings.push({ level: markdown[1].length, title: normalizeHeading(markdown[2]), line: entry.line, md: true, number: '' })
      continue
    }
    if (text.includes('|') || /^[>+\-*`]/.test(text)) continue
    const numbered = /^(\d+(?:\.\d+){0,3})\s+(\S.*)$/.exec(text)
    if (!numbered) continue
    const title = text.replace(/^\d+(?:\.\d+){0,3}\s*[、.．)]?\s*/, '')
    if (!title || title.length > 60 || /[。；;]$/.test(title)) continue
    headings.push({ level: numbered[1].split('.').length, title: stripMechanismNumber(title), line: entry.line, md: false, number: numbered[1] })
  }
  return headings
}

function sectionEnd(headings, index, lineCount) {
  const head = headings[index]
  for (let cursor = index + 1; cursor < headings.length; cursor += 1) {
    const next = headings[cursor]
    if (head.md || next.md) {
      if (next.level <= head.level) return next.line - 1
      continue
    }
    if (head.number && next.number.startsWith(`${head.number}.`)) continue
    if (next.level <= head.level) return next.line - 1
  }
  return lineCount
}

function codeFacts(source) {
  const facts = { types: [], methods: [], properties: [], fields: [], events: [], pseudocode: [], dependencies: [], codeLines: 0, controls: 0 }
  const seen = { type: new Set(), method: new Set(), member: new Set(), event: new Set(), pseudo: new Set(), dependency: new Set() }
  const declared = new Set()
  for (const raw of String(source ?? '').split('\n')) {
    const line = raw.trim()
    if (!line || /^(```|~~~)/.test(line)) continue
    const type = TYPE_DECL.exec(line)
    if (type) {
      const kind = type[1].replace(/\s+/g, ' ')
      if (!seen.type.has(type[2])) {
        seen.type.add(type[2])
        facts.types.push({ kind, name: type[2] })
        declared.add(type[2])
      }
      facts.codeLines += 1
      continue
    }
    const pseudo = PSEUDO_DECL.exec(line)
    if (pseudo) {
      facts.codeLines += 1
      if (!seen.pseudo.has(pseudo[1])) {
        seen.pseudo.add(pseudo[1])
        facts.pseudocode.push({ name: pseudo[1], parameters: pseudo[2].trim() })
      }
      continue
    }
    const eventMatch = EVENT_DECL.exec(line)
    if (eventMatch && !seen.event.has(eventMatch[1])) {
      seen.event.add(eventMatch[1])
      facts.events.push(eventMatch[1])
    }
    const method = METHOD_DECL.exec(line)
    if (method) {
      const name = method[2]
      if (!CS_STOP.has(name.toLowerCase()) && method[1].trim() && !seen.method.has(name)) {
        seen.method.add(name)
        facts.methods.push({ name, returnType: method[1].trim().replace(/\s+/g, ' '), parameters: method[3].trim() })
      }
      facts.codeLines += 1
    }
    const member = MEMBER_DECL.exec(line)
    if (member) {
      const name = member[2]
      if (!CS_STOP.has(name.toLowerCase()) && !seen.member.has(name) && !seen.method.has(name) && !seen.event.has(name)) {
        seen.member.add(name)
        const entry = { name, type: member[1].trim().replace(/\s+/g, ' ') }
        if (member[3] === '{' || member[3] === '=>') facts.properties.push(entry)
        else facts.fields.push(entry)
      }
      facts.codeLines += 1
    }
    if (/[{}=>;]/.test(line) || /^(?:\/\/|\/\*)/.test(line)) facts.codeLines += 1
    if (/\b(if|else|for|foreach|while|switch|case)\b/.test(line)) facts.controls += 1
  }
  const codeText = String(source ?? '')
  const localNames = new Set([...declared, ...facts.methods.map((entry) => entry.name), ...facts.properties.map((entry) => entry.name), ...facts.fields.map((entry) => entry.name), ...facts.events, ...facts.pseudocode.map((entry) => entry.name)])
  for (const match of codeText.matchAll(/\b([A-Z][A-Za-z0-9_]{2,})\b/g)) {
    const name = match[1]
    if (localNames.has(name) || COMMON_TYPES.has(name) || seen.dependency.has(name)) continue
    // Pseudocode keywords (FUNCTION/THEN/RETURN) are all caps and never types.
    if (/^[A-Z][A-Z0-9_]+$/.test(name)) continue
    seen.dependency.add(name)
    facts.dependencies.push(name)
  }
  facts.dependencies = facts.dependencies.slice(0, 16)
  return facts
}

function sectionSteps(source) {
  const steps = []
  for (const raw of String(source ?? '').split('\n')) {
    const line = raw.trim()
    if (!line || /^(```|~~~)/.test(line)) continue
    const bullet = /^(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line)
    const text = bullet ? bullet[1].trim() : ''
    if (!text || text.length < 4 || text.length > 200) continue
    if (steps.includes(text)) continue
    steps.push(text)
    if (steps.length >= 12) break
  }
  return steps
}

function mechanismSubtype(title, facts) {
  if (!facts.types.length && !facts.methods.length) {
    if (/(?:资源|法力|能量|货币)/.test(title)) return 'resource'
    if (/(?:结算|伤害|乘区|管线)/.test(title)) return 'pipeline'
    if (/(?:分类|判定|规则|缓存)/.test(title)) return 'rule'
    if (/(?:流程|状态机|转换|构造|损毁|维持)/.test(title)) return 'flow'
    if (/(?:接口|契约)/.test(title)) return 'contract'
    if (/(?:系统|体系|分层|架构|模块|数据流)/.test(title)) return 'system'
    return 'section'
  }
  if (facts.types.some((entry) => entry.kind === 'interface')) return 'contract'
  if (/(?:资源|法力|能量|货币)/.test(title)) return 'resource'
  if (/(?:结算|伤害|乘区|管线)/.test(title)) return 'pipeline'
  if (/(?:流程|状态机|转换)/.test(title)) return 'flow'
  if (facts.types.length > 1 || /(?:系统|体系|分层|架构|模块)/.test(title)) return 'system'
  return 'type'
}

function mechanismSummary(title, source) {
  const lines = String(source ?? '').split('\n').slice(1)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || /^(?:```|~~~|\|)/.test(line) || /^[\s{}()[\];,]+$/.test(line)) continue
    if (/^#{1,6}\s/.test(line) || /^\d+(?:\.\d+){0,3}\s+\S/.test(line)) continue
    if (/^(?:\/\/|\/\*|\*)/.test(line)) continue
    if (TYPE_DECL.test(line) || METHOD_DECL.test(line) || MEMBER_DECL.test(line)) continue
    if (line.length < 6) continue
    return line.replace(/^[-*+>]\s*/, '').slice(0, 160)
  }
  return title
}

function mechanismExcerpt(lines, startLine, endLine) {
  const body = lines.slice(startLine - 1, endLine).map((entry) => entry.text)
  while (body.length && !body[body.length - 1].trim()) body.pop()
  while (body.length && !body[0].trim()) body.shift()
  const text = body.join('\n')
  return text.length > 8000 ? `${text.slice(0, 8000)}\n…（以下省略）` : text
}

function topLevelTypeBlocks(lines) {
  const blocks = []
  let depth = 0
  let start = -1
  let name = ''
  let kind = ''
  for (let index = 0; index < lines.length; index += 1) {
    const text = lines[index].text
    const trimmed = text.trim()
    const declaration = depth === 0 && TYPE_DECL.exec(trimmed)
    if (start < 0 && declaration) {
      start = index
      name = declaration[2]
      kind = declaration[1]
    }
    const opened = (text.match(/\{/g) || []).length
    const closed = (text.match(/\}/g) || []).length
    depth = Math.max(0, depth + opened - closed)
    if (start >= 0 && (depth === 0 && closed > 0 || trimmed.endsWith(';') && depth === 0) && index > start) {
      blocks.push({ start, end: index, name, kind })
      start = -1
      name = ''
      kind = ''
    }
  }
  return blocks
}

function buildMechanism(facts, { title, line, endLine, excerpt, subtype, source, index }) {
  const primary = facts.types.find((entry) => entry.kind !== 'interface' && entry.kind !== 'enum') || facts.types.find((entry) => entry.kind !== 'interface') || facts.types[0]
  const name = primary?.name || title || `代码段 ${index + 1}`
  const className = /^[A-Za-z_]\w*$/.test(primary?.name || '') ? primary.name : csIdentifier(title || name, `Mechanism${index + 1}`)
  const summary = mechanismSummary(title, source)
  const warnings = []
  if (!facts.types.length && !facts.methods.length && !facts.pseudocode.length) warnings.push('这一段只有叙述，没有可参考的类型、方法或伪代码；生成的骨架只能是空壳。')
  if (excerpt.length >= 8000) warnings.push('这一段较长，只保留了前 8000 个字符作为原文摘录。')
  return {
    id: `mech-${index + 1}-${line}`,
    name,
    className,
    title: title || name,
    subtype,
    line,
    endLine,
    summary,
    excerpt,
    symbols: {
      types: facts.types,
      methods: facts.methods,
      properties: facts.properties,
      fields: facts.fields,
      events: facts.events,
      pseudocode: facts.pseudocode,
      dependencies: facts.dependencies,
      controls: facts.controls,
    },
    resources: [...new Set([...(facts.properties || []), ...(facts.fields || [])]
      .filter((entry) => /(?:mana|energy|resource|health|hp|weapon|slot|charge|法力|能量|资源|生命|器具)/i.test(`${entry.name} ${entry.type}`))
      .map((entry) => entry.name))].slice(0, 12),
    events: [...new Set(facts.events)].slice(0, 16),
    steps: sectionSteps(source),
    warnings,
  }
}

/**
 * Parse a mechanism design (Markdown, numbered Word-style text, C#/pseudocode)
 * into section-level mechanism candidates. Pure: no file system access.
 *
 * @param {string} text
 * @param {{path?: string, title?: string}} [options]
 */
export function parseMechanisms(text, options = {}) {
  const lines = mechanismLines(text)
  const headings = mechanismHeadings(lines)
  const outline = headings.slice(0, 240).map((head) => ({ level: head.level, title: head.title, line: head.line }))
  const mechanisms = []
  const warnings = []
  const seen = new Set()
  const names = new Set()
  const add = (candidate) => {
    if (seen.has(`${candidate.name}@${candidate.line}`)) return
    // One mechanism name per document; a repeated name would make the saved
    // design items ambiguous, so the section title (or line) disambiguates it.
    if (names.has(candidate.name)) {
      candidate.name = names.has(candidate.title) ? `${candidate.name} · 第 ${candidate.line} 行` : candidate.title
      if (names.has(candidate.name)) candidate.name = `${candidate.name} · 第 ${candidate.line} 行`
    }
    seen.add(`${candidate.name}@${candidate.line}`)
    names.add(candidate.name)
    mechanisms.push(candidate)
  }
  const strongTitle = (value) => MECHANISM_TITLE.test(value)
  for (let index = 0; index < headings.length && mechanisms.length < 40; index += 1) {
    const head = headings[index]
    const end = sectionEnd(headings, index, lines.length)
    if (end <= head.line + 1) continue
    // A parent section repeats the code of its children; the deepest section is
    // the mechanism unit, so only leaf sections become candidates.
    if (headings.some((other, cursor) => cursor > index && other.line > head.line && other.line < end)) continue
    const excerpt = mechanismExcerpt(lines, head.line, end)
    if (!excerpt) continue
    const facts = codeFacts(excerpt)
    const codeish = facts.types.length + facts.methods.length + facts.pseudocode.length > 0
    if (!codeish && !(strongTitle(head.title) && excerpt.length > 80)) continue
    if (NARRATIVE_TITLE.test(head.title) && !facts.types.length) continue
    const subtype = mechanismSubtype(head.title, facts)
    add(buildMechanism(facts, { title: head.title, line: head.line, endLine: end, excerpt, subtype, source: excerpt, index: mechanisms.length }))
  }
  // A pure C#/pseudocode document has no design headings; each top-level type is
  // the mechanism unit.
  if (!mechanisms.length) {
    for (const block of topLevelTypeBlocks(lines)) {
      if (mechanisms.length >= 40) break
      const excerpt = mechanismExcerpt(lines, block.start + 1, block.end + 1)
      const facts = codeFacts(excerpt)
      add(buildMechanism(facts, {
        title: block.name, line: block.start + 1, endLine: block.end + 1,
        excerpt, subtype: mechanismSubtype(block.name, facts), source: excerpt, index: mechanisms.length,
      }))
    }
  }
  if (!mechanisms.length) {
    const facts = codeFacts(text)
    if (facts.types.length || facts.pseudocode.length) {
      const title = String(options.title ?? '').trim() || '全文'
      add(buildMechanism(facts, { title, line: 1, endLine: lines.length, excerpt: mechanismExcerpt(lines, 1, lines.length), subtype: mechanismSubtype(title, facts), source: text, index: 0 }))
    }
  }
  if (!mechanisms.length) warnings.push('没有识别到机制段落：请用编号标题或 Markdown 标题分段，并在段落里写类、接口、方法、字段或伪代码步骤。')
  const stats = {
    lines: lines.filter((entry) => entry.text.trim()).length,
    sections: headings.length,
    mechanisms: mechanisms.length,
    types: mechanisms.reduce((sum, entry) => sum + entry.symbols.types.length, 0),
    methods: mechanisms.reduce((sum, entry) => sum + entry.symbols.methods.length, 0),
    codeBlocks: mechanisms.filter((entry) => entry.symbols.types.length || entry.symbols.methods.length).length,
  }
  if (mechanisms.length && !stats.codeBlocks) warnings.push('文档主要是叙述，没有类型或方法声明；骨架只能生成占位类。')
  return {
    format: 'mod-studio/mechanism-candidates',
    version: 1,
    parsedAt: nowIso(),
    title: String(options.title ?? '').trim() || '机制设计',
    sourcePath: String(options.path ?? ''),
    outline,
    mechanisms,
    stats,
    warnings,
  }
}

function csIdentifier(value, fallback = 'Mechanism') {
  const ascii = String(value ?? '').replace(/[^A-Za-z0-9]+/g, ' ').trim()
  const pascal = ascii
    ? ascii.split(/\s+/).map((part) => part[0].toUpperCase() + part.slice(1)).join('')
    : ''
  const candidate = pascal || fallback
  return /^[A-Za-z_]/.test(candidate) ? candidate : `M${candidate}`
}

const reservedCs = new Set(('abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while record file required scoped var dynamic nint nuint __arglist __makeref __reftype __refvalue').split(' '))
const validCsName = name => typeof name === 'string' && /^[A-Za-z_]\w{0,79}$/.test(name) && !reservedCs.has(name)
const validNamespace = name => typeof name === 'string' && name.length <= 160 && name.split('.').every(validCsName)
const mechanismNames = new Map([['附属法力UI','ManaBar'],['法力UI','ManaBar'],['持器UI','EquipmentPanel'],['法力','Mana'],['持器','Equipment']])

// Shared by project listing, local previews and both implementation channels.
const internalPathPart = /^(?:bin|obj|node_modules|build|dist|packages|artifacts|cache|vendor)(?:\.|$)/i
const privatePathPart = /(?:^|[._-])(?:client[_-]?secret|secrets?|credentials?|auth|tokens?|api[_-]?keys?|private[_-]?keys?|passwords?|keystore)(?:[._-]|$)/i
export const readableProjectPart = name => !!name && !/^[. ]|[. ]$|[\\:*?"<>|\x00-\x1f]/.test(name) &&
  !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name) && !internalPathPart.test(name) && !privatePathPart.test(name)
export function checkedImplementationFile(file) {
  if (typeof file === 'string' && /^Scripts\/(?:.*\/)?(?:Pools\/|Characters\/.*Pool\.cs$)/i.test(file))
    throw Error('池文件受角色与卡池管理，请在对应页面本地修改。')
  if (typeof file !== 'string' || !file.startsWith('Scripts/') || !file.endsWith('.cs') || file.length > 400 ||
      !file.split('/').every(readableProjectPart)) throw Error('只允许处理当前 Mod 中可读的普通 C# 文件。')
  return file
}

export const normalizeProjectPath = value => typeof value === 'string' ? value.replaceAll('\\','/').replace(/^\.\//,'') : ''
export const projectPathKey = value => normalizeProjectPath(value).toLowerCase()
export function implementationPathIndex(files) {
  const paths = new Map()
  for (const entry of files || []) {
    const path = normalizeProjectPath(typeof entry === 'string' ? entry : entry?.path)
    const key = projectPathKey(path)
    if (key) paths.set(key, paths.has(key) && paths.get(key) !== path ? null : path)
  }
  return paths
}
export function resolveImplementationPath(files, value) {
  const index = files instanceof Map ? files : implementationPathIndex(files)
  return index.get(projectPathKey(value)) || null
}

export function sourceOrigin(relative, text, manifest, digest) {
  if (!manifest) return '待确认'
  if (Object.hasOwn(manifest.files || {}, relative)) return manifest.files[relative] === digest ? '生成' : '手写'
  if (Object.hasOwn(manifest.standalone || {}, relative)) {
    const record = manifest.standalone[relative]
    if (record?.version !== 1 || !['mechanism','pool','enum'].includes(record.source)) return '待确认'
    return record.hash === digest ? '生成' : '手写'
  }
  if (Object.hasOwn(manifest.released || {}, relative)) return '手写'
  return relative.startsWith('Scripts/ModStudio/Generated/') ||
    /^\uFEFF?\/\/ <auto-generated by (?:StS2 Creation Studio|Mod Studio)/.test(text) ? '旧版生成' : '手写'
}

export const implementationPaths = item => (item.files || []).filter(f => /\.(?:cs|gd)$/i.test(f))
export const canCreateMechanism = item => item.kind === 'mechanism' && !['词条','器具','keyword','equipment','美术','art'].includes(item.subtype) && !implementationPaths(item).length

export function mechanismTarget(item, project = {}, files = [], directory = 'Scripts/Mechanisms') {
  const declarations = (files || []).filter(f => f.path.slice(0, f.path.lastIndexOf('/')) === directory)
    .flatMap(f => f.declarations || [])
  const spaces = new Set(declarations.map(d => d.namespace))
  const namespace = [spaces.size === 1 && [...spaces][0], project.namespace, project.modId].find(validNamespace) || 'ModStudio.Mechanisms'
  const name = String(item.name || '').replace(/\s+/g, '')
  const declared = item.symbols?.types?.find(t => t.kind === 'class')?.name ||
    /(?:^|\s)class\s+([A-Za-z_]\w*)\b/.exec(item.excerpt || '')?.[1]
  const suggested = [declared, item.className, item.englishName, mechanismNames.get(name), item.name]
    .find(x => validCsName(x) && readableProjectPart(x+'.cs') && !/^(?:Mechanism\d*|UI)$/.test(x))
  let hash = 2166136261
  for (const c of String(item.id || name)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  return {className: suggested || 'Mechanism' + (hash >>> 0).toString(36).toUpperCase(), namespace, directory}
}

export function checkMechanismTarget({className, namespace, directory}) {
  if (!validCsName(className)) throw Error('机制类名必须是有效 C# 标识符，不能用关键字。')
  if (!validNamespace(namespace)) throw Error('命名空间无效，请检查每段标识符和 C# 关键字。')
  if (typeof directory !== 'string' || directory.length > 160) throw Error('目标目录无效。')
  return checkedImplementationFile(directory + '/' + className + '.cs')
}

function csReturnType(value, known) {
  const raw = String(value ?? '').replace(/[?\s]+/g, '').trim()
  if (!raw) return 'void'
  if (CS_TYPES.has(raw)) return raw
  if (known.has(raw)) return raw
  const task = /^(?:Task|ValueTask)(?:<(.+)>)?$/.exec(raw)
  if (task) {
    if (!task[1]) return 'Task'
    const inner = task[1]
    if (CS_TYPES.has(inner)) return raw
    if (known.has(inner)) return raw
    return 'Task'
  }
  return 'void'
}

function csParameter(value, known) {
  const cleaned = String(value ?? '').replace(/\s*=[^,]*$/, '').trim()
  const match = /^([A-Za-z_][\w<>.\[\],?]*)\s+([A-Za-z_]\w*)$/.exec(cleaned)
  if (!match || !validCsName(match[2])) return null
  const type = CS_TYPES.has(match[1]) && match[1] !== 'void' ? match[1] : known.has(match[1]) ? match[1] : 'object?'
  return `${type} ${match[2]}`
}

/**
 * Generate a compilable C# skeleton for one parsed mechanism.
 *
 * The skeleton never guesses gameplay: unknown types become `object?`, and every
 * method body throws until the author implements it.
 *
 * @param {object} mechanism parsed mechanism entry
 * @param {{namespace?: string, className?: string}} [options]
 */
export function generateMechanismSkeleton(mechanism, options = {}) {
  const namespace = String(options.namespace ?? 'ModStudio.Mechanisms').trim()
  if (!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(namespace)) throw new Error('命名空间无效：请填写 A.B.C 形式的 C# 命名空间。')
  const symbols = mechanism?.symbols || mechanism || {}
  const types = Array.isArray(symbols.types) ? symbols.types : []
  const methods = Array.isArray(symbols.methods) ? symbols.methods : []
  const events = Array.isArray(symbols.events) ? symbols.events : []
  const properties = Array.isArray(symbols.properties) ? symbols.properties : []
  const fields = Array.isArray(symbols.fields) ? symbols.fields : []
  const steps = Array.isArray(mechanism?.steps) ? mechanism.steps : []
  const warnings = []
  const declared = types.find((entry) => entry.kind !== 'interface' && entry.kind !== 'enum') || types[0]
  const className = options.className ?? mechanismTarget(mechanism || {}).className
  checkMechanismTarget({className, namespace, directory:'Scripts/Mechanisms'})
  if (mechanism?.docTitle) warnings.push(mechanism.docTitle + ' · 第 ' + (mechanism.line || 1) + ' 行')
  const members = []
  const used = new Set([className])
  const known = new Set(types.map((entry) => entry.name).filter(validCsName))
  if (properties.length || fields.length) {
    warnings.push('请核对下列字段与属性的类型。')
    for (const entry of [...fields, ...properties].slice(0, 20)) {
      const type = String(entry?.type || '').trim() || 'object?'
      const name = String(entry?.name || '').trim()
      if (!name) continue
      warnings.push(`${type} ${name}`)
    }
    members.push('')
  }
  for (const event of events) {
    const name = csIdentifier(event, 'Changed')
    if (!/^[A-Za-z_]\w*$/.test(name) || used.has(name)) continue
    used.add(name)
    members.push(`    public event Action? ${name};`)
    members.push('')
  }
  for (const method of methods) {
    const raw = String(method?.name || '').trim()
    if (!raw || CS_STOP.has(raw.toLowerCase())) continue
    const name = csIdentifier(raw, 'Step')
    if (used.has(name)) continue
    used.add(name)
    const returnType = csReturnType(method?.returnType, known)
    const parameters = String(method?.parameters || '').split(',').map((entry) => csParameter(entry, known)).filter(Boolean).slice(0, 4)
    const original = [String(method?.returnType || '').trim(), `${raw}(${String(method?.parameters || '').trim()})`].filter(Boolean).join(' ')
    if (original) warnings.push(`待实现 ${original}`)
    members.push(`    public ${returnType} ${name}(${parameters.join(', ')})`)
    members.push('    {')
    members.push('        throw new NotImplementedException();')
    members.push('    }')
    members.push('')
  }
  if (!events.length && !methods.length) {
    warnings.push('设计里没有可用的方法或事件，骨架只有类占位。请补写方法签名或伪代码步骤。')
    members.push('')
  }
  warnings.push(...steps.slice(0, 10).map(step => '待实现步骤 · ' + step))
  if (symbols.dependencies?.length) warnings.push('依赖 · ' + symbols.dependencies.slice(0, 10).join('、'))
  const lines = [
    '#nullable enable',
    'using System;',
    'using System.Threading.Tasks;',
    '',
    `namespace ${namespace};`,
    '',
    `public sealed class ${className}`,
    '{',
    ...members,
    '}',
    '',
  ]
  return { className, namespace, content: lines.join('\n'), warnings }
}

// ---------------------------------------------------------------------------
// Logical-structure design documents
//
// A "logical structure" document describes layers, components, interfaces and
// the calls between them instead of the preset-level content a concept brief
// covers. The parser is deterministic and reports only what the text states; the
// code-structure graphs use the result as context for AI generation.
// ---------------------------------------------------------------------------

const LOGIC_FIELD_WORDS = new Set([
  ...GENERIC_HEADINGS, '职责', '依赖', '接口', '状态', '输入', '输出', '触发', '数据', '层', '分层', '模块', '组件', '服务', '实现', '调用', '方向', '来源', '目标', '事件', '资源', '名称', '类型',
  '概述', '背景', '示例', '注意', '版本', '作者', '目的', '原则', '约束', '问题', '原因', '结果', '步骤', '功能', '描述', '作用', '用途', '负责', '核心职责', '主要职责', '所属层', '层级', '关系', '设计说明', '事件流',
  '接口定义', '契约', '实现接口', '对外接口', '依赖项', '依赖关系', '调用关系', '调用流程', '调用链', '调用方', '被调用方', '流程', '数据流', '数据与存储', '存储', '持久化', '存档', '数据库', '缓存',
  '组件列表', '组件清单', '核心组件', '模块列表', '模块清单', '核心模块', '逻辑结构', '逻辑结构设计', 'components', 'modules', 'interfaces', 'layers', 'architecture', 'summary',
])
const LOGIC_COMPONENT = /^(?:组件|模块|服务|类名?|控制器)\s*(?:[：:—-]|\s)\s*(.+)$/
const LOGIC_SUFFIX = /(?:组件|模块|服务|系统|管理器|控制器|处理器|调度器|监听器|适配器|面板|视图|模型|仓库|引擎|中心|状态机|总线|客户端|服务端)$/
const LOGIC_BULLET = /^(?:[-*+•]\s+|\d+[.)．）、]\s*|[（(][一二三四五六七八九十\d]+[）)]\s*)(.+)$/
const LOGIC_ARROW = /(?:→|⇒|--?>|=>|—>)/
const LOGIC_CALL = /^(\S+?)\s*(调用|依赖|使用|发布|订阅|写入|读取|触发|通知)\s*(\S+)$/

function logicText(value) {
  return String(value ?? '').replace(/[`*]/g, '').replace(/__(.+?)__/g, '$1').trim()
}

function logicLayerOfTitle(title) {
  const clean = stripMechanismNumber(logicText(title)).replace(/[（(].*?[）)]/g, '').trim()
  if (/^(?:所属层|分层|架构分层|整体分层|结构分层|模块分层|组件分层)$/.test(clean)) return ''
  return /^[\u4e00-\u9fa5A-Za-z0-9_·]{1,12}层$/.test(clean) ? clean : ''
}

function logicReadableName(value) {
  const name = logicText(value).replace(/[（(].*?[）)]/g, '').trim()
  if (!name || name.length > 48 || LOGIC_FIELD_WORDS.has(name.toLowerCase())) return ''
  if (!/^[\u3400-\u9fffA-Za-z_][\u3400-\u9fff\w·]*(?:[.-][\u3400-\u9fff\w]+)*$/.test(name)) return ''
  return name
}

function logicDeclaration(text, { layer, list, bullet, hasFields }) {
  const explicit = LOGIC_COMPONENT.exec(text)
  const [, raw, role] = /^([^：:]+?)(?:\s*(?:[：:—]|\s-\s)\s*(.*))?$/.exec(explicit?.[1] || text) || []
  const name = logicReadableName(raw)
  if (!name || logicLayerOfTitle(name) || (!role && LOGIC_CALL.test(name) && !explicit)) return null
  const assigned = /[（(]([^()（）]+层)[）)]/.exec(raw)?.[1]
  // A short title alone is not evidence that a narrative section is a component.
  const identifier = /^[A-Z][\w.]*$/.test(name) || LOGIC_SUFFIX.test(name)
  const compact = role && (layer || bullet) && !LOGIC_ARROW.test(role) && !LOGIC_CALL.test(role)
  if (!explicit && !assigned && !list && !hasFields && !identifier && !compact) return null
  if (bullet && !role && !explicit && !assigned && !list && !layer && !hasFields) return null
  return { name, layer: logicLayerOfTitle(assigned) || layer, role }
}

function logicCells(text) {
  return text.replace(/^\||\|$/g, '').replace(/\\\|/g, '\u0000').split('|').map(cell => logicText(cell.replace(/\u0000/g, '|')))
}

function logicColumns(cells) {
  const column = pattern => cells.findIndex(cell => pattern.test(cell))
  return {
    name: column(/^(?:(?:组件|模块|服务|类)(?:名|名称)?|名称|component|module|name)$/i),
    role: column(/^(?:(?:主要|核心)?职责|说明|作用|功能|描述|用途|role|description)$/i),
    layer: column(/^(?:层|层级|分层|所属层级?|layer)$/i),
    contract: column(/^(?:接口|契约|实现接口|interfaces?)$/i),
    dependency: column(/^(?:依赖|依赖项|依赖组件|dependencies)$/i),
    from: column(/^(?:来源|源|起点|调用方|上游|from)$/i),
    to: column(/^(?:目标|终点|被调用方|下游|to)$/i),
    label: column(/^(?:关系|动作|调用方式|类型|label)$/i),
  }
}

function logicFlowKind(verb) {
  if (!verb) return 'flow'
  if (/发布|订阅|触发|通知|事件/.test(verb)) return 'event'
  if (/写入|读取|数据/.test(verb)) return 'data'
  return /依赖/.test(verb) ? 'depend' : 'call'
}

function logicRelations(text, addFlow, components) {
  for (const clause of text.split(/[：:，,。；;！？]/)) {
    const value = clause.trim().replace(/\.$/, '')
    const chain = value.split(LOGIC_ARROW)
    if (chain.length > 1) {
      for (let i = 1; i < chain.length; i++) addFlow(chain[i - 1], chain[i], '')
      continue
    }
    const call = LOGIC_CALL.exec(value)
    if (!call) continue
    const [, from, verb, to] = call
    // Do not turn e.g. “负责读取当前状态” into two named nodes.
    if (/\s/.test(value) || /^[A-Za-z_][\w.]*$/.test(from) || LOGIC_SUFFIX.test(from) || components.has(from)) {
      addFlow(from, to, verb)
    }
  }
}

// Prefer the longest declared name at each position. Chinese prose needs no
// surrounding spaces, but Card must not match inside CardPanel or MyCard.
function logicDependencies(components) {
  const byInitial = new Map()
  for (const name of components.keys()) {
    if (!byInitial.has(name[0])) byInitial.set(name[0], [])
    byInitial.get(name[0]).push(name)
  }
  for (const group of byInitial.values()) group.sort((a, b) => b.length - a.length)
  for (const component of components.values()) {
    const { role } = component
    const dependencies = new Set(component.dependencies)
    for (let i = 0; i < role.length; i++) {
      if (i && /\w/.test(role[i - 1]) && /\w/.test(role[i])) continue
      const match = byInitial.get(role[i])?.find(name => role.startsWith(name, i)
        && !(/\w$/.test(name) && /\w/.test(role[i + name.length] || '')))
      if (!match) continue
      dependencies.add(match)
      i += match.length - 1
    }
    dependencies.delete(component.name)
    component.dependencies = [...dependencies].slice(0, 12)
  }
}

/**
 * Parse a logical-structure design document into layers, components,
 * interfaces, data flows and stores. Pure: the UI, Host and tests share it.
 *
 * @param {string} text
 * @param {{path?: string, title?: string, sourceFormat?: string}} [options]
 */
export function parseLogicDesign(text, options = {}) {
  const lines = mechanismLines(text)
  const headings = new Map(mechanismHeadings(lines).map(head => [head.line, head]))
  const outline = []
  const components = new Map()
  const layers = []
  const flows = []
  const flowKeys = new Set()
  const interfaces = []
  const stores = []
  const warnings = []
  const addLayer = (name, purpose = '') => {
    if (!name) return
    const existing = layers.find(entry => entry.name === name)
    if (existing) existing.purpose ||= purpose.slice(0, 240)
    else layers.push({ id: `layer-${layers.length + 1}`, name, purpose: purpose.slice(0, 240) })
  }
  const addComponent = ({ name, layer, role, kind, line }) => {
    const clean = logicReadableName(name)
    if (!clean) return
    addLayer(layer)
    const existing = components.get(clean)
    if (existing) {
      if (!existing.role && role) existing.role = role.slice(0, 240)
      if (!existing.layer && layer) existing.layer = layer
      if (kind) existing.kind = kind
      return existing
    }
    components.set(clean, {
      name: clean,
      layer: layer || '',
      role: String(role || '').slice(0, 240),
      kind: kind || 'component',
      line: line || 0,
      dependencies: [],
      interfaces: [],
      states: [],
    })
    return components.get(clean)
  }
  const addFlow = (from, to, label = '') => {
    const source = logicReadableName(from)
    const target = logicReadableName(to)
    if (!source || !target || source === target) return
    const key = `${source}\u0000${target}\u0000${label}`
    if (flowKeys.has(key)) return
    flowKeys.add(key)
    flows.push({ from: source, to: target, label: label.slice(0, 80), kind: logicFlowKind(label) })
  }
  const addNames = (value, target, contract = false) => {
    for (const raw of (value || '').split(/[,，、/；;\s]+/)) {
      const name = logicReadableName(raw)
      if (!name || /^(?:无|暂无|待定|没有|none)$/i.test(name)) continue
      if (contract && !/^[A-Za-z_][\w.]*$|(?:接口|契约)$/.test(name)) continue
      if (!target.includes(name)) target.push(name)
    }
  }
  const addContracts = (value, component) => {
    addNames(value, interfaces, true)
    if (component) addNames(value, component.interfaces, true)
  }

  // Scan each source line once, inheriting the nearest layer rather than
  // parsing overlapping parent/child excerpts (which also truncate at 8 KB).
  let firstParagraph = ''
  let fence = ''
  let diagram = false
  let columns = null
  let item = null
  for (const { text: raw, line } of lines) {
    const trimmed = raw.trim()
    if (!trimmed) { columns = null; continue }
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)
    if (marker) {
      if (!fence) {
        fence = marker[1]
        diagram = /^(?:mermaid|text|plaintext)?$/i.test(trimmed.slice(fence.length).trim())
      } else if (marker[1].startsWith(fence)) fence = ''
      columns = null
      continue
    }
    const section = outline.at(-1) || {}
    const type = TYPE_DECL.exec(trimmed)
    if (type) {
      const kind = type[1].startsWith('record') ? 'record' : type[1] === 'struct' ? 'class' : type[1]
      addComponent({ name: type[2], kind, layer: section.layer, line })
      if (kind === 'interface') addContracts(type[2])
      continue
    }
    if (fence) {
      if (diagram && LOGIC_ARROW.test(trimmed)) logicRelations(trimmed, addFlow, components)
      continue
    }

    const heading = headings.get(line)
    const bullet = LOGIC_BULLET.exec(trimmed)
    const body = logicText(heading ? stripMechanismNumber(heading.title).replace(/^[（(][一二三四五六七八九十\d]+[）)]\s*/, '') : bullet?.[1] || trimmed)
    if (!body.includes('|')) columns = null
    if (!heading && !bullet && body.includes('|')) {
      const cells = logicCells(body)
      if (cells.every(cell => /^:?-{2,}:?$/.test(cell))) continue
      if (!columns) {
        const header = logicColumns(cells)
        const divider = logicCells(lines[line]?.text.trim() || '').every(cell => /^:?-{2,}:?$/.test(cell))
        if (divider || header.name >= 0 || (header.from >= 0 && header.to >= 0)) {
          columns = header
          continue
        }
        // Keep compact, headerless | component | role | layer | rows.
        if (!/^\|.*\|$/.test(body) || cells.length < 2 || !(section.list || section.layer || /^[A-Z]/.test(cells[0]) || LOGIC_SUFFIX.test(cells[0]) || logicLayerOfTitle(cells[2]))) continue
        columns = { name: 0, role: 1, layer: 2 }
      }
      if (columns.from >= 0 && columns.to >= 0) {
        addFlow(cells[columns.from], cells[columns.to], cells[columns.label])
      } else if (columns.name >= 0 && (columns.role >= 0 || columns.layer >= 0 || columns.contract >= 0 || columns.dependency >= 0)) {
        const component = addComponent({ name: cells[columns.name], role: cells[columns.role], layer: logicLayerOfTitle(cells[columns.layer]) || section.layer, line })
        if (component) {
          addContracts(cells[columns.contract], component)
          addNames(cells[columns.dependency], component.dependencies)
        }
      }
      continue
    }

    const [, key, value = ''] = /^([^：:]+?)\s*[：:]\s*(.*)$/.exec(body) || []
    let next = line
    if (heading || bullet) while (next < lines.length && !lines[next].text.trim()) next++
    const hasFields = /^(?:[-+]\s+)?(?:职责|主要职责|核心职责|依赖|实现接口|所属层)\s*[：:]/.test(logicText(lines[next]?.text))
    if (heading) {
      item = null
      while (outline.length && outline.at(-1).level >= heading.level) outline.pop()
      const parent = outline.at(-1) || {}
      const assigned = logicLayerOfTitle(key || body)
      const layer = assigned || parent.layer
      if (assigned) addLayer(assigned, value)
      const list = /^(?:核心)?(?:组件|模块|服务)(?:清单|列表|一览)?$/.test(body)
      const documentTitle = heading.level === 1 && headings.size > 1 && line === headings.keys().next().value && !hasFields && !LOGIC_COMPONENT.test(body)
      const declaration = !assigned && !list && !documentTitle && logicDeclaration(body, { layer, list: parent.list, hasFields })
      const component = declaration && addComponent({ ...declaration, line })
      outline.push({ level: heading.level, layer, component, list })
      continue
    }

    const indent = raw.length - raw.trimStart().length
    if (item && indent <= item.indent) item = null
    const owner = item?.component || section.component
    if (/^(?:接口|契约|对外接口|实现接口)$/.test(key)) {
      addContracts(value.replace(/。$/, ''), owner)
    } else if (/^(?:存储|持久化|存档|数据库|缓存)$/.test(key)) {
      const name = value.slice(0, 120)
      if (name && !stores.some(entry => entry.name === name)) stores.push({ name, purpose: '' })
    } else if (owner && /^(?:主要职责|核心职责|职责|说明|描述|功能)$/.test(key)) {
      owner.role = value.slice(0, 240)
    } else if (owner && /^(?:依赖|依赖项)$/.test(key)) {
      addNames(value, owner.dependencies)
    } else if (owner && key === '所属层' && logicLayerOfTitle(value)) {
      owner.layer = logicLayerOfTitle(value)
      addLayer(owner.layer)
    } else if (bullet && logicLayerOfTitle(key)) {
      addLayer(logicLayerOfTitle(key), value)
    } else if (bullet || LOGIC_COMPONENT.test(body)) {
      const declaration = logicDeclaration(body, { layer: section.layer, list: section.list, bullet, hasFields })
      if (declaration) item = { indent, component: addComponent({ ...declaration, line }) }
    } else if (!key && !LOGIC_ARROW.test(body) && !LOGIC_CALL.test(body)) {
      if (!firstParagraph && body.length >= 8) firstParagraph = body
      if (owner && !owner.role) owner.role = body.slice(0, 240)
    }
    logicRelations(body, addFlow, components)
  }

  for (const name of [...components.keys()]) {
    if (/^I[A-Z][A-Za-z0-9_]*$/.test(name) && !interfaces.includes(name)) interfaces.push(name)
  }
  if (!layers.length) layers.push({ id: 'layer-1', name: '逻辑结构', purpose: '' })
  for (const component of components.values()) {
    if (!component.layer || !layers.some((entry) => entry.name === component.layer)) component.layer = layers[0].name
  }
  logicDependencies(components)
  const known = components.size > 0
  for (const flow of flows) {
    if (!components.has(flow.from) && !components.has(flow.to)) flow.external = true
  }
  if (!known) warnings.push('没有识别到组件：请用标题/列表写清分层与模块，或贴入 class/interface 声明。')
  if (!flows.length) warnings.push('没有识别到组件之间的调用或数据流；AI 生成网络时会再结合代码推断。')
  return {
    format: 'mod-studio/logic-brief',
    version: 1,
    parserRevision: 2,
    parsedAt: nowIso(),
    title: String(options.title ?? '').trim() || '逻辑结构设计',
    sourcePath: String(options.path ?? ''),
    sourceFormat: String(options.sourceFormat ?? ''),
    summary: String(firstParagraph || '').slice(0, 240),
    layers,
    components: [...components.values()],
    interfaces: interfaces.slice(0, 80),
    flows: flows.slice(0, 240),
    stores: stores.slice(0, 40),
    warnings,
    stats: {
      lines: lines.filter((entry) => entry.text.trim()).length,
      layers: layers.length,
      components: components.size,
      flows: flows.length,
      interfaces: interfaces.length,
    },
  }
}

/** Render a logic brief as compact Markdown for AI prompts and previews. */
export function logicReferenceMarkdown(brief) {
  if (!brief || typeof brief !== 'object') return ''
  const blocks = []
  blocks.push(`## 逻辑结构设计参考：${brief.title || '逻辑结构设计'}`)
  if (brief.summary) blocks.push(brief.summary)
  if ((brief.layers || []).length) blocks.push(`### 分层\n${brief.layers.map((layer) => `- ${layer.name}${layer.purpose ? `：${layer.purpose}` : ''}`).join('\n')}`)
  if ((brief.components || []).length) {
    blocks.push(['### 组件', ...brief.components.slice(0, 60).map((component) => {
      const deps = component.dependencies?.length ? `；依赖：${component.dependencies.join('、')}` : ''
      return `- ${component.name}（${component.layer || '未分层'}，${component.kind || 'component'}）${component.role ? `：${component.role}` : ''}${deps}`
    })].join('\n'))
  }
  if ((brief.interfaces || []).length) blocks.push(`### 接口\n${brief.interfaces.map((name) => `- ${name}`).join('\n')}`)
  if ((brief.stores || []).length) blocks.push(`### 数据与存储\n${brief.stores.map((store) => `- ${store.name}`).join('\n')}`)
  if ((brief.flows || []).length) {
    blocks.push(['### 调用与数据流', ...brief.flows.slice(0, 80).map((flow) => `- ${flow.from} → ${flow.to}${flow.label ? `（${flow.label}）` : ''}`)].join('\n'))
  }
  if ((brief.warnings || []).length) blocks.push(`### 解析提示\n${brief.warnings.map((warning) => `- ${warning}`).join('\n')}`)
  return blocks.join('\n\n')
}

