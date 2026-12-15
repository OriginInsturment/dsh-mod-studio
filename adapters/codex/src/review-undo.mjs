import {randomUUID} from 'node:crypto'
import {hash,stale} from './review-store.mjs'
import {dependencyIndex,dependencyNames} from './rule-dependencies.mjs'
import {rulesForItem} from './rule-evidence.mjs'

const buckets=['characters','cards','relics','powers','potions','events','enchantments']
const clone=x=>structuredClone(x)
const key=(group,value)=>group==='bindings'?value.designId:group==='processed'?JSON.stringify([value.batchId,value.id]):
  group==='links'?JSON.stringify([value.batchId,value.from,value.key,value.id]):value.uid||value.id
const groupList=(ctx,group)=>group==='items'?ctx.workspace.items:group.startsWith('drafts.')?ctx.drafts[group.slice(7)]||[]:ctx.ledger[group]||[]
const groups=['items','bindings','pending','processed','links',...buckets.map(b=>'drafts.'+b)]
const originalBatch=(report,result)=>result.origin?.batchId||report.batchId
const equal=(a,b)=>hash(a)===hash(b)

// Store only resources changed by this import. Every before/after pair is
// private, durable, and bound to the original result, never supplied by UI.
export function rememberReviewUndo(current,change){
  const report=change.next.history[0]
  const results=report.results.filter(r=>r.action!=='skip'&&r.action!=='failed')
  if(!results.length)return change
  const after={drafts:change.drafts,workspace:change.design,ledger:change.next}
  const records=results.map(result=>({undoId:randomUUID(),batchId:report.batchId,itemId:result.id,designId:result.designId,
    uid:result.uid,kind:result.kind,name:result.name,originalBatch:originalBatch(report,result),
    createdAt:report.createdAt,modId:current.project.modId,changes:[]}))
  for(const group of groups){
    const beforeRows=groupList(current,group),afterRows=groupList(after,group)
    const beforeMap=new Map(beforeRows.map(v=>[key(group,v),v])),afterMap=new Map(afterRows.map(v=>[key(group,v),v]))
    const ids=new Set([...beforeMap.keys(),...afterMap.keys()])
    for(const id of ids){
      const before=beforeMap.get(id)??null,after=afterMap.get(id)??null
      if(equal(before,after))continue
      const row=after||before
      let owners=records.filter(r=>group.startsWith('drafts.')?r.uid===row.uid:
        group==='items'||group==='bindings'?r.designId===(row.designId||row.id):
        group==='pending'?r.uid===row.id:group==='processed'?r.itemId===row.id&&r.originalBatch===row.batchId:
        r.designId===row.from||r.itemId===row.id)
      // A newly imported target can resolve a link on an earlier design.
      // Only the targets that actually resolved this source own that edit.
      if(!owners.length&&group==='items'&&before&&after){
        const resolved=current.ledger.links.filter(l=>l.batchId===report.batchId&&l.from===id&&
          !change.next.links.some(next=>key('links',next)===key('links',l)))
        owners=records.filter(r=>resolved.some(l=>l.id===r.itemId))
      }
      if(!owners.length)owners=records
      const peers=owners.map(r=>r.undoId)
      for(const owner of owners)owner.changes.push({group,id,before:clone(before),after:clone(after),peers})
    }
  }
  for(const record of records){
    const prior=change.uid&&change.next.undo?.findLast(r=>!r.revertedAt&&r.itemId===record.itemId&&r.uid===change.uid&&r.designId===record.designId)
    if(prior&&validate(prior,current.project.modId)){
      // Completing a pending entry belongs to its original import, including
      // single-document projections of a combined recognition.
      report.batchId=prior.batchId
      for(const c of record.changes){
        const previous=prior.changes.find(x=>x.group===c.group&&x.id===c.id)
        if(previous){
          if(!equal(previous.after,c.before))prior.edited=true
          previous.after=c.after
        }else prior.changes.push({...c,peers:[prior.undoId]})
      }
      const {signature,...body}=prior
      prior.signature=hash(body)
      results.find(r=>r.id===record.itemId).undoId=prior.undoId
    }else{
      if(change.uid)continue
      record.signature=hash(record)
      results.find(r=>r.id===record.itemId).undoId=record.undoId
    }
  }
  if(!change.uid)change.next.undo=[...(change.next.undo||[]),...records]
  return change
}

