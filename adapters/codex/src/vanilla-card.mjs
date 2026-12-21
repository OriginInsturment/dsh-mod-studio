// These helpers are inserted into both pinned engines, so localized source cards
// and unsaved drafts use the same keyword identity, ordering and punctuation.
function studioKeywordGroups(card, upgraded, index, lookup) {
  // CardModel.GetDescriptionForPile inserts each beforeDescription entry at
  // index zero. afterDescription is appended in CardKeywordOrder order.
  const before = ['Unplayable', 'Innate', 'Retain', 'Sly', 'Ethereal']
  const after = ['Exhaust', 'Eternal']
  const identity = ref => String(ref).replace(/^CardKeyword\./, '')
  const removed = new Set((card?.upgradeKeywordsRemoved || []).map(identity))
  const added = upgraded ? card?.upgradeKeywordsAdded || [] : []
  const refs = [...(card?.keywords || []).filter(ref => !upgraded || !removed.has(identity(ref))), ...added]
  const seen = new Set()
  const prefix = [], suffix = []
  for (const ref of refs) {
    const key = identity(ref)
    if (seen.has(key)) continue
    seen.add(key)
    const meta = lookup(ref, index)
    if (!meta.label) continue
    const position = before.includes(key) ? 'before' : after.includes(key) ? 'after' : meta.position
    const rank = (position === 'after' ? after : before).indexOf(key)
    const change = added.includes(ref) ? 'up' : !upgraded && removed.has(key) ? 'down' : null
    const group = position === 'after' ? suffix : prefix
    group.push({...meta, position, change, rank: rank === -1 ? Infinity : rank})
  }
  // Stable sort keeps custom keywords in the author's order within each group.
  for (const group of [prefix, suffix]) group.sort((a, b) => a.rank - b.rank)
  return {prefix, suffix, items:[...prefix, ...suffix]}
}

