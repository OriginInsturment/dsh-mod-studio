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
    candidates.push({
      id: `${kind}-${index}-${line}`,
      kind,
      name: cleanName,
      className,
      line,
      evidence: evidence || [],
      confidence: Number(confidence.toFixed(2)),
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

export { KIND_LABELS, CARD_TYPES, CARD_RARITIES, RELIC_RARITIES, CARD_TARGETS, parseAmount, cleanPowerName, POWER_ALIASES, titleCase }
