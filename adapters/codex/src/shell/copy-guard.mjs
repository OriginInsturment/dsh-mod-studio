// Keep this in sync with the generator's snakeUpper: the localization key
// and the Windows source filename have different equivalence rules.
const localizationId=name=>String(name??'').replace(/([a-z0-9])([A-Z])/g,'$1_$2')
  .replace(/[^A-Za-z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase()
export function libraryNameIssue(tab,value,drafts,project,others){
  const list=drafts[tab]||[],old=list.find(x=>x.uid===value.uid)
  const name=value.className.toUpperCase(),key=localizationId(value.className)
  const sameFile=x=>x.className?.toUpperCase()===name
  const sameTable=[...list.filter(x=>x.uid!==value.uid),
    ...(project[tab]||[]).filter(x=>old?.className!==value.className||x.className!==value.className)]
  if(others.some(sameFile)||sameTable.some(sameFile))return '该类名已存在，请更换。'
  if(!key||sameTable.some(x=>localizationId(x.className)===key))return '类名生成的本地化键为空或与同类条目重复，请更换。'
  return ''
}

// The legacy event form normalizes on every keystroke and strips effects.
// Join by stable ID, never by array position: the same turn may reorder pages.
function uniqueMatch(items,original){
  const matches=(items||[]).filter(x=>original.uid?x.uid===original.uid:original.id&&x.id===original.id)
  return matches.length===1?matches[0]:null
}
export function keepEventEffects(original,normalized){
  const carry=new Map()
  for(const page of original.stages||[]){
    const stage=uniqueMatch(normalized.stages,page)
    for(const option of page.options||[]){
      if(!option.effects?.length)continue
      const next=stage&&uniqueMatch(stage.options,option)
      if(!next||carry.has(next))return {preset:null,issue:'无法唯一对应原选项效果，请核对页面和选项标识。'}
      carry.set(next,structuredClone(option.effects))
    }
  }
  if(!carry.size)return {preset:normalized,issue:''}
  const stages=normalized.stages.map(s=>({...s,options:(s.options||[]).map(o=>carry.has(o)?{...o,effects:carry.get(o)}:o)}))
  return {preset:{...normalized,stages},issue:''}
}