function studioKeywordBody(text, groups) {
  // Only a standalone keyword is redundant. A sentence containing 消耗 is an effect.
  const plain = value => String(value).replace(/\[[^\]]*\]/g, '').trim().replace(/[.。]$/, '')
  const labels = new Set(groups.items.map(item => plain(item.label)))
  let customDepth = 0
  return String(text || '').split('\n').filter(line => {
    let custom = customDepth > 0
    for (const tag of line.matchAll(/\[(?:color=#[0-9a-f]{6}|\/color)\]/gi)) {
      if (tag[0][1] === '/') customDepth = Math.max(0, customDepth - 1)
      else { custom = true; customDepth++ }
    }
    return custom || !labels.has(plain(line))
  }).join('\n')
}

function studioKeywordLine(items, rich, preview) {
  return items.map(item => {
    const label = item.label.replace(/\[\/?color(?:=[^\]]*)?\]/gi, '').replace(/[.。]$/, '')
    if (!rich) return label + '。'
    const tag = preview && item.change === 'up' ? 'diffup' : 'gold'
    return '[' + tag + ']' + label + '[/' + tag + ']。'
  }).join('\n')
}

function appendCardKeywords(text, item, upgraded, rich, keywordMap) {
  const groups = studioKeywordGroups(item, upgraded, keywordMap, keywordMeta)
  return [studioKeywordLine(groups.prefix, rich), studioKeywordBody(text, groups), studioKeywordLine(groups.suffix, rich)]
    .filter(Boolean).join('\n')
}

function cardKeywordGroups(card, upgraded, index) {
  return studioKeywordGroups(card, upgraded, index, keywordMetaFor)
}

// Never pass arbitrary tag values to style or HTML. The hex capture is the
// only inline color. Explicit colors override automatic variable/diff colors.
function RichText({text,terms}) {
  const source = String(text || '').replace(/\[img\]\s*([^\[]*?)\s*\[\/img\]/gi, (_, path) => '⟦IMG:' + path.trim() + '⟧')
  const tokens = /⟦IMG:([^⟧]+)⟧|\[(\/?)([a-z_]+)(?:[=:]([^\]]*))?\]/gi
  const output = [], stack = []
  let start = 0
  function flush(end) {
    if (end <= start) return
    let value = source.slice(start, end)
    if(stack.some(entry=>entry.tag==='i'))value=h('i',{key:output.length},value)
    if(stack.some(entry=>entry.tag==='b'))value=h('b',{key:output.length},value)
    const hex = stack.findLast(entry => entry.hex)?.hex
    const color = stack.some(entry => entry.tag === 'green') ? 'green'
      : stack.some(entry => entry.tag === 'diffup') ? 'diffup' : stack.findLast(entry=>entry.tag!=='b'&&entry.tag!=='i')?.tag
    const term=terms?.[source.slice(0,start).split('\n').length-1]
    const key=term&&term.rank!==Infinity&&(color==='gold'||color==='diffup')?term.name:undefined
    if (hex) output.push(h('span', {key:output.length, className:'ms2-rt-custom', style:{color:hex}}, value))
    else if (color) output.push(h('span', {key:output.length, 'data-vr-key':key,className:'ms2-rt-' + color}, value))
    else output.push(value)
  }
  for (const token of source.matchAll(tokens)) {
    flush(token.index)
    start = token.index + token[0].length
    if (token[1]) {
      output.push(h('img', {key:output.length, className:'ms2-rt-img', src:assetUrl(token[1].trim()),
        alt:'', onError:event => { event.currentTarget.style.display = 'none' }}))
      continue
    }
    const tag = token[3].toLowerCase()
    if (token[2]) {
      const at = stack.findLastIndex(entry => entry.tag === tag)
      if (at >= 0) stack.splice(at, 1)
    } else if (/^\[color=#[0-9a-f]{6}\]$/i.test(token[0])) {
      stack.push({tag, hex:token[4]})
    } else if (!token[4] && /^(gold|blue|red|purple|green|cyan|orange|aqua|pink|diffup|diffdown|b|i)$/.test(tag)) {
      stack.push({tag})
    }
  }
  flush(source.length)
  return h('span', {className:'ms2-rich'}, output)
}

// Both engines share this whitelist prefix in their rich-text cleanup.
function keepHexTags(source) {
  const anchor = String.raw`\[(?!\/?(?:gold|blue|red|purple|green|`
  if (source.split(anchor).length !== 2) throw Error('Unsupported card rich text filter')
  return source.replace(anchor, String.raw`\[(?!(?:color=#[0-9a-f]{6}|\/color|\/?[bi])\])(?!\/?(?:gold|blue|red|purple|green|`)
}

const helpers = [studioKeywordGroups, studioKeywordBody, studioKeywordLine].join('\n')
function swap(input, from, to, code) {
  const start = input.indexOf(from)
  const end = input.indexOf(to, start)
  if (start < 0 || end < 0 || start !== input.lastIndexOf(from)) throw Error('Unsupported keyword anchor: ' + from)
  return input.slice(0,start) + code + '\n' + input.slice(end)
}

export function transformVanillaKeywords(source) {
  const formatted=source.replace('return paintValue(formatPlainNumber(value))',String.raw`return /^(?:inverse)?diff\(\)$/i.test(modifier) ? formatPlainNumber(value) : paintValue(formatPlainNumber(value))`)
  const out = swap(keepHexTags(formatted), 'function appendCardKeywords(', 'function resolvedKeywords(', helpers + '\n' + appendCardKeywords)
  return swap(out, 'function resolvedKeywords(', 'function decorateEntry(', [
    'function resolvedKeywords(item, upgraded, keywordMap) {',
    '  return studioKeywordGroups(item, upgraded, keywordMap, keywordMeta).items.map(({rank,change,...meta}) => meta)',
    '}'
  ].join('\n'))
}

export function transformVanillaCard(source, replaceOne) {
  const rich = swap(keepHexTags(source), 'function RichText(', 'function rarityLabel(', String(RichText))
  let body = swap(rich, 'function cardKeywordGroups(', 'function richAtoms(', [
    helpers, cardKeywordGroups, 'function stripKeywordLines(text, groups) { return studioKeywordBody(text, groups) }'
  ].join('\n'))
  body = swap(body, '      const baseRich = richCardText(card, false)\n      const upgradedRich = richCardText(card, true)\n      const diff = useMemo(() => diffRichText(baseRich, upgradedRich), [baseRich, upgradedRich])\n      const body = rich', '      const descriptionRef = useRef(null)', [
    "      const baseGroups = useMemo(() => cardKeywordGroups(card, false, keywordIndex), [card, keywordIndex])",
    "      const upgradedGroups = useMemo(() => cardKeywordGroups(card, true, keywordIndex), [card, keywordIndex])",
    "      const groups = upgraded ? upgradedGroups : baseGroups",
    "      const baseRich = studioKeywordBody(richCardText(card, false), baseGroups)",
    "      const upgradedRich = studioKeywordBody(richCardText(card, true), upgradedGroups)",
    "      const diff = useMemo(() => diffRichText(baseRich, upgradedRich), [baseRich, upgradedRich])",
    "      const body = rich !== undefined ? studioKeywordBody(rich, groups) : upgraded ? diff.upgraded : baseRich",
    "      const bodyPlain = body.replace(/\\[[^\\]]*\\]/g, '').replace(/⟦IMG:[^⟧]*⟧/g, '◆')",
    "      const prefix = studioKeywordLine(groups.prefix, true, true)",
    "      const suffix = studioKeywordLine(groups.suffix, true, true)"
  ].join('\n'))
  for (const [anchor, replacement] of [
    ["body ? h(RichText, { text: body }) : t('card.descriptionHint')","body ? h(RichText, { text: body }) : (prefix || suffix ? null : t('card.descriptionHint'))"],
    ['h(RichText, { text: prefix })','h(RichText, { text: prefix, terms:groups.prefix })'],
    ['h(RichText, { text: suffix })','h(RichText, { text: suffix, terms:groups.suffix })'],
    ['return paint(value)',String.raw`return /^(?:inverse)?diff\(\)$/i.test(modifier) ? String(value) : paint(value)`],
    ['both groups are sorted alphabetically.', 'built-in keywords follow the game order.'],
    ['同类按英文名首字母排序。', '原版关键词按游戏顺序显示，自定义关键词按添加顺序显示。'],
    ["after: { color: 'red', title: '后序'", "after: { color: 'gold', title: '后序'"],
    [String.raw`/\[\/?[a-z_]+(?::[^\]]*)?\]/g, ''`, String.raw`/\[\/?[a-z_]+(?:[=:][^\]]*)?\]/gi, ''`],
    [String.raw`/^\[\/?[a-z_]+(?::[^\]]*)?\]$/i`, String.raw`/^\[\/?[a-z_]+(?:[=:][^\]]*)?\]$/i`],
    ["'data-rarity': card.rarity || 'Common' },\n        h('div', { className: 'ms2-gameArt' }",
     "'data-rarity': card.rarity || 'Common', 'data-upgraded': upgraded || undefined, 'data-cost-upgraded': upgraded && cost !== cardDisplayCost(card, false) || undefined },\n        h('div', { className: 'ms2-gameArt' }"]
  ]) body = replaceOne(body, anchor, replacement, 'vanilla card: '+anchor)
  return body
}