function validate(record,modId){
  const {signature,...body}=record
  return record.modId===modId&&Array.isArray(record.changes)&&record.changes.length&&signature===hash(body)&&
    record.changes.every(c=>groups.includes(c.group)&&Array.isArray(c.peers)&&c.peers.includes(record.undoId)&&
      [c.before,c.after].every(v=>v===null||key(c.group,v)===c.id))
}
function reason(record,ctx,selected){
  if(!validate(record,ctx.project.modId))return '旧记录没有完整撤回快照，无法安全恢复导入前的值。'
  if(record.edited)return '此项另存过手动修改，已保留现值。'
  if(record.changes.some(c=>c.peers.some(id=>!selected.has(id))))return '此项与同次导入的其他条目共同关联，请一起撤回。'
  if(record.uid&&buckets.flatMap(k=>ctx.drafts[k]||[]).filter(x=>x.uid===record.uid).length+
    ctx.ledger.pending.filter(x=>x.id===record.uid).length>1)return '预设编号重复，无法确认唯一目标。'
  if(ctx.buffers.some(b=>record.uid&&(b.value?.uid===record.uid||b.uid===record.uid)||b.value?.designId===record.designId))return '条目有未保存修改稿，请先核对并保存。'
  const className=ctx.ledger.bindings.find(b=>b.designId===record.designId)?.className
  if(record.uid&&ctx.drafts.character?.uid===record.uid)return '角色预设正在使用，请先切换角色。'
  if(ctx.scan.items.some(i=>i.className&&className&&i.className.toLowerCase()===className.toLowerCase()))
    return '条目已有关联代码，请先核对代码与预设，撤回不会删除代码。'
  return ''
}
// Check retained references against the entire projected selection. ID references
// and names occupy separate namespaces, even if a name happens to equal an ID.
function keptReferences(workspace,items){
  const docs=new Map((workspace.docs||[]).map(doc=>[doc.id,doc]))
  const byId=new Map(items.map(item=>[item.id,item]))
  const before=new Map(workspace.items.map(item=>[item.id,item]))
  const ids=new Map(),missing=new Map()
  function remember(map,key,item){
    if(!map.has(key))map.set(key,new Set())
    map.get(key).add(item.name||item.id)
  }
  const list=value=>Array.isArray(value)?value:[]
  const named=items.map(item=>{
    const recipients=list(item.details?.appliesTo).filter(id=>id!=='all')
    for(const refs of [item.mechanisms,item.rules,item.details?.mechanismIds,recipients])
      for(const ref of list(refs))if(!byId.has(ref))remember(ids,ref,item)
    const {id,name,alias,aliases}=item
    const rules=item.behaviors===undefined?rulesForItem(docs.get(item.docId),item):list(item.behaviors)
    const targets=list(item.insights).filter(i=>i?.kind==='relation'&&i.target).map(i=>i.target)
    return {id,name,alias,aliases,dependencies:[...list(item.dependencies),...targets,...rules.flatMap(rule=>list(rule?.dependencies))]}
  })
  for(const {id,name} of dependencyIndex(named).unresolved)remember(missing,name,byId.get(id))
  return id=>{
    const affected=new Set(ids.get(id))
    const oldNames=dependencyNames(before.get(id)),newNames=dependencyNames(byId.get(id))
    // Losing a name or restoring a conflicting alias may both break a reference.
    for(const name of oldNames.symmetricDifference(newNames))
      for(const user of missing.get(name)||[])affected.add(user)
    return [...affected]
  }
}

