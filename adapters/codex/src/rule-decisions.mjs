import {hash, readWorkspace, revision, stale} from './review-store.mjs'
import {sourceStatus, workspace} from './shell/design-model.mjs'
import {rulesForItem} from './rule-evidence.mjs'
import {dependencyIndex, impact} from './rule-dependencies.mjs'
import {answered,canSpecify,linkedRules,validReview} from './insight-handoff.mjs'

const key=({itemId,ruleId})=>JSON.stringify([itemId,ruleId])
const list=value=>Array.isArray(value)?value:[]
function add(map,id,value){
  if(!map.has(id))map.set(id,[])
  map.get(id).push(value)
}
function uniqueIndex(rows){
  const index=new Map()
  for(const row of rows)index.set(row.id,index.has(row.id)?null:row)
  return index
}

// A rule ID is a display anchor. Its meaning also depends on the rest of
// the item, the exact document, the import generation and upstream items.
function evidence(value,imports){
  const w=workspace(value),docs=uniqueIndex(w.docs),items=uniqueIndex(w.items)
  const names=new Map(),rules=new Map(),ambiguous=new Set(),lines=new Map(),perItem=new Map()
  const sources=new Map(w.docs.map(doc=>[doc.id,hash(doc)]))
  const linked=w.items.map(item=>{
    const {id,docId}=item,doc=docs.get(docId)
    for(const name of [item.name,item.alias,...list(item.aliases)]){
      if(typeof name!=='string'||!name.trim())continue
      const normalized=name.trim().normalize('NFKC').toLowerCase()
      const other=names.get(normalized)
      if(other&&other!==id)ambiguous.add(id).add(other)
      names.set(normalized,id)
    }
    if(!items.get(id)||doc===null)ambiguous.add(id)
    const rows=items.get(id)&&sourceStatus(w,item,docs)==='已核对'?rulesForItem(doc,item):[]
    perItem.set(id,rows)
    if(rows.length&&!lines.has(docId))lines.set(docId,doc.content.split(/\r?\n/))
    for(const rule of rows){
      const {line,quote}=rule.source
      if(quote&&lines.get(docId)[line-1]?.includes(quote))
        rules.set(key({itemId:id,ruleId:rule.id}),rule)
    }
    return linkedRules(item,rows)
  })
  const {edges,unresolved}=dependencyIndex(linked)
  const parents=new Map(),missing=new Map(),basis=new Map()
  for(const [from,to] of edges)add(parents,to,from)
  for(const issue of unresolved){
    add(missing,issue.id,issue)
    if(issue.reason.includes('不唯一'))ambiguous.add(issue.id)
  }
  // Hash each strongly connected group once, then feed its digest to all
  // dependent groups. Disconnected items retain their existing decisions.
  for(const group of impact(edges,items.keys())){
    const upstream=new Set()
    const members=group.map(id=>{
      for(const parent of parents.get(id)??[])if(basis.has(parent))upstream.add(basis.get(parent))
      const item=items.get(id)
      return [id,item,sources.get(item?.docId),imports.get(id),missing.get(id)]
    })
    const digest=hash([members,[...upstream].sort()])
    for(const id of group)basis.set(id,digest)
  }
  return {rules,edges,parents,basis,perItem,blocked:new Set(impact(edges,ambiguous).flat())}
}

function validate(change,rule,rules){
  if(!rule)stale('规则或原文已变化，请重新核对。')
  const {op,note}=change
  if(typeof note!=='string'||note.length>1000)throw Error('作者决定须为 1000 字以内的文本。')
  if(rule.kind==='insight'){
    if(!validReview(rule,op,note))throw Error('玩法问题需明确答复，暂缓项不能核准。')
    return
  }
  if(op==='specified'){
    if(!answered(note)||!canSpecify(rule,rules))throw Error('请对照复杂规则补全条件和结算。')
    return
  }
  const {keys}=rule.condition
  if(op!==rule.condition.op && !(keys.length&&['all','any'].includes(op)) && !(keys.length===2&&op==='bothOnly'))
    throw Error('条件关系与原规则的条件项不匹配。')
}

function apply(records,changes,{rules,edges,parents,basis,perItem,blocked}){
  if(!Array.isArray(changes)||!changes.length)throw Error('请选择需要保存的规则。')
  const next=new Map(records.map(r=>[key(r),r])),changed=new Set(),seen=new Set()
  for(const change of changes){
    if(!change||typeof change.itemId!=='string'||typeof change.ruleId!=='string')throw Error('规则编号无效。')
    const {itemId,ruleId,op,note}=change,id=key(change)
    if(seen.has(id))throw Error('同一条规则只能保存一次。')
    const sourceRule=rules.get(id)
    validate(change,sourceRule,perItem.get(itemId))
    if(blocked.has(itemId))stale('存在同名条目或依赖，请先消除歧义。')
    seen.add(id)
    changed.add(itemId)
    next.set(id,{itemId,ruleId,op,note,sourceRule,revision:(next.get(id)?.revision??0)+1,
      stale:false,basis:basis.get(itemId)})
  }
  // A change elsewhere in a cycle or in an earlier group also invalidates
  // unselected sibling rules. Editing a single item alone leaves its siblings intact.
  const reached=new Set(),affected=new Set()
  for(const group of impact(edges,changed)){
    const upstream=group.some(id=>parents.get(id)?.some(parent=>reached.has(parent)))
    const multiple=group.filter(id=>changed.has(id)).length>1
    for(const id of group){
      if(upstream||multiple||!changed.has(id))affected.add(id)
      reached.add(id)
    }
  }
  for(const [id,row] of next)if(affected.has(row.itemId)&&!seen.has(id))row.stale=true
  return [...next.values()]
}

// Called with the shared design lock. Omitting args observes a design save
// without applying any decisions. Staleness lasts until explicit reconfirmation.
export async function ruleDecisions(store,root,modId,ledger,value,args){
  const saved=await store.get(root,modId)
  if(!args&&!saved)return
  const data=saved??{version:1,root,modId,records:[]}
  const {checksum,...body}=data
  if(data.root!==root||data.modId!==modId||data.version!==1||!Array.isArray(data.records)||
    saved&&checksum!==hash(body))throw Error('本机规则记录不兼容，已保留原文件。')
  const workspaceRevision=revision(root,value)
  const saving=args?.action==='desktop-rules-save'
  if(saving&&workspaceRevision!==args.workspaceRevision)stale('设计已变化，请重新核对。')
  const imports=new Map()
  for(const entry of list(ledger.undo)){
    if(entry.modId===modId)add(imports,entry.designId,[entry.undoId,entry.revertedAt])
  }
  // Undo followed by an identical re-import can leave workspaceRevision unchanged.
  const token=digest=>hash([digest,[...imports]])
  const current=data.records.length||saving?evidence(value,imports):null
  for(const row of body.records){
    const rule=current.rules.get(key(row))
    if(!rule||current.blocked.has(row.itemId)||current.basis.get(row.itemId)!==row.basis||
      hash(rule)!==hash(row.sourceRule))row.stale=true
  }
  if(saving){
    if(args.revision!==token(hash(body)))stale('规则决定已变化，请重新核对。')
    body.records=apply(body.records,args.changes,current)
  }
  const digest=hash(body)
  if(saving||saved&&value!==null&&digest!==checksum){
    if(revision(root,await readWorkspace(root))!==workspaceRevision)stale('设计已变化，请重新核对。')
    await store.save(root,{...body,checksum:digest})
  }
  return {workspaceRevision,revision:token(digest),records:body.records.map(({basis,...row})=>row)}
}
