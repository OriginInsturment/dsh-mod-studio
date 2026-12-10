export const SHELL_NAV_GROUPS = [
  { label: 'nav.workspace', items: [['overview','dashboard'],['design','docs'],['code','code'],['verify','checkCircle'],['analysis','wand']] },
  { label: 'nav.content', items: [['character','user'],['cards','cards'],['powers','power'],['relics','relic'],['potions','potion'],['events','event'],['enchantments','enchant'],['ancients','star'],['monsters','user'],['orbs','zap']] },
  { label: 'nav.mechanics', items: [['tips','scroll']] },
  { label: 'nav.reference', items: [['source','folder'],['knowledge','book']] },
  { label: 'nav.project', items: [['git','code'],['release','upload'],['settings','gauge']] },
]
export function overviewCounts(state,drafts,design) {
  return SHELL_NAV_GROUPS[1].items.map(([kind])=>{
    if(design?.[kind])return {kind,total:design[kind].preset,...design[kind]}
    const field = kind === 'character' ? 'characters' : kind
    const code=state?.project?.[field]||[],presets=[...(drafts?.[field]||[])]
    if(field==='characters'&&drafts?.character){
      const i=presets.findIndex(x=>x.uid&&x.uid===drafts.character.uid||x.className&&x.className===drafts.character.className)
      if(i>=0)presets[i]=drafts.character
      else presets.push(drafts.character)
    }
    const names=new Set(presets.map(x=>x.className).filter(Boolean))
    const total=presets.length+code.filter(x=>!names.has(x.className)).length
    return {kind,code:code.length,preset:presets.length,total}
  })
}
export function pendingItems(summary) {
  const items = []
  if (summary?.conflicts?.length) items.push({tone:'bad',key:'conflict',count:summary.conflicts.length})
  if (summary?.unwritten > 0) items.push({tone:'warn',key:'unwritten',count:summary.unwritten})
  for (const lang of Object.keys(summary?.missingLocalization || {}).sort()) {
    const count = summary.missingLocalization[lang]
    if (count > 0) items.push({tone:'warn',key:'localization',lang,count})
  }
  return items
}
export const fileKey = file => String(file || '').replaceAll('\\','/').replace(/^\.\//,'')
export function libraryImpact(state) {
  const files = list => new Set(list.map(fileKey).filter(f=>/\.cs$/i.test(f)))
  const generated = files(state.manifest?.files || [])
  const handwritten = files((state.scan?.items || []).map(x=>x.file))
  for (const file of generated) handwritten.delete(file)
  return {generated:generated.size,handwritten:handwritten.size}
}

export function startingCount(entries, fallback) {
  return entries?.length ? entries.reduce((total,item)=>total + (item.count ?? 1),0) : fallback?.length ?? 0
}