// Reverse in transaction order. A later import can resolve a link on an
// earlier item. Validate that intermediate state before reversing the next row.
function projectUndo(ctx,records,rows){
  const byId=new Map(rows.map(row=>[row.undoId,row]))
  const block=(r,reason)=>Object.assign(byId.get(r.undoId),{eligible:false,reason})
  let target
  for(;;){
    target={workspace:{items:clone(ctx.workspace.items)},drafts:clone(ctx.drafts),
      ledger:Object.fromEntries(['bindings','processed','pending','links'].map(k=>[k,clone(ctx.ledger[k])]))}
    const active=records.filter(r=>byId.get(r.undoId)?.eligible)
    const chosen=new Set(active.map(r=>r.undoId)),seen=new Set()
    for(const r of active.toReversed()){
      for(const c of r.changes){
        if(c.peers.some(id=>!chosen.has(id))){block(r,'存在关联条目，请一起撤回。');break}
        const marker=JSON.stringify([c.group,c.id,c.peers])
        if(seen.has(marker))continue
        const list=groupList(target,c.group)
        const matches=list.filter(v=>key(c.group,v)===c.id)
        if(matches.length>1){block(r,'目标编号重复，请先核对。');break}
        if(!equal(matches[0]??null,c.after)){block(r,'导入后已有修改或后续批次更新，未覆盖现值。');break}
        seen.add(marker)
        if(c.before===null){if(matches.length)list.splice(list.indexOf(matches[0]),1)}
        else if(!matches.length)list.push(clone(c.before))
        else list[list.indexOf(matches[0])]=clone(c.before)
      }
    }
    if(active.some(r=>!byId.get(r.undoId).eligible))continue
    if(!active.length)return target
    const references=keptReferences(ctx.workspace,target.workspace.items)
    for(const r of active){
      const kept=references(r.designId)
      if(kept.length)block(r,'保留的设计「'+kept.join('」「')+'」仍引用此项，请一起撤回或先解除关联。')
      const hero=r.changes.find(c=>c.group==='drafts.characters'&&c.before===null)?.after
      if(!hero?.className)continue
      const pools=new Set(['Card','Relic','Potion'].map(k=>hero.className+k+'Pool'))
      const dependents=['cards','relics','potions'].flatMap(k=>target.drafts[k]||[])
      dependents.push(...target.ledger.pending.map(p=>p.preset),...ctx.buffers.map(b=>b.value))
      if(dependents.some(p=>p?.starterFor===hero.className||pools.has(p?.pool)))
        block(r,'保留的起始牌或内容池仍引用该角色。')
    }
    if(active.every(r=>byId.get(r.undoId).eligible))return target
  }
}
export function undoPreview(ctx,{batchId,ids}){
  if(typeof batchId!=='string'||!batchId||ids!==undefined&&(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string')||new Set(ids).size!==ids.length))
    throw Error('请明确选择本批需要撤回的条目。')
  const selectedIds=ids&&new Set(ids)
  const records=(ctx.ledger.undo||[]).filter(r=>r.batchId===batchId&&!r.revertedAt&&(!selectedIds||selectedIds.has(r.itemId)))
  const latest=new Map(records.map(r=>[r.itemId,r]))
  const selected=new Set([...latest.values()].map(r=>r.undoId))
  const results=new Map()
  for(const report of ctx.ledger.history.filter(h=>h.batchId===batchId))for(const result of report.results){
    if(results.has(result.id)||selectedIds&&!selectedIds.has(result.id)||['skip','failed'].includes(result.action))continue
    results.set(result.id,result)
  }
  for(const [id,item] of results)if(['undo','reopen'].includes(item.action))results.delete(id)
  const legacy=[]
  const rows=[...results.values()].map(result=>{
    const record=latest.get(result.id)
    const common={id:result.id,name:result.name,kind:result.kind,uid:result.uid}
    if(!record&&!result.undoId){
      // Older imports kept the decision but not the pre-import preset. Only
      // remove that exact decision, never infer a previous value or UID.
      const origin=result.origin?.batchId||batchId
      const resolved=ctx.ledger.processed.filter(p=>p.batchId===origin&&p.id===result.id&&p.designId===result.designId)
      const owner=ctx.ledger.bindings.find(b=>b.designId===result.designId)
      const req=ctx.ledger.requests.find(r=>r.batchId===origin)
      if(resolved.length===1&&owner&&req&&owner.seq===req.seq&&owner.kind===result.kind&&
        (owner.uid??null)===(result.uid??null)&&(!req.modId||req.modId===ctx.project.modId)&&
        !ctx.ledger.undo?.some(r=>r.itemId===result.id&&r.originalBatch===origin&&!r.revertedAt)){
        legacy.push(resolved[0])
        return {...common,reopen:true,eligible:true,reason:'旧版未保存导入前的值。仅重新开放复核，保留现有预设和待补全内容。'}
      }
    }
    const message=record&&result.undoId===record.undoId?reason(record,ctx,selected):'找不到匹配的导入记录，已保留现值。'
    const change=record?.changes.find(c=>c.group.startsWith('drafts.'))
    const effect=change?(change.before?'恢复更新前的预设':'移除本批新增的预设'):result.action==='pending'?'恢复导入前的待补全状态':'撤回复核决定'
    return {...common,undoId:record?.undoId,eligible:!message,reason:message||effect}
  })
  if(selectedIds&&[...selectedIds].some(id=>!results.has(id)))stale('所选导入记录已变化，请刷新。')
  const projection=projectUndo(ctx,[...latest.values()],rows)
  return {batchId,rows,legacy,projection,records:[...latest.values()].filter(r=>rows.find(x=>x.undoId===r.undoId)?.eligible)}
}
export function applyReviewUndo(ctx,preview){
  const check=undoPreview(ctx,{batchId:preview.batchId,ids:preview.ids})
  if(!equal(check.rows,preview.rows)||!equal(check.legacy,preview.legacy)||!equal(check.records,preview.records))stale('撤回范围或预设已变化，请重新预览。')
  if(!check.rows.length)throw Error('没有可以安全撤回的条目，请核对拦截原因。')
  if(check.rows.some(r=>!r.eligible))throw Error('所选条目包含冲突，本次未撤回。请只选择可撤回项。')
  const {ledger,drafts,workspace}=check.projection
  const next={...clone(ctx.ledger),...ledger},design={...ctx.workspace,...workspace}
  const revertedAt=new Date().toISOString()
  for(const record of check.records){
    const saved=next.undo.find(r=>r.undoId===record.undoId)
    saved.revertedAt=revertedAt
    const {signature,...body}=saved
    saved.signature=hash(body)
  }
  const results=check.records.map(r=>({id:r.itemId,kind:r.kind,name:r.name,designId:r.designId,uid:r.uid,action:'undo',undoId:r.undoId,reason:'已恢复导入前状态，可重新复核。'}))
  for(const decision of check.legacy){
    const row=check.rows.find(r=>r.id===decision.id)
    next.processed=next.processed.filter(p=>!equal(p,decision))
    results.push({id:row.id,kind:row.kind,name:row.name,designId:decision.designId,action:'reopen',reason:'已重新开放复核，现有内容保持不变。'})
  }
  next.history.unshift({batchId:preview.batchId,createdAt:revertedAt,results})
  return {drafts,design,next}
}
