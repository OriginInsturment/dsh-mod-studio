import {identifier} from './review-fields.mjs'
import {libraryNameIssue} from './copy-guard.mjs'
import {englishClassName,isLegacyClass} from './english-name.mjs'

const pools=['cardPool','relicPool','potionPool']

// reviewWarnings is shared across the panel. Index only the class name, never
// the full per-tab form. Dropping the panel drops its reservations too.
const byPanel=new WeakMap()
export function rememberPendingClass(ctx,id,working){
  const panel=ctx.reviewWarnings
  if(!(ctx.classSuggestions??ctx.desktopAI)||!panel)return
  if(!byPanel.has(panel))byPanel.set(panel,new Map())
  const key=JSON.stringify([ctx.state.root,ctx.tab,id])
  const className=working?.patch.className
  if(className)byPanel.get(panel).set(key,{root:ctx.state.root,className})
  else byPanel.get(panel).delete(key)
}

function inventory(ctx,edits,buffers){
  const {project,scan}=ctx.state
  const names=[]
  function add(className){
    if(typeof className==='string'&&className.trim())names.push({className:className.trim()})
  }
  function include(value){
    add(value?.className)
    if(ctx.tab==='character')add(value?.starterFor)
    for(const key of pools)add(value?.[key])
  }
  for(const group of [ctx.drafts,project]){
    include(group);include(group.character)
    for(const list of Object.values(group))if(Array.isArray(list))list.forEach(include)
  }
  for(const item of scan.items){
    include(item)
    add(item?.file?.match?.(/(?:^|[\\/])(\w+)\.cs$/i)?.[1])
  }
  for(const record of buffers)include(record.value)
  for(const working of edits.values())include(working.patch)
  for(const item of byPanel.get(ctx.reviewWarnings)?.values()||[])if(item.root===ctx.state.root)include(item)
  return names
}

function classAllocator(ctx,buffers,edits=new Map()){
  if(!(ctx.classSuggestions??ctx.desktopAI)||!ctx.state.project||!ctx.drafts||
     !Array.isArray(ctx.state.scan?.items)||ctx.edits?.loaded===false||ctx.isCurrentProject?.()===false)return
  const {uniqueClassName,derivedPools}=ctx.contentTools||{}
  const character=ctx.tab==='character'&&ctx.state.project.library!=='base'
  if(!uniqueClassName||character&&!derivedPools)return
  // Only names with the same letters and digits can share a localization
  // key. Narrow down candidates before running the standard library guard.
  const taken=new Set(),buckets=new Map()
  const key=name=>name.replace(/[^a-z0-9]/gi,'').toLowerCase()
  function reserve(className){
    if(typeof className!=='string'||!className.trim())return
    const k=key(className)
    if(!buckets.has(k))buckets.set(k,[])
    buckets.get(k).push({className})
    taken.add(className.toLowerCase())
  }
  for(const item of inventory(ctx,edits,buffers))reserve(item.className)
  function suggest(id,name,english){
    const kind=ctx.tab,base=englishClassName(kind,name,english)
    if(!identifier(base))return
    // uniqueClassName compares exact spellings. Reserve case-insensitively,
    // then check the generator's localization rules and derived pool names.
    const lower=base.toLowerCase()
    const limit=taken.size
    for(let tries=0;tries<=limit;tries++){
      const free=taken.has(lower)?uniqueClassName(lower,Array.from(taken,className=>({className}))):lower
      const className=base+free.slice(lower.length)
      if(!identifier(className)||className.toLowerCase()!==free||taken.has(free))break
      const extra=character?Object.values(derivedPools(className)):[]
      const similar=buckets.get(key(className))
      if(extra.some(name=>taken.has(name.toLowerCase()))||
         similar&&libraryNameIssue(kind,{className,uid:id},{[kind]:similar},{},[])){
        taken.add(free)
        continue
      }
      reserve(className)
      extra.forEach(reserve)
      return className
    }
  }
  return {suggest,reserve,taken}
}

// One instance per new form. Manual input, even clearing the field, wins
// for the rest of that session. Never infer authorship on resume or edit.
export function newPresetNamer(mode){
  let automatic=['new','copy','import'].includes(mode)
  return (ctx,before,next)=>{
    if(next.className!==before.className)automatic=false
    if(!automatic||next.title===before.title||!next.title?.trim())return next
    const buffers=(ctx.edits?.list?.()||[]).filter(r=>r.value?.uid!==next.uid)
    const className=classAllocator(ctx,buffers)?.suggest(next.uid,next.title)
    return className?{...next,className}:next
  }
}

export function suggestPendingClassNames(ctx,entries,edits){
  const names=new Map(),buffers=ctx.edits?.list?.()||[]
  const allocator=classAllocator(ctx,buffers,edits)
  if(!allocator)return names
  const counts=new Map(),legacy=new Set()
  for(const {id,kind,name,values,preset,item} of entries){
    counts.set(id,(counts.get(id)||0)+1)
    const old=values.className
    if(old&&isLegacyClass(kind,old,name)&&!allocator.taken.has(old.toLowerCase())&&
       (!preset?.className||preset.className===old)&&!item?.className&&!item?.candidate?.fields?.className)legacy.add(id)
  }
  for(const {values,preset} of entries){
    for(const data of [values,preset]){
      allocator.reserve(data?.className)
      for(const key of pools)allocator.reserve(data?.[key])
    }
  }
  for(const entry of entries){
    const {id,kind,revision,values,preset}=entry,working=edits.get(id)
    if(kind!==ctx.tab||counts.get(id)!==1||preset?.uid&&preset.uid!==id||
       (values.className||preset?.className)&&!legacy.has(id)||
       working&&(working.revision!==revision||Object.hasOwn(working.patch,'className'))||
       buffers.some(record=>record.value?.uid===id))continue
    const className=allocator.suggest(id,entry.name,entry.item?.englishName)
    if(className)names.set(id,className)
  }
  return names
}

// Recheck immediately before accepting. Never silently substitute a different
// suggestion or overlay a stale edit if the inventory has changed.
export function fillClassSuggestions(ctx,entries,visible,edits,shown,cache){
  if(ctx.busy)return 0
  const fresh=suggestPendingClassNames(ctx,entries,edits)
  const targets=new Set(visible)
  let count=0
  for(const entry of entries){
    if(!targets.has(entry))continue
    const {id,name,revision}=entry
    const className=shown.get(id)
    if(!className||className!==fresh.get(id))continue
    cache(id,{name,revision,patch:{...edits.get(id)?.patch,className}})
    count++
  }
  return count
}
