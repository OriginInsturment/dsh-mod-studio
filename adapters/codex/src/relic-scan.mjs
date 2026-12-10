// Inserted into the pinned upstream scanner, never into the relic generator.
function studioRelicFields(raw){
  // Asset properties need quoted paths, but text in paths must never match
  // method declarations. Preserve simple dynamic-variable keys in the code.
  const strings=/"{3}[\s\S]*?"{3}|@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g
  const paths=raw.replace(strings,token=>token.startsWith('/')?' ':token)
  const block=raw.replace(strings,(token,index)=>{
    if(!token.startsWith('"'))return ' '
    const prefix=raw.slice(Math.max(0,index-100),index)
    return /\b(?:DynamicVar\s*\(|DynamicVars\s*\[)\s*$/.test(prefix)?token:' '
  })
  const rarity=/\bRelicRarity\s+Rarity\s*(?:=>\s*|\{\s*get\s*(?:=>\s*|\{\s*return\s+))(?:global::)?(?:\w+\.)*RelicRarity\s*\.\s*(\w+)\s*;/.exec(block)?.[1]??null
  const mapping={
    AfterObtained:'pickup', AfterRemoved:'removed',
    BeforeCombatStart:'combat-start', AfterCombatStart:'combat-start',
    AfterCombatVictory:'combat-victory', AfterCombatEnd:'combat-end',
    AfterPlayerTurnStart:'turn-start', AfterSideTurnStart:'turn-start',
    BeforeTurnEnd:'turn-end', AfterTurnEnd:'turn-end', AfterSideTurnEnd:'turn-end', AfterPlayerTurnEnd:'turn-end',
    AfterCardPlayed:'card-played', AfterCardDrawn:'card-drawn',
    AfterDamageReceived:'damage-taken', AfterDamageGiven:'damage-dealt'
  }
  const hooks=new Set()
  for(const match of block.matchAll(/\boverride\s+(?:(?:async|sealed)\s+)*[\w.:]+(?:<[^;{}()]+>)?\s+((?:After|Before|Modify|Should|On)[A-Z]\w*)\s*\(/g)){
    hooks.add(match[1])
  }
  const timings=[...new Set([...hooks].map(name=>mapping[name]).filter(Boolean))]
  const timing=timings.length>1?'multiple':timings[0]??null
  return {block,paths,rarity,hooks:[...hooks],timings,timing}
}

export function transformRelics(source){
  const replace=(before,after)=>{
    if(source.split(before).length!==2)throw Error('Unsupported relic scanner anchor: '+before)
    source=source.replace(before,()=>after)
  }
  replace("  if (/RegisterRelic\\b|ModRelicTemplate|CustomRelicModel/.test(attrs)",
    "  if (/(?:^|\\.)RelicModel$/.test(item.base) || /RegisterRelic\\b|ModRelicTemplate|CustomRelicModel/.test(attrs)")
  replace(`function parseRelicFields(block, item, project) {  const modId = project.modId || 'Mod'
  const rarity = /RelicRarity\\.([A-Za-z]+)/.exec(block)?.[1] ?? null`,
    studioRelicFields.toString()+`\n\nfunction parseRelicFields(raw, item, project) {
  const modId = project.modId || 'Mod'
  const {block,paths,rarity,hooks,timings,timing}=studioRelicFields(raw)`)
  replace(String.raw`  let timing = /AfterObtained\s*\(/.test(block) ? 'pickup' : /AfterCombatVictory\s*\(/.test(block) ? 'combat-victory' : /AfterPlayerTurnStart\s*\(/.test(block) ? 'turn-start' : 'turn-start'`,'')
  replace('    timing,\n    icon: readPathProperty(', '    timing, timings, hooks,\n    icon: readPathProperty(')
  for(const name of ['PackedIconPath', 'PackedIconOutlinePath', 'BigIconPath']){
    replace(`readPathProperty(block, ['${name}'`,`readPathProperty(paths, ['${name}'`)
  }
  // relicSpec supplies defaults for generation. Do not use those as evidence
  // of an observed trigger, or associate effects with unrelated overrides.
  const fallback='function fallbackRelicText(item) {\n  const spec = relicSpec(item)'
  replace(fallback,fallback.replace('Text(item)', 'Text(item, draft = false)')+`
  const expected = spec.effect === 'heal' ? 'combat-victory'
    : ['gold','maxhp'].includes(spec.effect) ? 'pickup' : 'turn-start'
  if (!draft && item.timing !== expected) return ''
  const hook = {'turn-start':'AfterPlayerTurnStart','combat-victory':'AfterCombatVictory',pickup:'AfterObtained'}[expected]
  if (!draft && Array.isArray(item.hooks) && (item.hooks.length !== 1 || item.hooks[0] !== hook)) return ''`)
  replace("if (spec.effect === 'heal') return '战斗结束后，回复[blue]{Heal}","if (spec.effect === 'heal') return '战斗胜利后，回复[blue]{Heal}")
  replace("if (category === 'relics') return fallbackRelicText(item)", "if (category === 'relics') return fallbackRelicText(item,true)")
  return withRelicTiming(source,'function fallbackRelicText(', 'function fallbackPotionText(', 'spec')
}

// The UI and the generator must describe the selected hook, independent of effect.
export function withRelicTiming(source,start,end,model){
  const a=source.indexOf(start),b=source.indexOf(end,a)
  if(a<0||b<=a)throw Error('Unsupported relic description boundary')
  const body=source.slice(a,b)
  const prefix="  const timingText = {'turn-start':'每回合开始时','pickup':'拾取时','combat-victory':'战斗胜利后'}["+model+".timing] || ''"
  const mapped=body.replace(/(['`])(?:每回合开始时|战斗结束后|战斗胜利后|拾取时)，/g,(_,quote)=>"timingText + "+quote+"，")
  const anchor=model==='spec'?'const spec = relicSpec(item)':'function generateRelicDescription(relic) {'
  if(!body.includes(anchor)||body===mapped)throw Error('Missing relic description text')
  return source.slice(0,a)+mapped.replace(anchor,anchor+'\n'+prefix+"\n  if (!timingText) return ''")+source.slice(b)
}
